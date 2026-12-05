import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PATCH_TICKET_TTL_MS,
  STARTUP_TOKEN_BYTES,
  createPatchedClientTicketGate,
} from "../src/capability-ticket.mjs";

function deterministicRandom(fill) {
  return (size) => {
    assert.equal(size, STARTUP_TOKEN_BYTES);
    return Buffer.alloc(size, fill);
  };
}

test("renewal supports successive clients without reusing a proof or replacing a pending ticket", () => {
  let entropy = 0;
  const gate = createPatchedClientTicketGate({ randomBytes: size => Buffer.alloc(size, ++entropy) });
  const first = gate.startupToken;
  assert.equal(gate.issueTicket(first).accepted, true);
  assert.deepEqual(gate.renewStartupToken(), { accepted: false, reason: "ticket-pending" });
  assert.equal(gate.startupToken, first);
  assert.equal(gate.consumeNextEnetConnection().accepted, true);
  assert.equal(gate.renewStartupToken().accepted, true);
  const second = gate.startupToken;
  assert.notEqual(second, first);
  assert.equal(gate.issueTicket(first).reason, "invalid-proof");
  assert.equal(gate.consumeNextEnetConnection().accepted, false);
  assert.equal(gate.issueTicket(second).accepted, true);
  assert.equal(gate.issueTicket(second).reason, "proof-replayed");
  assert.equal(gate.consumeNextEnetConnection().accepted, true);
  assert.equal(gate.consumeNextEnetConnection().reason, "ticket-replayed");
});

test("LAN mode reuses one private invite only after each pending client connects or expires", () => {
  let nowMs = 1_000;
  const gate = createPatchedClientTicketGate({
    now: () => nowMs,
    ticketTtlMs: 100,
    reusableProof: true,
    randomBytes: deterministicRandom(0x5a),
  });
  const invite = gate.startupToken;
  assert.equal(gate.issueTicket(invite, { profileName: "LAN_One" }).accepted, true);
  assert.equal(gate.issueTicket(invite, { profileName: "LAN_Two" }).reason, "proof-replayed");
  assert.equal(gate.consumeNextEnetConnection().localProfileName, "LAN_One");
  assert.equal(gate.issueTicket(invite, { profileName: "LAN_Two" }).accepted, true);
  nowMs += 100;
  assert.equal(gate.issueTicket(invite, { profileName: "LAN_Three" }).accepted, true);
  assert.equal(gate.consumeNextEnetConnection().localProfileName, "LAN_Three");
  assert.equal(gate.startupToken, invite);
  assert.equal(gate.issueTicket(invite).accepted, true);
  nowMs += 100;
  assert.equal(gate.consumeNextEnetConnection().reason, "ticket-expired");
  assert.equal(gate.issueTicket(invite, { profileName: "Retry" }).accepted, true);
  assert.equal(gate.consumeNextEnetConnection().localProfileName, "Retry");
});

test("expired tickets can be replaced and failed renewal preserves the previous state", () => {
  let nowMs = 1000, entropy = 0;
  const gate = createPatchedClientTicketGate({ now: () => nowMs, ticketTtlMs: 100,
    randomBytes: size => Buffer.alloc(size, ++entropy) });
  const first = gate.startupToken;
  gate.issueTicket(first); nowMs += 100;
  assert.equal(gate.renewStartupToken().accepted, true);
  assert.equal(gate.issueTicket(first).accepted, false);
  assert.equal(gate.issueTicket(gate.startupToken).accepted, true);
  assert.equal(gate.consumeNextEnetConnection().accepted, true);
  const repeated = createPatchedClientTicketGate({ randomBytes: deterministicRandom(0xab) });
  const proof = repeated.startupToken;
  repeated.issueTicket(proof); repeated.consumeNextEnetConnection();
  assert.throws(() => repeated.renewStartupToken(), /entropy repeated/);
  assert.equal(repeated.startupToken, proof);
  assert.equal(repeated.issueTicket(proof).reason, "proof-replayed");
});

test("startup proof is a freshly generated 32-byte lowercase hex token", () => {
  const first = createPatchedClientTicketGate({
    randomBytes: deterministicRandom(0xab),
  });
  const second = createPatchedClientTicketGate({
    randomBytes: deterministicRandom(0xcd),
  });

  assert.equal(first.startupToken, "ab".repeat(STARTUP_TOKEN_BYTES));
  assert.match(first.startupToken, /^[0-9a-f]{64}$/);
  assert.equal(second.startupToken, "cd".repeat(STARTUP_TOKEN_BYTES));
  assert.notEqual(first.startupToken, second.startupToken);
});

test("wrong and malformed proofs fail closed without burning the valid proof", () => {
  let nowMs = 1_000;
  const gate = createPatchedClientTicketGate({
    now: () => nowMs,
    randomBytes: deterministicRandom(0x11),
  });

  for (const malformed of [
    null,
    undefined,
    123,
    "11".repeat(31),
    "11".repeat(33),
    `${"11".repeat(31)}zz`,
  ]) {
    assert.deepEqual(gate.issueTicket(malformed), {
      accepted: false,
      reason: "malformed-proof",
    });
  }
  assert.deepEqual(gate.issueTicket("22".repeat(STARTUP_TOKEN_BYTES)), {
    accepted: false,
    reason: "invalid-proof",
  });
  assert.deepEqual(gate.consumeNextEnetConnection(), {
    accepted: false,
    patchedClient: false,
    reason: "ticket-missing",
  });

  const issued = gate.issueTicket(gate.startupToken.toUpperCase());
  assert.deepEqual(issued, {
    accepted: true,
    reason: "ticket-issued",
    issuedAt: nowMs,
    expiresAt: nowMs + DEFAULT_PATCH_TICKET_TTL_MS,
  });
});

test("a valid proof issues one short-lived ticket consumed by one ENet connection", () => {
  let nowMs = 50_000;
  const gate = createPatchedClientTicketGate({
    now: () => nowMs,
    randomBytes: deterministicRandom(0x42),
    ticketTtlMs: 250,
  });

  assert.deepEqual(gate.issueTicket(gate.startupToken), {
    accepted: true,
    reason: "ticket-issued",
    issuedAt: 50_000,
    expiresAt: 50_250,
  });
  assert.deepEqual(gate.issueTicket(gate.startupToken), {
    accepted: false,
    reason: "proof-replayed",
  });

  nowMs = 50_249;
  assert.deepEqual(gate.consumeNextEnetConnection(), {
    accepted: true,
    patchedClient: true,
    probeBypass: false,
    reason: "ticket-consumed",
  });
  assert.deepEqual(gate.consumeNextEnetConnection(), {
    accepted: false,
    patchedClient: false,
    reason: "ticket-replayed",
  });
});

test("tickets expire at the exact deadline and cannot be revived", () => {
  let nowMs = 7_000;
  const gate = createPatchedClientTicketGate({
    now: () => nowMs,
    randomBytes: deterministicRandom(0x73),
    ticketTtlMs: 25,
  });

  assert.equal(gate.issueTicket(gate.startupToken).accepted, true);
  nowMs = 7_025;
  assert.deepEqual(gate.consumeNextEnetConnection(), {
    accepted: false,
    patchedClient: false,
    reason: "ticket-expired",
  });
  assert.deepEqual(gate.consumeNextEnetConnection(), {
    accepted: false,
    patchedClient: false,
    reason: "ticket-expired",
  });
  assert.deepEqual(gate.issueTicket(gate.startupToken), {
    accepted: false,
    reason: "proof-replayed",
  });
});

test("a new gate has no ticket or proof state from an earlier server run", () => {
  const previousRun = createPatchedClientTicketGate({
    now: () => 100,
    randomBytes: deterministicRandom(0x81),
  });
  assert.equal(previousRun.issueTicket(previousRun.startupToken).accepted, true);

  const restarted = createPatchedClientTicketGate({
    now: () => 100,
    randomBytes: deterministicRandom(0x82),
  });
  assert.deepEqual(restarted.issueTicket(previousRun.startupToken), {
    accepted: false,
    reason: "invalid-proof",
  });
  assert.deepEqual(restarted.consumeNextEnetConnection(), {
    accepted: false,
    patchedClient: false,
    reason: "ticket-missing",
  });
});

test("probe mode explicitly bypasses ticket admission without accepting bad proof", () => {
  const gate = createPatchedClientTicketGate({
    probeMode: true,
    randomBytes: deterministicRandom(0x91),
  });

  assert.deepEqual(gate.issueTicket("not a token"), {
    accepted: false,
    reason: "malformed-proof",
  });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    assert.deepEqual(gate.consumeNextEnetConnection(), {
      accepted: true,
      patchedClient: false,
      probeBypass: true,
      reason: "probe-mode-bypass",
    });
  }
});

test("invalid entropy, TTL, and clock dependencies fail closed", () => {
  assert.throws(
    () => createPatchedClientTicketGate({ randomBytes: () => Buffer.alloc(31) }),
    /exactly 32 bytes/,
  );
  assert.throws(
    () => createPatchedClientTicketGate({ ticketTtlMs: 0 }),
    /positive safe integer/,
  );

  const gate = createPatchedClientTicketGate({
    now: () => Number.NaN,
    randomBytes: deterministicRandom(0xa1),
  });
  assert.throws(() => gate.issueTicket(gate.startupToken), /safe integer/);
  assert.deepEqual(gate.consumeNextEnetConnection(), {
    accepted: false,
    patchedClient: false,
    reason: "ticket-missing",
  });
});

test("launch profile is bound to one valid proof and cannot be changed by replay or leak into the next ticket", () => {
  let nowMs = 1000, entropy = 0;
  const gate = createPatchedClientTicketGate({ now: () => nowMs, ticketTtlMs: 50,
    randomBytes: size => Buffer.alloc(size, ++entropy) });
  assert.equal(gate.issueTicket(gate.startupToken, { profileName: "bad|name" }).accepted, false);
  assert.equal(gate.issueTicket("0".repeat(64), { profileName: "Other" }).accepted, false);
  assert.equal(gate.issueTicket(gate.startupToken, { profileName: "BuilderTwo" }).accepted, true);
  assert.equal(gate.issueTicket(gate.startupToken, { profileName: "Other" }).accepted, false);
  assert.equal(gate.consumeNextEnetConnection().localProfileName, "BuilderTwo");
  assert.equal(gate.consumeNextEnetConnection().localProfileName, undefined);
  gate.renewStartupToken(); gate.issueTicket(gate.startupToken);
  assert.equal(gate.consumeNextEnetConnection().localProfileName, undefined);
  gate.renewStartupToken(); gate.issueTicket(gate.startupToken, { profileName: "Expired" });
  nowMs += 50; assert.equal(gate.consumeNextEnetConnection().accepted, false);
  gate.renewStartupToken(); gate.issueTicket(gate.startupToken, { profileName: "Next" });
  assert.equal(gate.consumeNextEnetConnection().localProfileName, "Next");
});

test("checking a LAN invite admits nothing and leaves the host's pending ticket alone", () => {
  const gate = createPatchedClientTicketGate({ reusableProof: true, randomBytes: deterministicRandom(0x3c) });
  const invite = gate.startupToken;
  assert.equal(gate.verifyProof(invite), true);
  assert.equal(gate.verifyProof("00".repeat(STARTUP_TOKEN_BYTES)), false);
  assert.equal(gate.verifyProof("not hex"), false);
  assert.equal(gate.consumeNextEnetConnection().reason, "ticket-missing");
  assert.equal(gate.issueTicket(invite, { profileName: "Host" }).accepted, true);
  assert.equal(gate.verifyProof(invite), true);
  assert.equal(gate.consumeNextEnetConnection().localProfileName, "Host");
});
