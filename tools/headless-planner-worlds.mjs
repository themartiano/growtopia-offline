// Expectations below were authored against the v5.33 fixture catalogue.
process.env.GROWTOPIA_OFFLINE_ITEMS ??= "5.33-osx";
// Real native ENet world entry/menu checks; no GUI, sound or real saves.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { Client, TankPacket, TextPacket } from "../src/native-transport.mjs";
import { decodeVariantList } from "../src/variant-list.mjs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
import { convertPlannerWorld } from "../src/planner-world-import.mjs";
import { installPlannerWorld } from "../src/planner-world-install.mjs";
import { droppedObjectPickupToken } from "../src/dropped-objects.mjs";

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
function values(packet) { return packet.length >= 61 && packet.readUInt32LE(0) === 4 && packet[4] === 1 ? decodeVariantList(packet).map(entry => entry.value) : []; }
// Decode the client-consumed tile stream independently of LocalWorld's
// serializer. In particular, vending discriminator 24 consumes two u32s,
// not the private stock/earnings fields. A length mismatch shifts every later
// tile and makes client pickup UIDs differ from the persisted object UIDs.
function assertPlannerMapFraming(map, world) {
  const nameLength = map.readUInt16LE(6);
  let offset = 25 + nameLength;
  const fixed = new Map([[7, 8], [9, 5], [16, 2], [17, 1], [18, 6], [19, 19], [23, 5], [24, 9],
    [40, 5], [43, 17], [49, 10], [52, 1]]);
  const text = new Map([[2, 7], [11, 7], [14, 26], [31, 33], [33, 3], [35, 7], [48, 29]]);
  for (let index = 0; index < world.tiles.length; index++) {
    const foreground = map.readUInt16LE(offset), background = map.readUInt16LE(offset + 2);
    const flags = map.readUInt16LE(offset + 6);
    assert.equal(foreground, world.tiles[index].fg, `${world.name} foreground at ${index}`);
    assert.equal(background, world.tiles[index].bg, `${world.name} background at ${index}`);
    offset += 8 + ((flags & 2) ? 2 : 0);
    if (!(flags & 1)) continue;
    const kind = map[offset];
    if (kind === 1) offset += foreground === 6 ? 8 : 4;
    else if (kind === 3) offset += 18 + map.readUInt32LE(offset + 6) * 4;
    else if (kind === 44) offset += 10 + map.readUInt32LE(offset + 6) * 4;
    else if (fixed.has(kind)) offset += fixed.get(kind);
    else if (text.has(kind)) {
      const lengthAt = offset + (kind === 31 ? 2 : [11, 35].includes(kind) ? 5 : 1);
      offset += text.get(kind) + map.readUInt16LE(lengthAt);
    } else throw new Error(`Unknown planner TileExtra ${kind} at ${index} in ${world.name}`);
  }
  assert.equal(map.readUInt32LE(offset + 12), world.droppedObjects.length, `${world.name} object count`);
  assert.equal(map.readUInt32LE(offset + 16), world.lastDroppedObjectUID, `${world.name} object UID counter`);
  for (let index = 0; index < world.droppedObjects.length; index++) {
    assert.equal(map.readUInt32LE(offset + 20 + index * 16 + 12), world.droppedObjects[index].uid,
      `${world.name} object UID ${index}`);
  }
}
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
  const sendTank = fields => client.send(peerID, 0, TankPacket.from(fields));
  return { received, send, sendTank, wait, waitVariant, menu };
}
try {
  for (const preset of presets) {
    const source = readFileSync(new URL(`../runtime/planner-presets/${preset.file}`, import.meta.url), "utf8");
    const { world } = convertPlannerWorld(source, { name: preset.name, itemLookup });
    assert.equal(installPlannerWorld(join(root, "data"), world).status, "installed");
  }
  const store = new LocalSandboxStore(join(root, "data"), { itemLookup });
  store.loadWorld("CUSTOM");
  // Recreate the reported PARKOUR situation in disposable state: a broken
  // Crystal Block near the door and two rewards on vacated map tiles.
  const parkour = store.loadWorld("PARKOUR");
  parkour.tileAt(52, 22).fg = 0;
  parkour.tileAt(46, 15).fg = 0;
  parkour.droppedObjects = [
    { uid: 1, itemID: 112, count: 10, x: 1678, y: 709, flags: 0 },
    { uid: 2, itemID: 262, count: 1, x: 1487, y: 487, flags: 0 },
  ];
  parkour.lastDroppedObjectUID = 2;
  store.saveWorld(parkour);
  assert.equal(store.loadWorld("PARKOUR").tileAt(53, 22).fg, 8);
  assert.equal(store.loadWorld("PARKOUR").tileAt(46, 22).fg, 2408);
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
    assertPlannerMapFraming(map, preset.name === "PARKOUR" ? parkour : store.loadWorld(preset.name));
    await connection.waitVariant("OnSetClothing", mark);
  }
  {
    const mark = connection.received.length;
    connection.send(3, "action|join_request\nname|PARKOUR");
    await connection.waitVariant("OnSetClothing", mark);
  }
  for (const [object, feedback] of [[parkour.droppedObjects[0], "OnSetBux"], [parkour.droppedObjects[1], "inventory"]]) {
    connection.sendTank({ type: 0, xPos: object.x, yPos: object.y });
    const mark = connection.received.length;
    connection.sendTank({ type: 11, state: 0, info: object.uid, xPos: object.x, yPos: object.y,
      xPunch: droppedObjectPickupToken(object.x, object.y) });
    if (feedback === "OnSetBux") await connection.waitVariant("OnSetBux", mark);
    else await connection.wait(p => p.readUInt32LE(0) === 4 && p[4] === 9, mark);
  }
  assert.equal(JSON.parse(readFileSync(store.worldPath("PARKOUR"), "utf8")).droppedObjects.length, 0);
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
  console.log("PASS: all 16 native map entries; PARKOUR bedrock/lock and gem/block pickup; new-user suggestions; normal discovery after visiting; restart persistence; independent new user.");
} catch (error) { console.error(error.stack); process.exitCode = 1; }
finally { await stop(); rmSync(root, { recursive: true, force: true }); }
