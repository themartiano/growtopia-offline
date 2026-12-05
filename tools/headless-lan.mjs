// Expectations below were authored against the v5.33 fixture catalogue.
process.env.GROWTOPIA_OFFLINE_ITEMS ??= "5.33-osx";
// LAN listener, reusable invite and remote-address ENet admission. No GUI/audio.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { Client, TextPacket } from "../src/native-transport.mjs";
import { decodeVariantList } from "../src/variant-list.mjs";

const root = mkdtempSync(join(tmpdir(), "growtopia-lan-"));
const address = Object.values(networkInterfaces()).flat().find(entry =>
  entry?.family === "IPv4" && !entry.internal)?.address ?? "127.0.0.1";
let child = null, logs = "";

async function until(check, label) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    if (child?.exitCode != null) throw new Error(`LAN server exited during ${label}\n${logs.slice(-4000)}`);
    await delay(10);
  }
  throw new Error(`Timed out during ${label}\n${logs.slice(-4000)}`);
}

function enetClient() {
  const client = new Client({ enet: { ip: "127.0.0.1", port: 0, maxPeers: 2,
    channelLimit: 2, useNewPacket: { asClient: true } } });
  const received = [];
  const state = { peerID: null, disconnected: false };
  client.host.setEmitter((event, ...args) => {
    if (event === "connect") state.peerID = args[0];
    if (event === "disconnect") state.disconnected = true;
    if (event === "raw") received.push(Buffer.from(args[2]));
  });
  const timer = setInterval(() => client.host.service(), 1);
  const values = packet => packet.length >= 61 && packet.readUInt32LE(0) === 4 && packet[4] === 1
    ? decodeVariantList(packet).map(entry => entry.value) : [];
  return {
    received, state,
    connect: (port) => assert.equal(client.connect(address, port), true),
    send: text => client.send(state.peerID, 0, TextPacket.from(2, text)),
    variant: (name, label) => until(() => received.map(values).find(v => v[0] === name), label),
    close: () => { clearInterval(timer); client.host.close(); },
  };
}

const http = (ports, path, init = {}) => fetch(`http://${address}:${ports.http}${path}`, { signal: AbortSignal.timeout(5_000), ...init });

// A friend's client: invite proof, GrowID registration on the host's login
// page, token login, handoff to the host's LAN address, then the game.
async function joinFriend(profile, ports, invite) {
  const proof = await http(ports, "/offline/patch-ready", { method: "POST", headers: { "x-growtopia-patch-token": invite } });
  assert.equal(proof.status, 204);
  const registered = await (await http(ports, "/player/growid/account/register", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ growId: profile, password: `${profile}-password` }) })).json();
  assert.equal(registered.ok, true, `${profile} registers`);
  const reply = JSON.parse(await (await http(ports, `/player/growid/login/validate?ticket=${registered.ticket}`)).text());
  assert.equal(reply.status, "success");
  const first = enetClient();
  let handoff;
  try {
    first.connect(ports.enet);
    await until(() => first.received.find(packet => packet.readUInt32LE(0) === 1), `${profile} ENet admission`);
    first.send(`protocol|228\nltoken|${reply.token}\nplatformID|2`);
    handoff = await first.variant("OnSendToServer", `${profile} handoff`);
  } finally { first.close(); }
  const [handoffAddress, , uuid] = handoff[4].split("|");
  assert.equal(handoffAddress, address, "the handoff points at the host's LAN address");
  const game = enetClient();
  try {
    game.connect(ports.enet);
    await until(() => game.received.find(packet => packet.readUInt32LE(0) === 1), `${profile} reconnect`);
    game.send(`tankIDName|offline-player\nprotocol|228\nlmode|1\nuser|${handoff[3]}\ntoken|${handoff[2]}\nUUIDToken|${uuid}\ndoorID|0`);
    await game.variant("OnSuperMainStartAcceptLogonHrdxs47254722215a", `${profile} login`);
  } finally { game.close(); }
}

try {
  child = spawn(process.execPath, [fileURLToPath(new URL("../src/server.mjs", import.meta.url)),
    "--lan", "--state-dir", root, "--port", "0", "--login-port", "0"],
  { stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", chunk => { logs += chunk; });
  child.stderr.on("data", chunk => { logs += chunk; });
  const ports = await until(() => {
    const enet = /ENet listening on 0\.0\.0\.0:(\d+)/u.exec(logs);
    const http = /login shim listening on http:\/\/0\.0\.0\.0:(\d+)/u.exec(logs);
    return enet && http ? { enet: Number(enet[1]), http: Number(http[1]) } : null;
  }, "LAN startup");
  const invite = readFileSync(join(root, "offline-patch-token"), "utf8").trim();
  if (address !== "127.0.0.1") {
    // Without the invite, another machine can neither log in nor connect.
    assert.equal((await http(ports, "/player/growid/account/register", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ growId: "Stranger", password: "stranger-pass" }) })).status, 403);
    const stranger = enetClient();
    try { stranger.connect(ports.enet); await until(() => stranger.state.disconnected, "uninvited peer rejected"); }
    finally { stranger.close(); }
  }
  await joinFriend("LANOne", ports, invite);
  await joinFriend("LANTwo", ports, invite);
  // The invite never logs anyone in by name alone.
  const impostor = enetClient();
  try {
    impostor.connect(ports.enet);
    await until(() => impostor.received.find(packet => packet.readUInt32LE(0) === 1), "impostor admission");
    impostor.send("protocol|225\ngame_version|5.62\ntankIDName|LANOne");
    await impostor.variant("OnConsoleMessage", "impostor told to log in");
    assert.equal(impostor.received.some(packet => packet.includes("OnSuperMainStartAcceptLogon")), false);
  } finally { impostor.close(); }
  assert.equal(readFileSync(join(root, "offline-patch-token"), "utf8").trim(), invite);
  console.log(`PASS: uninvited access refused; two GrowIDs joined one LAN server through ${address}; a name alone logs nobody in; the invite stayed stable.`);
} finally {
  if (child?.exitCode == null) {
    child.kill("SIGTERM");
    await Promise.race([new Promise(resolve => child.once("exit", resolve)), delay(2_000)]);
    if (child.exitCode == null) child.kill("SIGKILL");
  }
  rmSync(root, { recursive: true, force: true });
}
