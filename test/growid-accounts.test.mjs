import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GrowIDAccounts, TOKEN_IDLE_MS, validateNewGrowID, validateNewPassword } from "../src/growid-accounts.mjs";
import { LocalIdentityRegistry } from "../src/local-identities.mjs";
import { createGrowIDRoutes } from "../src/growid-routes.mjs";
import { prepareClientSave } from "../tools/prepare-client-home.mjs";
import { decodeVariantDb, encodeVariantDb, VariantType } from "../src/variant-db.mjs";

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "growid-test-"));
  const identities = new LocalIdentityRegistry(directory);
  let clock = 1_000;
  const accounts = new GrowIDAccounts(directory, identities, { now: () => clock });
  return { directory, identities, accounts, advance: ms => { clock += ms; }, cleanup: () => rmSync(directory, { recursive: true, force: true }) };
}

test("GrowID names and passwords follow the game's rules", () => {
  assert.equal(validateNewGrowID("Seed42"), null);
  for (const bad of ["ab", "a".repeat(19), "has space", "dash-name", "", null]) assert.ok(validateNewGrowID(bad));
  assert.equal(validateNewPassword("long-enough", "Seed42"), null);
  assert.ok(validateNewPassword("short"));
  assert.ok(validateNewPassword("seed4242", "Seed4242"));
  assert.ok(validateNewPassword("x".repeat(129)));
});

test("register, log in and resolve tokens without storing secrets", async () => {
  const f = fixture();
  try {
    const created = await f.accounts.register("Seed42", "grow-a-tree");
    assert.deepEqual(created, { ok: true, name: "Seed42", created: true });
    assert.equal(f.identities.load().identities[0].name, "Seed42");
    assert.equal((await f.accounts.register("seed42", "another-pass")).ok, false);
    assert.equal((await f.accounts.login("SEED42", "grow-a-tree")).name, "Seed42");
    assert.equal((await f.accounts.login("Seed42", "wrong-pass")).ok, false);
    assert.equal((await f.accounts.login("Nobody", "grow-a-tree")).ok, false);
    const token = f.accounts.issueToken("Seed42");
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(f.accounts.resolveToken(token), "Seed42");
    assert.equal(f.accounts.resolveToken(`${token.slice(0, -1)}A`), token.endsWith("A") ? "Seed42" : null);
    assert.equal(f.accounts.resolveToken("not a token"), null);
    const file = readFileSync(f.accounts.path, "utf8");
    assert.equal(file.includes("grow-a-tree"), false);
    assert.equal(file.includes(token), false);
    assert.equal(statSync(f.accounts.path).mode & 0o777, 0o600);
    assert.equal(f.accounts.revokeToken(token), true);
    assert.equal(f.accounts.resolveToken(token), null);
  } finally { f.cleanup(); }
});

test("repeated wrong passwords are throttled for a minute", async () => {
  const f = fixture();
  try {
    await f.accounts.register("Seed42", "grow-a-tree");
    for (let attempt = 0; attempt < 5; attempt++) assert.equal((await f.accounts.login("Seed42", "nope-nope")).ok, false);
    const blocked = await f.accounts.login("Seed42", "grow-a-tree");
    assert.equal(blocked.ok, false); assert.match(blocked.message, /Too many attempts/);
    f.advance(61_000);
    assert.equal((await f.accounts.login("Seed42", "grow-a-tree")).ok, true);
  } finally { f.cleanup(); }
});

test("profiles from earlier builds can be claimed; resets sign out saved logins", async () => {
  const f = fixture();
  try {
    f.identities.resolve("old_profile-1");
    const claimed = await f.accounts.register("old_profile-1", "claim-it-now");
    assert.deepEqual(claimed, { ok: true, name: "old_profile-1", created: false });
    assert.equal(f.identities.load().identities.length, 1);
    const token = f.accounts.issueToken("old_profile-1");
    assert.equal((await f.accounts.setPassword("old_profile-1", "brand-new-pass")).ok, true);
    assert.equal(f.accounts.resolveToken(token), null);
    assert.equal((await f.accounts.login("old_profile-1", "brand-new-pass")).ok, true);
    assert.equal(f.accounts.deleteAccount("old_profile-1"), true);
    assert.equal(f.accounts.find("old_profile-1"), null);
  } finally { f.cleanup(); }
});

test("each account keeps only its most recent saved logins", async () => {
  const f = fixture();
  try {
    await f.accounts.register("Seed42", "grow-a-tree");
    const tokens = [];
    for (let index = 0; index < 10; index++) { tokens.push(f.accounts.issueToken("Seed42")); f.advance(1); }
    assert.equal(f.accounts.resolveToken(tokens[0]), null);
    assert.equal(f.accounts.resolveToken(tokens[9]), "Seed42");
  } finally { f.cleanup(); }
});

test("only the host's Mac can claim a profile from an earlier build", async () => {
  const f = fixture();
  try {
    f.identities.resolve("OldFriend");
    const remote = await f.accounts.register("OldFriend", "steal-it-now", { allowClaim: false });
    assert.equal(remote.ok, false); assert.match(remote.message, /already taken/);
    assert.equal(f.accounts.find("OldFriend"), null);
    assert.equal((await f.accounts.register("NewFriend", "fresh-account", { allowClaim: false })).ok, true);
    assert.equal((await f.accounts.register("OldFriend", "claim-it-now")).ok, true);
  } finally { f.cleanup(); }
});

test("LAN players can't take over a save from before accounts existed", async () => {
  const f = fixture();
  try {
    writeFileSync(join(f.directory, "player.json"), "{}");
    const remote = await f.accounts.register("Friend1", "grow-a-tree", { allowClaim: false });
    assert.equal(remote.ok, false); assert.match(remote.message, /host needs to log in/);
    assert.equal(f.identities.load().identities.length, 0);
    assert.equal((await f.accounts.register("HostName", "grow-a-tree")).ok, true);
    assert.equal(f.identities.load().identities[0].userID, 1);
    assert.equal((await f.accounts.register("Friend1", "grow-a-tree", { allowClaim: false })).ok, true);
  } finally { f.cleanup(); }
});

test("a password reset during login wins", async () => {
  const f = fixture();
  try {
    await f.accounts.register("Seed42", "grow-a-tree");
    // Reset the password between the login's lookup and its check.
    const lookup = f.accounts.find.bind(f.accounts);
    let lookups = 0;
    f.accounts.find = name => {
      if (++lookups === 2) { const state = f.accounts.load(); state.accounts[0].hash = "reset"; f.accounts.save(state); }
      return lookup(name);
    };
    const reply = await f.accounts.login("Seed42", "grow-a-tree");
    f.accounts.find = lookup;
    await f.accounts.setPassword("Seed42", "brand-new-pass");
    assert.equal(reply.ok, false); assert.match(reply.message, /just changed/);
    assert.equal((await f.accounts.login("Seed42", "brand-new-pass")).ok, true);
  } finally { f.cleanup(); }
});

test("saved logins expire after 90 days without use", async () => {
  const f = fixture();
  try {
    await f.accounts.register("Seed42", "grow-a-tree");
    const used = f.accounts.issueToken("Seed42");
    const idle = f.accounts.issueToken("Seed42");
    f.advance(TOKEN_IDLE_MS - 1_000);
    assert.equal(f.accounts.resolveToken(used, { touch: true }), "Seed42");
    f.advance(2_000);
    assert.equal(f.accounts.resolveToken(idle), null);
    assert.equal(f.accounts.resolveToken(used), "Seed42");
  } finally { f.cleanup(); }
});

test("password hashing is limited to a few at a time", async () => {
  const f = fixture();
  try {
    const replies = await Promise.all(Array.from({ length: 9 }, (_, index) => f.accounts.register(`Busy${index}`, "grow-a-tree")));
    assert.equal(replies.filter(reply => reply.ok).length, 8);
    assert.match(replies.find(reply => !reply.ok).message, /busy/);
    assert.equal((await f.accounts.register("Busy8", "grow-a-tree")).ok, true);
  } finally { f.cleanup(); }
});

function fakeResponse() {
  return {
    status: 0, headers: {}, body: "",
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(body = "") { this.body = String(body); },
  };
}

test("login routes serve the page, issue single-use tickets and resume tokens", async () => {
  const f = fixture();
  try {
    const routes = createGrowIDRoutes({ accounts: f.accounts });
    const call = async (method, path, body = "", headers = {}) => {
      const url = new URL(path, "http://127.0.0.1:17000");
      const response = fakeResponse();
      const handled = await routes.handle({ method, path: url.pathname, url, body, headers }, response);
      return { handled, ...response };
    };
    const page = await call("POST", "/player/login/dashboard?valKey=x", encodeURIComponent("tankIDName|Seed42\nprotocol|228\n"));
    assert.equal(page.status, 200); assert.match(page.body, /value="Seed42"/);
    const injected = await call("POST", "/player/login/dashboard", "tankIDName|<script>\n");
    assert.doesNotMatch(injected.body, /value="<script>"/);
    const json = { "content-type": "application/json" };
    const registered = JSON.parse((await call("POST", "/player/growid/account/register", JSON.stringify({ growId: "Seed42", password: "grow-a-tree" }), json)).body);
    assert.equal(registered.ok, true);
    const reply = JSON.parse((await call("GET", `/player/growid/login/validate?ticket=${registered.ticket}`)).body);
    assert.equal(reply.status, "success"); assert.equal(reply.accountType, "growtopia"); assert.equal(reply.accountAge, 2);
    assert.equal(JSON.parse((await call("GET", `/player/growid/login/validate?ticket=${registered.ticket}`)).body).status, "failed");
    const redirect = await call("POST", "/player/growid/checktoken?valKey=x", `refreshToken=${encodeURIComponent(reply.token)}&clientData=x`);
    assert.equal(redirect.status, 307); assert.equal(redirect.headers.location, "/player/growid/validate/checktoken?valKey=x");
    // A saved login that stopped working shows the login form, not a dead end.
    const expired = await call("POST", "/player/growid/checktoken?valKey=x", "refreshToken=stale&clientData=x");
    assert.equal(expired.status, 200); assert.match(expired.body, /<form id="form"/); assert.match(expired.body, /saved login has expired/);
    const resumed = JSON.parse((await call("POST", "/player/growid/validate/checktoken", `refreshToken=${encodeURIComponent(reply.token)}&clientData=x`)).body);
    assert.equal(resumed.token, reply.token);
    assert.equal(JSON.parse((await call("POST", "/player/growid/validate/checktoken", "refreshToken=bad")).body).status, "failed");
    assert.equal((await call("POST", "/player/growid/account/login", "growId=x", {})).status, 400);
    assert.equal((await call("GET", "/elsewhere")).handled, false);
  } finally { f.cleanup(); }
});

test("login tickets stop working after a password reset; LAN players can't claim profiles", async () => {
  const f = fixture();
  try {
    const routes = createGrowIDRoutes({ accounts: f.accounts });
    const call = async (method, path, body = "", local = true) => {
      const url = new URL(path, "http://127.0.0.1:17000");
      const response = fakeResponse();
      await routes.handle({ method, path: url.pathname, url, body, headers: { "content-type": "application/json" }, local }, response);
      return response;
    };
    const registered = JSON.parse((await call("POST", "/player/growid/account/register", JSON.stringify({ growId: "Seed42", password: "grow-a-tree" }))).body);
    assert.equal(registered.ok, true);
    assert.equal((await f.accounts.setPassword("Seed42", "brand-new-pass")).ok, true);
    assert.equal(JSON.parse((await call("GET", `/player/growid/login/validate?ticket=${registered.ticket}`)).body).status, "failed");
    f.identities.resolve("OldFriend");
    const claim = JSON.parse((await call("POST", "/player/growid/account/register", JSON.stringify({ growId: "OldFriend", password: "steal-it-now" }), false)).body);
    assert.equal(claim.ok, false);
    assert.equal(f.accounts.find("OldFriend"), null);
  } finally { f.cleanup(); }
});

test("the offline client's save skips first-run prompts and keeps its login", () => {
  const fresh = decodeVariantDb(prepareClientSave(null)).entries;
  assert.deepEqual(fresh.map(entry => [entry.name, entry.value]), [["AgeRequested", 1], ["LegalShown", 1]]);
  const existing = encodeVariantDb([
    { name: "Token", type: VariantType.STRING, value: "kept" },
    { name: "LegalShown", type: VariantType.INT32, value: 0 },
  ]);
  const prepared = Object.fromEntries(decodeVariantDb(prepareClientSave(existing)).entries.map(entry => [entry.name, entry.value]));
  assert.deepEqual(prepared, { Token: "kept", LegalShown: 1, AgeRequested: 1 });
});
