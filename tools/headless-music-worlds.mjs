// Expectations below were authored against the v5.33 fixture catalogue.
process.env.GROWTOPIA_OFFLINE_ITEMS ??= "5.33-osx";
// Real native ENet world entry/menu checks; no GUI, sound or real saves.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { Client, TankPacket, TextPacket } from "../src/native-transport.mjs";
import { decodeVariantList } from "../src/variant-list.mjs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
import { convertMusicWorld } from "../src/music-world-import.mjs";
import { installPlannerWorld } from "../src/planner-world-install.mjs";
import { worldMusicSettings } from "../src/world-music.mjs";
import { convertMIDIMusic } from "../src/midi-music-import.mjs";
import { createHash } from "node:crypto";

const root = mkdtempSync(join(tmpdir(), "music-native-"));
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const midiMode = process.argv.includes("--midi");
const presets = JSON.parse(readFileSync(new URL(midiMode ? "../src/midi-test-sources.json" : "../src/music-presets.json", import.meta.url)));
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
// Independently frame all 6,000 tiles, including variable-length Audio Racks.
function assertMusicMap(map, world) {
  const length = map.readUInt16LE(6), dimensions = 8 + length;
  assert.equal(map.toString("utf8", 8, dimensions), world.name);
  assert.equal(map.readUInt32LE(dimensions), 100);
  assert.equal(map.readUInt32LE(dimensions + 4), 60);
  assert.equal(map.readUInt32LE(dimensions + 8), 6000);
  let offset = 25 + length;
  for (const tile of world.tiles) {
    assert.equal(map.readUInt16LE(offset), tile.fg);
    assert.equal(map.readUInt16LE(offset + 2), tile.bg);
    const flags = map.readUInt16LE(offset + 6);
    offset += 8 + ((flags & 2) ? 2 : 0);
    if (!(flags & 1)) continue;
    const kind = map[offset];
    if (kind === 1) offset += 8;
    else if (kind === 3) {
      assert.equal(map[offset + 1], tile.extra.settings);
      assert.equal(map.readUInt32LE(offset + 2), tile.extra.ownerUserID);
      const count = map.readUInt32LE(offset + 6);
      assert.deepEqual(Array.from({length: count}, (_, i) => map.readInt32LE(offset + 10 + 4 * i)), tile.extra.accessIDs);
      offset += 18 + count * 4;
    } else if (kind === 56) {
      const notesLength = map.readUInt16LE(offset + 1);
      assert.equal(map.toString("ascii", offset + 3, offset + 3 + notesLength), tile.extra.notes);
      assert.equal(map.readUInt32LE(offset + 3 + notesLength), tile.extra.volumeRaw);
      offset += 7 + notesLength;
    } else throw new Error(`Unexpected music TileExtra ${kind}`);
  }
  assert.equal(map.readUInt32LE(offset + 12), 0);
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
  const freshStore = () => new LocalSandboxStore(join(root, "data"), { itemLookup });
  for (const preset of presets) {
    let source = readFileSync(new URL(`../runtime/${midiMode ? "midi-sources" : "music-presets"}/${preset.file}`, import.meta.url));
    assert.equal(createHash("sha256").update(source).digest("hex"), preset.sha256);
    if (midiMode) {
      const converted = convertMIDIMusic(source, preset.options);
      assert.equal(converted.songs.length, 1);
      source = converted.songs[0].gmsf;
    }
    const { world } = convertMusicWorld(source, { name: preset.name, itemLookup, ownerUserID: 1 });
    assert.equal(installPlannerWorld(join(root, "data"), world).status, "installed");
  }
  let connection = await login("music-owner");
  assert.match(connection.menu, midiMode ? /MIDIBURN/ : /Music Worlds/);
  for (const preset of presets) assert.ok(connection.menu.includes(`add_floater|${preset.name}|`));
  const joinWorld = async name => {
    const mark = connection.received.length;
    connection.send(3, `action|join_request\nname|${name}`);
    const map = (await connection.wait(p => p.readUInt32LE(0) === 4 && p[4] === 4, mark)).subarray(60);
    assertMusicMap(map, freshStore().loadWorld(name));
    await connection.waitVariant("OnSetClothing", mark);
  };
  for (const preset of presets) await joinWorld(preset.name);
  // Presets remain accessible from the dashboard after the first world visit.
  let presetMark = connection.received.length;
  connection.send(2, "action|dialog_return\ndialog_name|sandbox_player_dashboard\nbuttonClicked|preset_worlds");
  const presetDialog = values(await connection.waitVariant("OnDialogRequest", presetMark))[1];
  assert.match(presetDialog, /end_dialog\|preset_worlds_list\|/);
  for (const preset of presets) assert.ok(presetDialog.includes(`world_${preset.name}|`));
  const presetToken = /presets_token\|([^\n]+)/.exec(presetDialog)[1];
  presetMark = connection.received.length;
  connection.send(2, `action|dialog_return\ndialog_name|preset_worlds_list\npresets_token|${presetToken}\nbuttonClicked|world_${presets[0].name}`);
  const presetMap = (await connection.wait(p => p.readUInt32LE(0) === 4 && p[4] === 4, presetMark)).subarray(60);
  assertMusicMap(presetMap, freshStore().loadWorld(presets[0].name));
  await connection.waitVariant("OnSetClothing", presetMark);
  const name = presets[2].name, path = freshStore().worldPath(name);
  await joinWorld(name);
  const music = () => worldMusicSettings(freshStore().loadWorld(name).tileAt(4, 56).extra);
  const wrench = async () => {
    connection.sendTank({ type: 0, xPos: 3 * 32, yPos: 56 * 32 });
    const mark = connection.received.length;
    connection.sendTank({ type: 3, info: 32, xPunch: 4, yPunch: 56 });
    return values(await connection.waitVariant("OnDialogRequest", mark))[1];
  };
  const submit = (tempo, disabled, hidden) => connection.send(2,
    `action|dialog_return\ndialog_name|lock_edit\ntilex|4\ntiley|56\nbuttonClicked|OK\ncheckbox_public|0\ntempo|${tempo}\ncheckbox_disable_music|${disabled}\ncheckbox_disable_music_render|${hidden}`);
  assert.ok((await wrench()).includes(`tempo|Music BPM (20-200)|${music().bpm}|`));
  let mark = connection.received.length;
  submit(200, 1, 1);
  const update = await connection.wait(p => p.readUInt32LE(0) === 4 && p[4] === 5 && p.readInt32LE(48) === 4 && p.readInt32LE(52) === 56, mark);
  assert.deepEqual(update.subarray(60), freshStore().loadWorld(name).serializeTile(4, 56));
  assert.deepEqual(music(), { bpm: 200, disabled: true, hidden: true });
  // Invalid submissions and failed disk writes must leave durable and live state intact.
  await wrench(); mark = connection.received.length; submit(201, 0, 0);
  assert.match(values(await connection.waitVariant("OnConsoleMessage", mark))[1], /invalid-music-settings/);
  assert.equal(music().bpm, 200);
  await wrench(); mkdirSync(`${path}.tmp`); mark = connection.received.length; submit(20, 0, 0);
  assert.match(values(await connection.waitVariant("OnConsoleMessage", mark))[1], /could not be saved/);
  rmSync(`${path}.tmp`, { recursive: true });
  assert.deepEqual(music(), { bpm: 200, disabled: true, hidden: true });
  assert.match(await wrench(), /tempo\|Music BPM \(20-200\)\|200\|/);
  mark = connection.received.length; submit(20, 0, 0);
  await connection.wait(p => p.readUInt32LE(0) === 4 && p[4] === 5, mark);
  assert.deepEqual(music(), { bpm: 20, disabled: false, hidden: false });
  await stop();
  connection = await login("music-owner");
  await joinWorld(name);
  assert.match(await wrench(), /tempo\|Music BPM \(20-200\)\|20\|/);
  await stop();
  connection = await login("music-visitor");
  await joinWorld(name);
  assert.doesNotMatch(await wrench(), /add_text_input\|tempo|add_checkbox\|checkbox_disable_music/);
  const before = readFileSync(path, "utf8");
  mark = connection.received.length; submit(160, 1, 1);
  // An ordered chat response fences the forged return on the same ENet channel.
  connection.send(2, "action|input\n|text|/worlds");
  await connection.waitVariant("OnRequestWorldSelectMenu", mark);
  assert.equal(readFileSync(path, "utf8"), before);
  console.log(`PASS: ${presets.length} native ${midiMode ? "MIDI-converted" : "preset"} music maps including Audio Racks; Preset Worlds dashboard and travel; owner BPM/disable/hide packets; invalid input; save-failure rollback; restart persistence; visitor rejection. No GUI/audio used.`);
} catch (error) { console.error(error.stack); process.exitCode = 1; }
finally { await stop(); rmSync(root, { recursive: true, force: true }); }
