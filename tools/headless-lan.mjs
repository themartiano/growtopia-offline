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

async function connect(profile, ports, invite) {
  const proof = await fetch(`http://${address}:${ports.http}/offline/patch-ready`, {
    method: "POST",
    headers: {
      "x-growtopia-patch-token": invite,
      "x-growtopia-local-profile": profile,
    },
    signal: AbortSignal.timeout(3_000),
  });
  assert.equal(proof.status, 204);
  const client = new Client({ enet: { ip: "127.0.0.1", port: 0, maxPeers: 2,
    channelLimit: 2, useNewPacket: { asClient: true } } });
  const received = [];
  let peerID = null;
  client.host.setEmitter((event, ...args) => {
    if (event === "connect") peerID = args[0];
    if (event === "raw") received.push(Buffer.from(args[2]));
  });
  const timer = setInterval(() => client.host.service(), 1);
  try {
    assert.equal(client.connect(address, ports.enet), true);
    await until(() => received.find(packet => packet.readUInt32LE(0) === 1), `${profile} ENet admission`);
    client.send(peerID, 0, TextPacket.from(2, `protocol|225\ngame_version|5.55\ntankIDName|${profile}`));
    await until(() => received.find(packet => packet.length >= 61 && packet.readUInt32LE(0) === 4 && packet[4] === 1 &&
      decodeVariantList(packet)[0]?.value === "OnSuperMainStartAcceptLogonHrdxs47254722215a"), `${profile} login`);
  } finally {
    clearInterval(timer);
    client.host.close();
  }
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
  await connect("LANOne", ports, invite);
  await connect("LANTwo", ports, invite);
  assert.equal(readFileSync(join(root, "offline-patch-token"), "utf8").trim(), invite);
  console.log(`PASS: two profiles joined one LAN server through ${address}; reusable private invite stayed stable.`);
} finally {
  if (child?.exitCode == null) {
    child.kill("SIGTERM");
    await Promise.race([new Promise(resolve => child.once("exit", resolve)), delay(2_000)]);
    if (child.exitCode == null) child.kill("SIGKILL");
  }
  rmSync(root, { recursive: true, force: true });
}
