// Real native ENet world entry/menu checks; no GUI, sound or real saves.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { Client, TextPacket, Variant } from "../src/native-transport.mjs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
import { convertPlannerWorld } from "../src/planner-world-import.mjs";
import { installPlannerWorld } from "../src/planner-world-install.mjs";

const root = mkdtempSync(join(tmpdir(), "planner-native-"));
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const presets = JSON.parse(readFileSync(new URL("../src/planner-presets.json", import.meta.url)));
let child, client, timer, logs = "";
async function until(fn, description) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const value = fn(); if (value) return value;
    if (child?.exitCode !== null && child?.exitCode !== undefined) throw new Error(`Server exited: ${description}\n${logs.slice(-4000)}`);
    await delay(10);
  }
  throw new Error(`Timeout: ${description}\n${logs.slice(-4000)}`);
}
function values(packet) { return packet.length >= 61 && packet.readUInt32LE(0) === 4 && packet[4] === 1 ? Variant.toArray(packet).map(entry => entry.value) : []; }
async function stop() {
  if (timer) clearInterval(timer); timer = null;
  if (client) client.host.close(); client = null;
  if (child && child.exitCode === null && child.signalCode === null) {
    const processToStop = child;
    await new Promise(resolve => {
      const timeout = setTimeout(() => processToStop.kill("SIGKILL"), 2000);
      processToStop.once("exit", () => { clearTimeout(timeout); resolve(); });
      processToStop.kill("SIGTERM");
    });
  }
  child = null;
}
async function login(name) {
  logs = "";
  child = spawn(process.execPath, [fileURLToPath(new URL("../src/server.mjs", import.meta.url)), "--state-dir", root, "--port", "0", "--login-port", "0"], { stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", chunk => { logs += chunk; }); child.stderr.on("data", chunk => { logs += chunk; });
  let launchError; child.on("error", error => { launchError = error; });
  const ports = await until(() => {
    if (launchError) throw launchError;
    const enet = /ENet listening on 127\.0\.0\.1:(\d+)/.exec(logs), http = /login shim listening on http:\/\/127\.0\.0\.1:(\d+)/.exec(logs);
    return enet && http && { enet: +enet[1], http: +http[1] };
  }, "startup");
  const token = readFileSync(join(root, "offline-patch-token"), "utf8").trim();
  assert.equal((await fetch(`http://127.0.0.1:${ports.http}/offline/patch-ready`, { method: "POST", headers: { "x-growtopia-patch-token": token }, signal: AbortSignal.timeout(3000) })).status, 204);
  client = new Client({ enet: { ip: "127.0.0.1", port: 0, maxPeers: 2, channelLimit: 2, useNewPacket: { asClient: true } } });
  const received = []; let peerID;
  client.host.setEmitter((event, ...args) => { if (event === "connect") peerID = args[0]; if (event === "raw") received.push(Buffer.from(args[2])); });
  timer = setInterval(() => client.host.service(), 1);
  assert.equal(client.connect("127.0.0.1", ports.enet), true);
  const wait = (predicate, mark = 0) => until(() => received.slice(mark).find(predicate), "native packet");
  const waitVariant = (name, mark = 0) => wait(p => values(p)[0] === name, mark);
  await wait(p => p.readUInt32LE(0) === 1);
  const send = (type, text) => client.send(peerID, 0, TextPacket.from(type, text));
  send(2, `protocol|225\ngame_version|5.55\ntankIDName|${name}`);
  await waitVariant("OnSuperMainStartAcceptLogonHrdxs47254722215a");
  send(2, "action|enter_game");
  const menu = values(await waitVariant("OnRequestWorldSelectMenu"))[1];
  return { received, send, wait, waitVariant, menu };
}
try {
  for (const preset of presets) {
    const source = readFileSync(new URL(`../runtime/planner-presets/${preset.file}`, import.meta.url), "utf8");
    const { world } = convertPlannerWorld(source, { name: preset.name, itemLookup });
    assert.equal(installPlannerWorld(join(root, "data"), world).status, "installed");
  }
  new LocalSandboxStore(join(root, "data"), { itemLookup }).loadWorld("CUSTOM");
  let connection = await login("planner-visitor");
  assert.match(connection.menu, /Explore Imported Worlds/);
  for (const preset of presets) assert.ok(connection.menu.includes(`add_floater|${preset.name}|`));
  assert.doesNotMatch(connection.menu, /add_floater\|CUSTOM\|/);
  for (const preset of presets) {
    const mark = connection.received.length;
    connection.send(3, `action|join_request\nname|${preset.name}`);
    const map = (await connection.wait(p => p.readUInt32LE(0) === 4 && p[4] === 4, mark)).subarray(60);
    assert.equal(map.readUInt16LE(0), 27);
    const nameLength = map.readUInt16LE(6), offset = 8 + nameLength;
    assert.equal(map.toString("utf8", 8, offset), preset.name);
    assert.equal(map.readUInt32LE(offset), 100); assert.equal(map.readUInt32LE(offset + 4), 60); assert.equal(map.readUInt32LE(offset + 8), 6000);
    assert.ok(map.length > 48_000);
    await connection.waitVariant("OnSetClothing", mark);
  }
  const mark = connection.received.length;
  connection.send(2, "action|input\n|text|/worlds");
  const normal = values(await connection.waitVariant("OnRequestWorldSelectMenu", mark))[1];
  assert.doesNotMatch(normal, /Explore Imported Worlds/); assert.match(normal, /add_floater\|CUSTOM\|/); assert.match(normal, /Recently Visited Worlds/);
  await stop();
  connection = await login("planner-visitor");
  assert.doesNotMatch(connection.menu, /Explore Imported Worlds/); assert.match(connection.menu, /Recently Visited Worlds/);
  await stop();
  connection = await login("planner-new-visitor");
  assert.match(connection.menu, /Explore Imported Worlds/);
  console.log("PASS: all 16 native map entries; new-user suggestions; normal discovery after visiting; restart persistence; independent new user.");
} catch (error) { console.error(error.stack); process.exitCode = 1; }
finally { await stop(); rmSync(root, { recursive: true, force: true }); }
