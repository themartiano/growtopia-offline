import { startGameWorld, punchGameBlock, takeGameFlag } from '../src/game-world.mjs';
import { sanitizeGameTileExtra } from '../src/game-tile-extra.mjs';
import { createGameGeneratorExtra } from '../src/game-generator-extra.mjs';
import { CAMERA_SETTING_KEYS } from '../src/security-camera-extra.mjs';
import { sanitizeSilkwormExtra } from '../src/silkworm-extra.mjs';
import { ORDINARY_FOOD_IDS } from "../src/ordinary-food.mjs";
import { HEADLESS_FILTERS, validateHeadlessArguments } from "./headless-filters.mjs";
import { LocalFriendshipStore } from "../src/friendship-store.mjs";
import { friendshipSettings } from "../src/friendships.mjs";
import { LOCAL_DEATH_COOLDOWN_MS } from "../src/hazards.mjs";
import { planTradeExchange } from "../src/trade-exchange.mjs";
import { CHECKPOINT_ITEM_IDS, TILE_FLAG_IS_ON } from "../src/mechanical-tiles.mjs";
import { DEFAULT_WEATHER_ID, toggleWeatherMachine, WEATHER_MACHINE_WEATHER_BY_ITEM_ID } from "../src/weather.mjs";
import { isPunchToggleItem, mechanicalDialogName } from "../src/mechanical-interactions.mjs";
import { blockGemAmount } from "../src/gem-loot.mjs";
import { createTitlePreferences } from "../src/player-titles.mjs";
import { BUNNY_EGG_FIXED_REWARDS } from "../src/bunny-egg-rewards.mjs";
import { createWorldLockExtra } from "../src/tile-extra.mjs";
import { worldLockTile } from "../src/lock-behavior.mjs";
import { createStorageExtra } from "../src/storage-extra.mjs";
// Expectations below were authored against the v5.33 fixture catalogue.
process.env.GROWTOPIA_OFFLINE_ITEMS ??= "5.33-osx";
// Runs the real server and native ENet transport against throwaway state.
// No game client, window, renderer, or audio engine is created.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { Host, Client, Peer, TextPacket, TankPacket } from "../src/native-transport.mjs";
import { decodeVariantList } from "../src/variant-list.mjs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalIdentityRegistry } from "../src/local-identities.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, isClientInventorySafeItem } from "../src/sandbox-protocol.mjs";
import { COMBUSTION_RECIPES } from "../src/combustible-box.mjs";
import { COMBINING_RECIPES } from '../src/chemical-combining.mjs';
import { MAX_DROPPED_OBJECT_UID, droppedObjectPickupToken, serializeDroppedObjectFooter, stageCreativeDroppedObject } from "../src/dropped-objects.mjs";
import { stageOrdinaryFistBreak } from "../src/loot-transactions.mjs";
import { PUMPKIN_CANDY_REQUIREMENTS, HAZMAT_CRAFTING_OUTFIT, RADIOACTIVE_BIT_RECIPES, INVENTORY_CRAFT_RECIPES, TOKEN_CURRENCY_PAIRS, WAR_BALLOON_BUCKET_PAIRS } from "../src/inventory-conversions.mjs";
import { clothingSlotForItem } from "../src/wearable-effects.mjs";
import { findDoorArrival } from "../src/interactive-tiles.mjs";

let requestedFilter;
try { requestedFilter = validateHeadlessArguments(process.argv.slice(2)); }
catch (error) { console.error(error.message); process.exit(2); }
if (requestedFilter === "--list-checks") {
  console.log(HEADLESS_FILTERS.filter(flag => flag !== "--list-checks").join("\n"));
  process.exit(0);
}

const serverPath = fileURLToPath(new URL("../src/server.mjs", import.meta.url));
const items = decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items;
const itemLookup = buildItemLookup(items);
const root = mkdtempSync(join(tmpdir(), "growtopia-protocol-"));
const dataDirectory = join(root, "data");
let child = null;
let serviceTimer = null;
const activeClients = new Set();
let logs = "";
const checks = [];

async function until(predicate, description, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = predicate();
    if (result) return result;
    if (child?.exitCode !== null && child?.exitCode !== undefined) {
      throw new Error(`Server exited while waiting for ${description}\n${logs.slice(-4000)}`);
    }
    await delay(10);
  }
  throw new Error(`Timed out waiting for ${description}\n${logs.slice(-4000)}`);
}

async function stopServer() {
  if (serviceTimer) { clearInterval(serviceTimer); serviceTimer = null; }
  for (const client of activeClients) client.host.close();
  activeClients.clear();
  if (!child) return;
  const running = child;
  child = null;
  if (running.exitCode !== null || running.signalCode !== null) return;
  await new Promise((resolve) => {
    const watchdog = setTimeout(() => running.kill("SIGKILL"), 2000);
    running.once("exit", () => { clearTimeout(watchdog); resolve(); });
    running.kill("SIGTERM");
  });
}

function variantValues(packet) {
  if (packet.length < 61 || packet.readUInt32LE(0) !== 4 || packet[4] !== 1) return [];
  return decodeVariantList(packet).map((entry) => entry.value);
}

function inventoryEntries(packet) {
  assert.equal(packet[4], 9);
  const data = packet.subarray(60);
  assert.equal(data[0], 1);
  assert.equal(data.length, 7 + data.readUInt16LE(5) * 4);
  return new Map(Array.from({ length: data.readUInt16LE(5) }, (_, index) => {
    const offset = 7 + index * 4;
    return [data.readUInt16LE(offset), data[offset + 2]];
  }));
}

// Registers (or logs in) a GrowID through the login page's API and returns the
// refresh token the client would receive from /player/growid/login/validate.
async function growIDAccountRequest(ports, mode, growId, password) {
  const response = await fetch(`http://127.0.0.1:${ports.login}/player/growid/account/${mode}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ growId, password }), signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  return response.json();
}

async function growIDValidate(ports, ticket) {
  const response = await fetch(`http://127.0.0.1:${ports.login}/player/growid/login/validate?ticket=${encodeURIComponent(ticket)}`,
    { signal: AbortSignal.timeout(3000) });
  assert.equal(response.status, 200);
  return JSON.parse(await response.text());
}

async function connect({ randomModule = null, enetPort = 0, serverPorts = null, localName = "offline-headless", autoLogin = true, worldName = "HEADLESS", probe = false, launchProfile = null, tokenLogin = false } = {}) {
  let launchError;
  if (!serverPorts) {
    logs = "";
    child = spawn(process.execPath, [...(randomModule ? ["--import", randomModule] : []), serverPath, "--state-dir", root, "--port", String(enetPort), "--login-port", "0", ...(probe ? ["--probe"] : [])], { stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => { logs += chunk; });
    child.stderr.on("data", (chunk) => { logs += chunk; });
    child.on("error", (error) => { launchError = error; });
  }
  const ports = serverPorts ?? await until(() => {
    if (launchError) throw launchError;
    const enet = /ENet listening on 127\.0\.0\.1:(\d+)/u.exec(logs);
    const login = /login shim listening on http:\/\/127\.0\.0\.1:(\d+)/u.exec(logs);
    return enet && login && { enet: Number(enet[1]), login: Number(login[1]) };
  }, "isolated server startup");
  assert.ok(ports.enet > 0 && ports.login > 0);
  const proofURL = `http://127.0.0.1:${ports.login}/offline/patch-ready`;
  const proof = (token) => fetch(proofURL, { method: "POST", headers: { "x-growtopia-patch-token": token, ...(launchProfile === null ? {} : { "x-growtopia-local-profile": launchProfile }) }, signal: AbortSignal.timeout(3000) });
  assert.equal((await proof("0".repeat(64))).status, 403);
  const token = readFileSync(join(root, "offline-patch-token"), "utf8").trim();
  assert.equal((await proof(token)).status, 204);
  assert.equal((await proof(token)).status, 403);

  const client = new Client({ enet: { ip: "127.0.0.1", port: 0, maxPeers: 2, channelLimit: 2, useNewPacket: { asClient: true } } });
  activeClients.add(client);
  const received = [];
  let peerID;
  client.host.setEmitter((event, ...args) => {
    if (event === "connect") peerID = args[0];
    if (event === "raw") received.push(Buffer.from(args[2]));
  });
  if (!serviceTimer) serviceTimer = setInterval(() => { for (const active of activeClients) active.host.service(); }, 1);
  assert.equal(client.connect("127.0.0.1", ports.enet), true);
  const waitPacket = (predicate, description, after = 0) => until(() => received.slice(after).find(predicate), description);
  const waitVariant = (name, after = 0, predicate = () => true) => waitPacket((packet) => {
    const values = variantValues(packet);
    return values[0] === name && predicate(values);
  }, name, after);
  await waitPacket((packet) => packet.readUInt32LE(0) === 1, "server hello");
  const send = (packet) => client.send(peerID, 0, packet);
  const login = async (name = localName) => {
    const mark = received.length;
    if (tokenLogin) {
      // A launch-profile proof selects the identity; the token is not consulted.
      const token = "T".repeat(43);
      // Match the real 5.55 client's captured login: no tankIDName or version.
      send(TextPacket.from(2, `protocol|225\nltoken|${token}\nplatformID|2\nadc|1`));
    } else {
      send(TextPacket.from(2, `protocol|225\ngame_version|5.55\ntankIDName|${name}`));
    }
    await waitVariant("OnSuperMainStartAcceptLogonHrdxs47254722215a", mark);
    if (tokenLogin) {
      send(TextPacket.from(2, "action|refresh_item_data"));
      await waitPacket(packet => packet.readUInt32LE(0) === 4 && packet[4] === 16, "item database", mark);
      send(TextPacket.from(2, "action|enter_game"));
      await waitVariant("OnRequestWorldSelectMenu", mark);
    }
    send(TextPacket.from(3, `action|join_request\nname|${worldName}`));
    await waitPacket(packet => packet.readUInt32LE(0) === 4 && packet[4] === 4, "world map", mark);
    await waitVariant("OnSetClothing", mark);
  };
  if (autoLogin) await login();
  const chat = (text) => {
    // SDK TextPacket.parse allocates JS string length and truncates UTF-8.
    // Send the native u32 message type + complete UTF-8 text + NUL instead.
    const bytes = Buffer.from(`action|input\n|text|${text}\0`, "utf8");
    const packet = Buffer.alloc(4 + bytes.length);
    packet.writeUInt32LE(2);
    bytes.copy(packet, 4);
    send(packet);
  };
  const tile = (itemID, x = 3, y = 2) => send(TankPacket.from({ type: 3, info: itemID, xPunch: x, yPunch: y }));
  const waitTile = (after, x = 3, y = 2) => waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 5 && packet.readInt32LE(48) === x && packet.readInt32LE(52) === y, "tile update", after);
  const waitInventory = async (after) => {
    try { return await waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 9, "inventory", after); }
    catch (error) {
      const responses = received.slice(after).map(variantValues).filter(values =>
        ["OnConsoleMessage", "OnTalkBubble"].includes(values[0])).slice(-12);
      error.message += `\nRecent inventory feedback: ${JSON.stringify(responses)}`;
      throw error;
    }
  };
  return { received, send, chat, tile, waitPacket, waitVariant, waitTile, waitInventory, ports, login,
    disconnect: () => new Peer(client, peerID).disconnect("normal"),
    close: () => { activeClients.delete(client); client.host.close(); },
  };
}

const waitPunchDamage = (c, after, x, y) => c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 8 && p.readInt32LE(48) === x && p.readInt32LE(52) === y, 'native punch damage', after);

async function runItemRecoveryChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  let c;
  const recoveryStore=freshStore(),recoveryWorld=recoveryStore.loadWorld("HEADLESS"),recoveryInventory=new Map(recoveryStore.loadPlayerState().inventory);
  for(const tile of recoveryWorld.tiles)if(tile.fg===4516 || itemLookup.byID.get(tile.fg)?.type===3){Object.assign(tile,{fg:0,flags:0,parent:0});delete tile.extra;}
  for(const tile of recoveryWorld.tiles)tile.parent=0;
  for(const [x,id] of [[37,242],[38,202]]) {
    Object.assign(recoveryWorld.tileAt(x,0),{fg:0,bg:0,flags:0,parent:0});delete recoveryWorld.tileAt(x,0).extra;
    assert.equal(applyBasicTileAction(recoveryWorld.tileAt(x,0),itemLookup.byID.get(id),{world:recoveryWorld}).changed,true);
  }
  for(const id of [242,202,6286])recoveryInventory.set(id,199);
  Object.assign(recoveryWorld.tileAt(10,0),{fg:6286,bg:0,flags:0,parent:0,extra:createStorageExtra()});
  const recoveryPlayer=recoveryStore.loadPlayerState();
  recoveryStore.saveWorldAndPlayerState(recoveryWorld,{
    inventory:recoveryInventory,
    clothing:Object.fromEntries(Object.keys(recoveryPlayer.clothing).map(slot=>[slot,0])),
    controls:{...recoveryPlayer.controls,instantBreak:true},
  });
  c=await connect();await c.waitInventory(0);
  for(const [x,id] of [[37,242],[38,202],[10,6286]]) {
    c.send(TankPacket.from({type:0,xPos:x*32,yPos:0}));
    const before=freshStore().loadWorld("HEADLESS"),objects=structuredClone(before.droppedObjects);
    const mark=c.received.length;c.tile(18,x,0);
    assert.equal(inventoryEntries(await c.waitInventory(mark)).get(id),200);
    await c.waitTile(mark,x,0);
    const effect=await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===19 && p[7]===5 && p.readInt32LE(48)===id,"item returns to avatar",mark);
    assert.equal(effect.readInt32LE(12),1);assert.equal(effect.readInt32LE(52),1);
    assert.equal(effect.readFloatLE(28),x*32+16);assert.equal(effect.readFloatLE(32),16);
    const after=freshStore().loadWorld("HEADLESS");assert.equal(after.tileAt(x,0).fg,0);
    assert.deepEqual(after.droppedObjects,objects);
    if(id===202)assert.equal(after.tiles.some(tile=>tile.parent===38),false);
    const repeat=c.received.length;c.tile(18,x,0);await c.waitTile(repeat,x,0);
    assert.equal(freshStore().loadPlayerState().inventory.get(id),200);
    assert.equal(c.received.slice(repeat).some(p=>p.readUInt32LE(0)===4 && p[4]===19 && p[7]===5),false);
  }
  const recoveredWorld=freshStore().loadWorld("HEADLESS").toJSON(),recoveredPlayer=freshStore().loadPlayerState();
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),recoveredWorld);
  assert.deepEqual(freshStore().loadPlayerState(),recoveredPlayer);
  await stopServer();
  const fullRecoveryStore=freshStore(),fullRecoveryWorld=fullRecoveryStore.loadWorld("HEADLESS");
  Object.assign(fullRecoveryWorld.tileAt(10,0),{fg:6286,bg:0,parent:0,flags:0,extra:createStorageExtra()});
  fullRecoveryStore.saveWorld(fullRecoveryWorld);
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:10*32,yPos:0}));
  const fullRecoveryMark=c.received.length;c.tile(18,10,0);
  await c.waitVariant("OnConsoleMessage",fullRecoveryMark,v=>v[1].includes("no room to pick it up"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),fullRecoveryWorld.toJSON());
  assert.deepEqual(freshStore().loadPlayerState(),recoveredPlayer);
  assert.equal(c.received.slice(fullRecoveryMark).some(p=>p.readUInt32LE(0)===4 && p[4]===19 && p[7]===5),false);
  checks.push("World and Small Locks and empty storage recover directly into backpack with native return effects, release ownership, create no ground loot, reject repeat/full-stack recovery and persist across restart");
  await stopServer();
}

async function runPlacementTargetChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(11,0),itemLookup.byID.get(12),{world});
  world.tileAt(11,0).extra.label="Keep this door";
  applyBasicTileAction(world.tileAt(12,0),itemLookup.byID.get(202),{world});
  const inventory=new Map([[18,1],[32,1],[2,1],[12,1],[14,1]]);
  store.saveWorldAndPlayerState(world,{inventory});
  let c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:11*32,yPos:0}));
  const beforeWorld=freshStore().loadWorld("HEADLESS").toJSON(),beforePlayer=freshStore().loadPlayerState();
  for(const [id,x] of [[2,11],[12,11],[2,12]]) {
    const mark=c.received.length;c.tile(id,x,0);
    await c.waitTile(mark,x,0);
    await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Break the existing foreground"));
    await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/cant_place_tile.wav");
    assert.equal(c.received.slice(mark).some(p=>variantValues(p)[1]==="audio/tile_created.wav"),false);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),beforeWorld);
    assert.deepEqual(freshStore().loadPlayerState(),beforePlayer);
  }
  const mark=c.received.length;c.tile(14,11,0);
  assert.equal(inventoryEntries(await c.waitInventory(mark)).has(14),false);
  await c.waitTile(mark,11,0);
  const after=freshStore().loadWorld("HEADLESS");
  assert.equal(after.tileAt(11,0).fg,12);assert.equal(after.tileAt(11,0).bg,14);
  assert.equal(after.tileAt(11,0).extra.label,"Keep this door");
  assert.equal(after.tileAt(12,0).fg,202);
  const savedWorld=after.toJSON(),savedPlayer=freshStore().loadPlayerState();
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),savedWorld);
  assert.deepEqual(freshStore().loadPlayerState(),savedPlayer);
  checks.push("ordinary foreground placement cannot overwrite blocks, reset Door data or release area locks; rejected attempts retain inventory and use failure feedback, while background placement remains valid and persists across restart");
  await stopServer();
}

async function runGrowSprayChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup}),plantedAt=Date.now();
  for(const x of [3,4])Object.assign(world.tileAt(x,0),{fg:543,extra:{kind:"seed",placedAtMs:plantedAt,fruitCount:4,willSpawnSeed:true}});
  Object.assign(world.tileAt(5,0),{fg:3,extra:{kind:"seed",placedAtMs:0,fruitCount:2,willSpawnSeed:false}});
  Object.assign(world.tileAt(6,0),{fg:3616,flags:0});
  const inventory=new Map([[18,1],[32,1],[242,1],...[228,10672,1778,1062,12600,13574].map(id=>[id,1])]);
  store.saveWorldAndPlayerState(world,{inventory});
  const guardianFixturePlayer = store.loadPlayerState();
  store.saveWorldAndPlayerState(world, { ...guardianFixturePlayer, controls: { ...guardianFixturePlayer.controls, instantBreak: false }, clothing: { ...guardianFixturePlayer.clothing, hand: 0 } });
  let c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:4*32,yPos:0}));
  let age=plantedAt;
  for(const [id,hours] of [[228,1],[10672,1],[1778,24],[1062,720]]) {
    let mark=c.received.length;c.tile(id,5,0);
    await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("already ready"));
    assert.equal(freshStore().loadPlayerState().inventory.get(id),1);
    assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==="OnPlayPositioned"),false);
    mark=c.received.length;c.tile(id,3,0);
    assert.equal(inventoryEntries(await c.waitInventory(mark)).has(id),false);
    await c.waitTile(mark,3,0);await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/spray.wav");
    age-=hours*3_600_000;
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(3,0).extra.placedAtMs,age);
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(4,0).extra.placedAtMs,plantedAt);
    mark=c.received.length;c.tile(id,3,0);
    await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("spray in your backpack"));
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(3,0).extra.placedAtMs,age);
    assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==="OnPlayPositioned"),false);
  }
  let mark=c.received.length;c.tile(12600,3,0);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("World Lock owner"));
  assert.equal(freshStore().loadPlayerState().inventory.get(12600),1);
  mark=c.received.length;c.tile(242,2,0);await c.waitTile(mark,2,0);
  const confirmation=(button="use_spray")=>TextPacket.from(2,`action|dialog_return\ndialog_name|world_grow_spray\nbuttonClicked|${button}\nsprayItemID|228\nx|39\ny|23`);
  const beforeCancel=freshStore().loadWorld("HEADLESS").toJSON(),playerBeforeCancel=freshStore().loadPlayerState();
  mark=c.received.length;c.send(TankPacket.from({type:10,info:12600}));
  await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("world_grow_spray")&&v[1].includes("Use Spray"));
  c.send(confirmation("Cancel"));mark=c.received.length;c.send(confirmation());
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("confirmation expired"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),beforeCancel);
  assert.deepEqual(freshStore().loadPlayerState(),playerBeforeCancel);
  // Starting another tile interaction invalidates the open confirmation.
  mark=c.received.length;c.tile(12600,3,0);await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("world_grow_spray"));
  mark=c.received.length;c.tile(18,6,0);await waitPunchDamage(c,mark,6,0);
  mark=c.received.length;c.send(confirmation());await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("confirmation expired"));
  mark=c.received.length;c.send(TankPacket.from({type:10,info:12600}));
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Can't use consumables"));
  assert.equal(freshStore().loadPlayerState().inventory.get(12600),1);
  await delay(4050); // Guardian toggles again only after Restore.
  mark=c.received.length;c.tile(18,6,0);await waitPunchDamage(c,mark,6,0);
  for(const [id,hours] of [[12600,720],[13574,24]]) {
    const before=freshStore().loadWorld("HEADLESS"),previousPlayer=freshStore().loadPlayerState();
    mark=c.received.length;c.send(TankPacket.from({type:10,info:id}));
    await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("world_grow_spray"));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),before.toJSON());
    assert.deepEqual(freshStore().loadPlayerState(),previousPlayer);
    mark=c.received.length;c.send(confirmation());
    assert.equal(inventoryEntries(await c.waitInventory(mark)).has(id),false);
    await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/spray.wav");
    const after=freshStore().loadWorld("HEADLESS");
    for(const x of [3,4]) {
      assert.equal(after.tileAt(x,0).extra.placedAtMs,before.tileAt(x,0).extra.placedAtMs-hours*3_600_000);
      assert.equal(after.tileAt(x,0).extra.fruitCount,4);assert.equal(after.tileAt(x,0).extra.willSpawnSeed,true);
    }
    assert.deepEqual(after.tileAt(5,0),before.tileAt(5,0));
    mark=c.received.length;c.send(confirmation());await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("confirmation expired"));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),after.toJSON());
  }
  const savedWorld=freshStore().loadWorld("HEADLESS").toJSON(),savedPlayer=freshStore().loadPlayerState();
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),savedWorld);
  assert.deepEqual(freshStore().loadPlayerState(),savedPlayer);
  checks.push("all six sprays consume one owned item with exact growth, preserve mature trees, reject empty supplies and nonowners, bind world-spray confirmation to current interaction, support Cancel and native inventory activation, block Guardian and replay, and persist all growth/debits across restart");
  await stopServer();
}

async function runTileFinishChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
  Object.assign(world.tileAt(3,0),{fg:2,bg:14,flags:0});
  Object.assign(world.tileAt(5,0),{fg:0,bg:14,flags:0});
  Object.assign(world.tileAt(6,0),{fg:3616,flags:0});
  const inventory=new Map([[18,1],[32,1],[3494,1],[1866,3],...[3478,3480,3482,3484,3486,3488,3490].map(id=>[id,1]),[3492,7]]);
  const player=store.loadPlayerState();
  store.saveWorldAndPlayerState(world,{inventory,clothing:Object.fromEntries(Object.keys(player.clothing).map(slot=>[slot,0]))});
  const guardianFixturePlayer = store.loadPlayerState();
  store.saveWorldAndPlayerState(world, { ...guardianFixturePlayer, controls: { ...guardianFixturePlayer.controls, instantBreak: false }, clothing: { ...guardianFixturePlayer.clothing, hand: 0 } });
  let c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:4*32,yPos:0}));
  let mark=c.received.length;c.tile(3478,3,0);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Equip a Paintbrush"));
  assert.equal(freshStore().loadPlayerState().inventory.get(3478),1);
  mark=c.received.length;c.send(TankPacket.from({type:10,info:3494}));await c.waitVariant("OnSetClothing",mark);
  for(const id of [3478,3480,3482,3484,3486,3488,3490]) {
    mark=c.received.length;c.tile(id,3,0);
    assert.equal(inventoryEntries(await c.waitInventory(mark)).has(id),false);await c.waitTile(mark,3,0);
    mark=c.received.length;c.tile(id,3,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("in your backpack"));
    mark=c.received.length;c.tile(3492,3,0);await c.waitInventory(mark);
    assert.equal((await c.waitTile(mark,3,0)).readUInt16LE(66),0);
  }
  assert.equal(freshStore().loadPlayerState().inventory.has(3492),false);
  assert.equal(freshStore().loadPlayerState().inventory.get(3494),1);
  for(const [x,expected,count] of [[4,0x800,2],[4,0,2],[4,0x800,1],[5,0x800,0]]) {
    mark=c.received.length;c.tile(1866,x,0);
    assert.equal(inventoryEntries(await c.waitInventory(mark)).get(1866)??0,count);
    assert.equal((await c.waitTile(mark,x,0)).readUInt16LE(66),expected);
  }
  mark=c.received.length;c.tile(1866,4,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("in your backpack"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(4,0).flags,0x800);
  mark=c.received.length;c.chat("/item 1866 1");await c.waitInventory(mark);
  mark=c.received.length;c.tile(18,6,0);await waitPunchDamage(c,mark,6,0);
  mark=c.received.length;c.tile(1866,4,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Can't use consumables"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(4,0).flags,0x800);
  assert.equal(freshStore().loadPlayerState().inventory.get(1866),1);
  const savedWorld=freshStore().loadWorld("HEADLESS").toJSON(),savedPlayer=freshStore().loadPlayerState();
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),savedWorld);
  assert.deepEqual(freshStore().loadPlayerState(),savedPlayer);
  checks.push("all paints and varnish consume owned buckets, keep Paintbrush, reject exhausted inventory; empty/background glue consumes on application and is free to remove with an owned bottle, obeys Guardian and survives restart");
  await stopServer();
}

async function runDoorMoverChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(3,0),itemLookup.byID.get(242),{world});
  Object.assign(world.tileAt(6,0),{fg:3616,flags:0x40});
  const inventory=new Map([[18,1],[32,1],[1404,2]]);
  store.saveWorldAndPlayerState(world,{inventory,gems:123});
  const guardianFixturePlayer = store.loadPlayerState();
  store.saveWorldAndPlayerState(world, { ...guardianFixturePlayer, controls: { ...guardianFixturePlayer.controls, instantBreak: false }, clothing: { ...guardianFixturePlayer.clothing, hand: 0 } });
  let c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:10*32,yPos:0}));
  let mark=c.received.length;c.tile(1404,10,0);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Can't use consumables"));
  assert.equal(freshStore().loadPlayerState().inventory.get(1404),2);
  c.send(TankPacket.from({type:0,xPos:6*32,yPos:0}));
  mark=c.received.length;c.tile(18,6,0);await waitPunchDamage(c,mark,6,0);
  for(const [x,count] of [[10,1],[12,0]]) {
    c.send(TankPacket.from({type:0,xPos:x*32,yPos:0}));
    mark=c.received.length;c.tile(1404,x,0);
    assert.equal(inventoryEntries(await c.waitInventory(mark)).get(1404)??0,count);
    await c.waitVariant("OnSpawn",mark,v=>v[1].includes(`posXY|${x*32}|0\n`));
    await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("One Door Mover was used"));
    assert.deepEqual(findDoorArrival(freshStore().loadWorld("HEADLESS")),{x,y:0,source:"main-door"});
    assert.equal(freshStore().loadPlayerState().inventory.get(1404)??0,count);
    const before=freshStore().loadWorld("HEADLESS").toJSON();
    mark=c.received.length;c.tile(1404,x,0);
    await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes(count?"two empty foreground":"Door Mover in your backpack"));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),before);
  }
  const savedWorld=freshStore().loadWorld("HEADLESS").toJSON(),savedPlayer=freshStore().loadPlayerState();
  assert.equal(savedPlayer.gems,123);
  await stopServer();c=await connect();
  assert.equal(inventoryEntries(await c.waitInventory(0)).has(1404),false);
  await c.waitVariant("OnSpawn",0,v=>v[1].includes("posXY|384|0\n"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),savedWorld);
  assert.deepEqual(freshStore().loadPlayerState(),savedPlayer);
  checks.push("Door Mover consumes one owned device per relocation, including last stack item, rejects Guardian/occupied targets/exhausted inventory, preserves gems and persists relocated entrance and debit through restart");
  await stopServer();
}

async function runWaterBucketChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
  Object.assign(world.tileAt(4,0),{fg:2,bg:14,flags:0x1000});
  Object.assign(world.tileAt(6,0),{fg:3616,flags:0});
  const player=store.loadPlayerState();
  store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1],[822,1]]),firesExtinguished:99,gems:123,
    clothing:Object.fromEntries(Object.keys(player.clothing).map(slot=>[slot,0]))});
  const guardianFixturePlayer = store.loadPlayerState();
  store.saveWorldAndPlayerState(world, { ...guardianFixturePlayer, controls: { ...guardianFixturePlayer.controls, instantBreak: false }, clothing: { ...guardianFixturePlayer.clothing, hand: 0 } });
  let c=await connect();await c.waitInventory(0);
  const entry=findDoorArrival(world);
  for(const y of [entry.y,entry.y+1]) {
    const mark=c.received.length;c.tile(822,entry.x,y);
    await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Water cannot be changed"));
    assert.equal(freshStore().loadPlayerState().inventory.get(822),1);
  }
  c.send(TankPacket.from({type:0,xPos:5*32,yPos:0}));
  let mark=c.received.length;c.tile(822,3,0);
  assert.equal(inventoryEntries(await c.waitInventory(mark)).has(822),false);
  assert.equal((await c.waitTile(mark,3,0)).readUInt16LE(66),0x400);
  mark=c.received.length;c.tile(822,3,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Water Bucket in your backpack"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(3,0).flags,0x400);
  mark=c.received.length;c.tile(822,4,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Water Bucket in your backpack"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(4,0).flags,0x1000);
  assert.equal(freshStore().loadPlayerState().firesExtinguished,99);
  mark=c.received.length;c.chat("/item 822 200");await c.waitInventory(mark);
  mark=c.received.length;c.tile(822,3,0);
  assert.equal(inventoryEntries(await c.waitInventory(mark)).get(822),200);
  assert.equal((await c.waitTile(mark,3,0)).readUInt16LE(66),0);
  mark=c.received.length;c.tile(822,3,0);
  assert.equal(inventoryEntries(await c.waitInventory(mark)).get(822),199);await c.waitTile(mark,3,0);
  mark=c.received.length;c.tile(822,3,0);
  const scooped=inventoryEntries(await c.waitInventory(mark)).get(822);
  assert.ok(scooped===199||scooped===200);
  assert.equal((await c.waitTile(mark,3,0)).readUInt16LE(66),0);
  assert.equal(freshStore().loadPlayerState().inventory.get(822),scooped);
  mark=c.received.length;c.chat("/item 822 1");await c.waitInventory(mark);
  mark=c.received.length;c.tile(18,6,0);await waitPunchDamage(c,mark,6,0);
  for(const x of [3,4]) {
    mark=c.received.length;c.tile(822,x,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Can't use consumables"));
    assert.equal(freshStore().loadPlayerState().inventory.get(822),1);
  }
  await delay(4050); // Guardian protection changes only after Restore.
  mark=c.received.length;c.tile(18,6,0);await waitPunchDamage(c,mark,6,0);
  mark=c.received.length;c.tile(822,4,0);
  const extinguished=inventoryEntries(await c.waitInventory(mark));
  assert.equal(extinguished.has(822),false);assert.equal(extinguished.get(3090),1);
  assert.equal((await c.waitTile(mark,4,0)).readUInt16LE(66),0);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("You rescued a Highly Combustible Box"));
  assert.equal(freshStore().loadPlayerState().firesExtinguished,100);
  mark=c.received.length;c.tile(822,4,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Water Bucket in your backpack"));
  assert.equal(freshStore().loadPlayerState().firesExtinguished,100);
  const savedWorld=freshStore().loadWorld("HEADLESS").toJSON(),savedPlayer=freshStore().loadPlayerState();
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),savedWorld);
  assert.deepEqual(freshStore().loadPlayerState(),savedPlayer);
  checks.push("Water Bucket consumes on fill and fire, rejects missing supply and protected door/bedrock, scoops without consuming held bucket or overflowing 200, obeys Guardian, awards the 100-fire reward with last-bucket debit and preserves all state across restart");
  await stopServer();
}

async function runSeedSupportChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
  const cases=[[3,0,0,false],[4,2,0,true],[5,102,0,true],[6,3796,0,false],[7,12,0,false],
    [8,598,0,true],[9,598,0x40,false]];
  for(const [x,id,flags] of cases) {
    if(id)assert.equal(applyBasicTileAction(world.tileAt(x,1),itemLookup.byID.get(id),{world}).changed,true,`support fixture ${id}`);
    world.tileAt(x,1).flags|=flags;
  }
  Object.assign(world.tileAt(15,0),{fg:3,flags:0,extra:{kind:"seed",placedAtMs:Date.now(),fruitCount:3,willSpawnSeed:true}});
  const player=store.loadPlayerState();
  store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1],[3,10],[15,1],[2,1]]),
    clothing:Object.fromEntries(Object.keys(player.clothing).map(slot=>[slot,0]))});
  let c=await connect();await c.waitInventory(0);let count=10;
  for(const [x,id,flags,supported] of cases) {
    c.send(TankPacket.from({type:0,xPos:x*32,yPos:0}));
    const mark=c.received.length;c.tile(3,x,0);
    if(supported) {
      assert.equal(inventoryEntries(await c.waitInventory(mark)).get(3),--count);
      assert.equal((await c.waitTile(mark,x,0)).readUInt16LE(60),3);
      await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/tile_created.wav");
    } else {
      await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("seed needs a supporting tile"));
      assert.equal((await c.waitTile(mark,x,0)).readUInt16LE(60),0);
      assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==="OnPlayPositioned"),false);
    }
    assert.equal(freshStore().loadPlayerState().inventory.get(3),count);
  }
  c.send(TankPacket.from({type:0,xPos:15*32,yPos:0}));
  let mark=c.received.length;c.tile(15,15,0);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("seed needs a supporting tile"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(15,0).fg,3);
  assert.equal(freshStore().loadPlayerState().inventory.get(15),1);
  assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==="OnPlayPositioned"),false);
  mark=c.received.length;c.tile(2,15,1);await c.waitTile(mark,15,1);
  mark=c.received.length;c.tile(15,15,0);
  assert.equal(inventoryEntries(await c.waitInventory(mark)).has(15),false);
  assert.equal((await c.waitTile(mark,15,0)).readUInt16LE(60),13);
  await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/success.wav");
  const savedWorld=freshStore().loadWorld("HEADLESS").toJSON(),savedPlayer=freshStore().loadPlayerState();
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),savedWorld);
  assert.deepEqual(freshStore().loadPlayerState(),savedPlayer);
  checks.push("ordinary seed planting and splicing require support: Dirt/Wooden Platform and correctly toggled gates permit planting, empty/noncollidable/One-Way targets reject without debit or success sound, restored support enables splicing and all changes persist across restart");
  await stopServer();
}

async function runLockPermissionChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  for(const mode of ["private","public","access"]) {
    const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
    applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(242),{world});
    Object.assign(world.tileAt(2,0).extra,{ownerUserID:2,accessIDs:mode==="access"?[1]:[]});
    world.tileAt(2,0).flags=mode==="public"?0x80:0;
    applyBasicTileAction(world.tileAt(20,0),itemLookup.byID.get(202),{world});
    world.tileAt(20,0).extra.ownerUserID=3;
    Object.assign(world.tileAt(11,0),{fg:2});
    Object.assign(world.tileAt(15,0),{fg:2});
    Object.assign(world.tileAt(22,0),{fg:2,flags:0x1000});
    Object.assign(world.tileAt(12,0),{fg:3,extra:{kind:"seed",placedAtMs:0,fruitCount:3,willSpawnSeed:true}});
    assert.equal(world.tileAt(21,0).parent,20);
    const player=store.loadPlayerState();
    store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1],[2,2],[202,1],[822,2],[3478,2],[1866,2],[3494,1]]),
      controls:{...player.controls,instantBreak:false},clothing:Object.fromEntries(Object.keys(player.clothing).map(slot=>[slot,slot==="hand"?3494:0]))});
    let c=await connect();await c.waitInventory(0);
    const accepted=mode!=="private";
    c.send(TankPacket.from({type:0,xPos:10*32,yPos:0}));
    let mark=c.received.length;c.tile(2,10,0);
    if(accepted) {assert.equal(inventoryEntries(await c.waitInventory(mark)).get(2),1);await c.waitTile(mark,10,0);}
    else {await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("permission to build"));assert.equal(freshStore().loadPlayerState().inventory.get(2),2);}
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(10,0).fg,accepted?2:0);
    for(const x of [11,12]) {
      mark=c.received.length;
      const punches=accepted&&x===11?itemLookup.byID.get(2).breakHits:1;
      for(let hit=0;hit<punches;hit++)c.tile(18,x,0);
      if(accepted) await c.waitTile(mark,x,0);
      else await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes(x===11?"permission to break":"permission to harvest"));
      if(!accepted)assert.equal((await c.waitTile(mark,x,0)).readUInt16LE(60),x===11?2:3);
      assert.equal(freshStore().loadWorld("HEADLESS").tileAt(x,0).fg,accepted?0:x===11?2:3);
    }
    for(const [id,x] of [[2,21],[202,14],[18,2],[18,20]]) {
      c.send(TankPacket.from({type:0,xPos:x*32,yPos:0}));
      mark=c.received.length;c.tile(id,x,0);
      await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes(id===18?"permission to break":"permission to build"));
      if(id===18)assert.equal((await c.waitTile(mark,x,0)).readUInt16LE(60),x===2?242:202);
    }
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(21,0).fg,0);
    assert.equal(freshStore().loadPlayerState().inventory.get(202),1);
    c.send(TankPacket.from({type:0,xPos:16*32,yPos:0}));
    mark=c.received.length;c.tile(822,16,0);
    if(mode==="access") {
      assert.equal(inventoryEntries(await c.waitInventory(mark)).get(822),1);
      assert.equal((await c.waitTile(mark,16,0)).readUInt16LE(66),0x400);
    } else {
      await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("access to change water"));
      assert.equal(freshStore().loadPlayerState().inventory.get(822),2);
      assert.equal(freshStore().loadWorld("HEADLESS").tileAt(16,0).flags,0);
    }
    c.send(TankPacket.from({type:0,xPos:21*32,yPos:0}));
    mark=c.received.length;c.tile(822,21,0);
    await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("access to change water"));
    const previousFireCount=freshStore().loadPlayerState().firesExtinguished;
    mark=c.received.length;c.tile(822,22,0);
    const afterFireInventory=inventoryEntries(await c.waitInventory(mark));
    assert.equal(afterFireInventory.get(822)??0,mode==="access"?0:1);
    assert.equal((await c.waitTile(mark,22,0)).readUInt16LE(66)&0x1400,0);
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(22,0).flags,0);
    await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Fire extinguished"));
    assert.equal(freshStore().loadPlayerState().firesExtinguished,previousFireCount+1);
    for(const id of [3478,1866]) {
      c.send(TankPacket.from({type:0,xPos:15*32,yPos:0}));
      mark=c.received.length;c.tile(id,15,0);
      if(accepted) {
        assert.equal(inventoryEntries(await c.waitInventory(mark)).get(id),1);
        await c.waitTile(mark,15,0);
      } else {
        await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("access to change this tile's finish"));
        assert.equal(freshStore().loadPlayerState().inventory.get(id),2);
      }
      c.send(TankPacket.from({type:0,xPos:21*32,yPos:0}));
      mark=c.received.length;c.tile(id,21,0);
      await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("access to change this tile's finish"));
    }
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(15,0).flags,accepted?0x2800:0);
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(21,0).flags,0);
    if(accepted) {
      c.send(TankPacket.from({type:0,xPos:15*32,yPos:0}));
      mark=c.received.length;c.tile(1866,15,0);
      assert.equal(inventoryEntries(await c.waitInventory(mark)).get(1866),1);
      await c.waitTile(mark,15,0);
      assert.equal(freshStore().loadWorld("HEADLESS").tileAt(15,0).flags,0x2000);
    }
    c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
    mark=c.received.length;c.tile(32,2,0);
    const dialog=variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("lock_view")))[1];
    assert.ok(!dialog.includes("checkbox_public"));
    const before=freshStore().loadWorld("HEADLESS").toJSON();
    c.send(TextPacket.from(2,"action|dialog_return\ndialog_name|lock_edit\ntilex|2\ntiley|0\ncheckbox_public|1\nbuttonClicked|OK"));
    mark=c.received.length;c.chat("/events");await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Use /event"));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),before);
    const savedPlayer=freshStore().loadPlayerState();
    await stopServer();c=await connect();await c.waitInventory(0);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),before);
    assert.deepEqual(freshStore().loadPlayerState(),savedPlayer);
    await stopServer();
  }
  checks.push("private/public/access-list lock permissions gate ordinary placement, breaking and harvesting, reject the first unauthorized hit with tile resync, allow listed water editing but reject public-only water editing, apply paint/glue for public or listed access with area overrides and free authorized ungluing, and permit strangers to extinguish fire; area locks override world permission, nonowners cannot place/remove locks or edit settings, forged replies preserve state and permissions/results persist after restart");
}

async function runUnaccessChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
  for(const [x,id,owner] of [[2,242,2],[20,202,3],[30,202,1]]) {
    applyBasicTileAction(world.tileAt(x,0),itemLookup.byID.get(id),{world});
    Object.assign(world.tileAt(x,0).extra,{ownerUserID:owner,accessIDs:owner===1?[7,-120]:[1,7,-120]});
  }
  const other=LocalWorld.fromJSON({...structuredClone(world.toJSON()),name:"OTHERACCESS"},{itemLookup});store.saveWorld(other);
  const player=store.loadPlayerState();
  store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1],[2,2]]),
    controls:{...player.controls,instantBreak:false},clothing:Object.fromEntries(Object.keys(player.clothing).map(slot=>[slot,0]))});
  let c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
  let mark=c.received.length;c.tile(32,2,0);
  const dialog=variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("lock_view")))[1];
  assert.ok(dialog.includes("lock_remove_access"));assert.ok(dialog.includes("embed_data|tilex|2"));
  const reply="action|dialog_return\ndialog_name|lock_view\ntilex|2\ntiley|0\nbuttonClicked|lock_remove_access\nuserID|7\nownerUserID|1\ncheckbox_public|1";
  mark=c.received.length;c.send(TextPacket.from(2,reply));
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Removed your access from this lock"));
  await c.waitTile(mark,2,0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.accessIDs,[7,-120]);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(20,0).extra.accessIDs,[1,7,-120]);
  mark=c.received.length;c.send(TextPacket.from(2,reply));
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
  c.send(TankPacket.from({type:0,xPos:10*32,yPos:0}));
  mark=c.received.length;c.tile(2,10,0);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("permission to build"));
  // An open area-lock dialog must expire when the command removes access.
  c.send(TankPacket.from({type:0,xPos:20*32,yPos:0}));
  mark=c.received.length;c.tile(32,20,0);
  await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("lock_remove_access"));
  mark=c.received.length;c.chat("/unaccess");
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Removed your access from 1 lock(s)"));
  await c.waitTile(mark,20,0);
  mark=c.received.length;c.send(TextPacket.from(2,reply.replace("tilex|2\n","tilex|20\n")));
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
  mark=c.received.length;c.tile(2,21,0);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("permission to build"));
  mark=c.received.length;c.chat("/unaccess");
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Removed your access from 0 lock(s)"));
  const expected=structuredClone(world.toJSON());for(const i of [2,20])expected.tiles[i].extra.accessIDs=[7,-120];
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),expected);
  assert.deepEqual(freshStore().loadWorld("OTHERACCESS").toJSON(),other.toJSON());
  const savedPlayer=freshStore().loadPlayerState();assert.equal(savedPlayer.inventory.get(2),2);
  await stopServer();c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),expected);
  assert.deepEqual(freshStore().loadPlayerState(),savedPlayer);
  mark=c.received.length;c.tile(32,2,0);
  const afterDialog=variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("lock_view")))[1];
  assert.ok(!afterDialog.includes("lock_remove_access"));
  await stopServer();
  checks.push("lock dialog and /unaccess remove only the local player's listed access, preserve owners, other entries and other worlds, expire stale/duplicate replies, immediately revoke building and persist after restart");
}

async function runNameColorChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  for(const mode of ["owner","admin-command","admin-dialog","public","area"]) {
    const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
    applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(mode==="area"?202:242),{world});
    store.saveWorld(LocalWorld.create("NAMEPLAIN",40,24,{itemLookup}));
    const lock=world.tileAt(2,0);
    Object.assign(lock.extra,{ownerUserID:mode==="owner"||mode==="area"?1:2,accessIDs:mode.startsWith("admin")?[1]:[]});
    if(mode==="public")lock.flags=0x80;
    store.saveTitlePreferences(createTitlePreferences({legendary:true}));
    const player=store.loadPlayerState();
    store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1]]),
      controls:{...player.controls,instantBreak:true},clothing:Object.fromEntries(Object.keys(player.clothing).map(slot=>[slot,0]))});
    const originalProfile=store.loadPlayerState().profile;
    const raw=originalProfile.displayName,name=color=>`${color}${raw} of Legend`+"``";
    let color=mode==="owner"?"`2":mode.startsWith("admin")?"`^":"`w";
    let c=await connect();await c.waitInventory(0);
    c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
    assert.ok(variantValues(await c.waitVariant("OnSpawn"))[1].includes(`name|${name(color)}\n`));
    if(mode.startsWith("admin")) {
      let mark=c.received.length;
      if(mode==="admin-dialog") {
        c.tile(32,2,0);await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("lock_remove_access"));
        mark=c.received.length;c.send(TextPacket.from(2,"action|dialog_return\ndialog_name|lock_view\ntilex|2\ntiley|0\nbuttonClicked|lock_remove_access"));
      } else c.chat("/unaccess");
      await c.waitVariant("OnNameChanged",mark,v=>v[1]===name("`w"));color="`w";
    } else if(mode==="owner") {
      let mark=c.received.length;c.tile(18,2,0);
      await c.waitVariant("OnNameChanged",mark,v=>v[1]===name("`w"));
      assert.equal(inventoryEntries(await c.waitInventory(mark)).get(242),1);
      mark=c.received.length;c.tile(242,2,0);
      await c.waitVariant("OnNameChanged",mark,v=>v[1]===name("`2"));
      assert.equal(inventoryEntries(await c.waitInventory(mark)).has(242),false);
    }
    if(mode==="owner") {
      for(const [destination,expectedColor] of [["NAMEPLAIN","`w"],["HEADLESS","`2"]]) {
        const mark=c.received.length;
        c.send(TextPacket.from(3,`action|join_request\nname|${destination}`));
        const spawn=variantValues(await c.waitVariant("OnSpawn",mark))[1];
        assert.ok(spawn.includes(`name|${name(expectedColor)}\n`),spawn);
      }
    }
    assert.deepEqual(freshStore().loadPlayerState().profile,originalProfile);
    const saved=freshStore().loadWorld("HEADLESS").toJSON();
    await stopServer();c=await connect();await c.waitInventory(0);
    assert.ok(variantValues(await c.waitVariant("OnSpawn"))[1].includes(`name|${name(color)}\n`));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),saved);
    await stopServer();
  }
  checks.push("world owner/admin native names use dark/light green, public and area locks retain white, Legendary composes without renaming the profile, lock removal/replacement and both unaccess paths update immediately and restart preserves presentation");
}

async function runIgnoreAirChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  for(const id of [202,204,206,4994]) {
    const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
    applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(id),{world});
    Object.assign(world.tileAt(3,0),{fg:2});Object.assign(world.tileAt(4,0),{bg:14});
    Object.assign(world.tileAt(5,0),{fg:2});Object.assign(world.tileAt(7,0),{fg:2});
    const player=store.loadPlayerState();
    store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1],[2,2]]),
      controls:{...player.controls,instantBreak:true},clothing:Object.fromEntries(Object.keys(player.clothing).map(slot=>[slot,0]))});
    let c=await connect();await c.waitInventory(0);
    const edit=async (ignore,button)=>{
      c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
      let mark=c.received.length;c.tile(32,2,0);
      const dialog=variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("lock_edit")))[1];
      assert.ok(dialog.includes("checkbox_ignore|Ignore empty air|"));
      mark=c.received.length;c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|lock_edit\ntilex|2\ntiley|0\ncheckbox_public|0\ncheckbox_ignore|${ignore}\nbuttonClicked|${button}`));
      await c.waitTile(mark,2,0);
    };
    const originalParents=world.tiles.map(t=>t.parent);
    await edit(1,"OK");
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.settings&1,1);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").tiles.map(t=>t.parent),originalParents);
    await stopServer();c=await connect();await c.waitInventory(0);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").tiles.map(t=>t.parent),originalParents);
    await edit(1,"lock_reapply");
    let after=freshStore().loadWorld("HEADLESS");
    assert.deepEqual(after.tiles.flatMap((tile,index)=>tile.parent===2?[index]:[]),[3,4,5]);
    // Breaking the background bridge must preserve coverage until Re-apply.
    let mark=c.received.length;c.tile(18,4,0);
    await c.waitPacket(packet=>packet.readUInt32LE(0)===4&&packet[4]===5&&packet.readInt32LE(48)===4&&packet.readInt32LE(52)===0&&packet.readUInt16LE(62)===0,"background bridge removed",mark);
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(4,0).bg,0);
    await stopServer();c=await connect();await c.waitInventory(0);
    after=freshStore().loadWorld("HEADLESS");assert.equal(after.tileAt(5,0).parent,2);assert.equal(after.tileAt(4,0).parent,2);
    await edit(1,"lock_reapply");
    assert.deepEqual(freshStore().loadWorld("HEADLESS").tiles.flatMap((tile,index)=>tile.parent===2?[index]:[]),[3]);
    await edit(0,"lock_reapply");
    after=freshStore().loadWorld("HEADLESS");
    assert.equal(after.tiles.filter(t=>t.parent===2).length,id===202?10:id===204?48:200);
    assert.equal(after.tileAt(2,0).extra.settings&1,0);
    const expected=after.toJSON(),savedPlayer=freshStore().loadPlayerState();
    await stopServer();c=await connect();await c.waitInventory(0);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),expected);
    assert.deepEqual(freshStore().loadPlayerState(),savedPlayer);
    await stopServer();
  }
  checks.push("all four area-lock dialogs persist Ignore empty air without moving coverage on Save or entry; Re-apply follows connected foreground/background, cannot cross gaps, retains broken-bridge coverage until reapplication, restores normal capacity when disabled, and survives restart");
}

async function runBuilderChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  for(const buildOnly of [0,1])for(const role of ["public","admin","limited","private"]) {
    const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
    applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(4994),{world});
    Object.assign(world.tileAt(4,0),{fg:2});
    const player=store.loadPlayerState();
    store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1],[2,2]]),controls:{...player.controls,instantBreak:true},
      clothing:Object.fromEntries(Object.keys(player.clothing).map(slot=>[slot,0]))});
    let c=await connect();await c.waitInventory(0);
    c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
    let mark=c.received.length;c.tile(32,2,0);
    const dialog=variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("lock_edit")))[1];
    assert.ok(dialog.includes("checkbox_buildonly"));assert.ok(dialog.includes("checkbox_admins"));
    const response=button=>TextPacket.from(2,`action|dialog_return\ndialog_name|lock_edit\ntilex|2\ntiley|0\ncheckbox_public|${role==="public"?1:0}\ncheckbox_ignore|0\ncheckbox_buildonly|${buildOnly}\ncheckbox_admins|${role==="limited"?1:0}\nbuttonClicked|${button}`);
    mark=c.received.length;c.send(response("Cancel"));c.chat("/events");
    await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Use /event"));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),world.toJSON());
    assert.ok(!c.received.slice(mark).some(packet=>variantValues(packet)[1]?.includes?.("local edit was ignored")));
    mark=c.received.length;c.tile(32,2,0);await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("lock_edit"));
    mark=c.received.length;c.send(response("OK"));await c.waitTile(mark,2,0);
    let saved=freshStore().loadWorld("HEADLESS");
    assert.equal(saved.tileAt(2,0).extra.settings,(buildOnly?0x40:0)|(role==="limited"?0x80:0));
    assert.equal(saved.tileAt(2,0).flags,role==="public"?0x80:0);
    await stopServer();
    // Imported saved ownership exercises the real local avatar as an admin or visitor.
    Object.assign(saved.tileAt(2,0).extra,{ownerUserID:2,accessIDs:["admin","limited"].includes(role)?[1]:[]});
    freshStore().saveWorld(saved);
    c=await connect();await c.waitInventory(0);
    c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
    const mayPlace=role==="admin"||(["public","limited"].includes(role)&&buildOnly===1);
    const mayBreak=role==="admin"||(["public","limited"].includes(role)&&buildOnly===0);
    mark=c.received.length;c.tile(2,3,0);
    if(mayPlace) {await c.waitInventory(mark);await c.waitTile(mark,3,0);}
    else await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("permission to build"));
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(3,0).fg,mayPlace?2:0);
    mark=c.received.length;c.tile(18,4,0);await c.waitTile(mark,4,0);
    if(!mayBreak)await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("permission to break"));
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(4,0).fg,mayBreak?0:2);
    const expected=freshStore().loadWorld("HEADLESS").toJSON(),savedPlayer=freshStore().loadPlayerState();
    await stopServer();c=await connect();await c.waitInventory(0);
    c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),expected);
    assert.deepEqual(freshStore().loadPlayerState(),savedPlayer);
    await stopServer();
  }
  checks.push("Builder's Lock controls save build-only and limited-admin modes, Cancel is silent and unchanged; public visitors and limited admins get the selected action, unrestricted admins keep both, private strangers get neither, and settings/gameplay persist after restart");
}

async function runMannequinChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const hats=[...itemLookup.byID.values()].filter(item=>item.type===20&&item.bodyPart===0&&!(item.flags&0x8000));
  const hat=hats[0].id,otherHat=hats[1].id;
  const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(1420),{world});
  const player=store.loadPlayerState();
  store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1],[hat,1],[otherHat,1]]),controls:{...player.controls,instantBreak:true,feedbackSounds:true},
    clothing:{...Object.fromEntries(Object.keys(player.clothing).map(slot=>[slot,0])),hat}});
  let c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
  const putPacket=(id,button="Yes")=>TextPacket.from(2,`action|dialog_return\ndialog_name|mannequin_put\ntilex|2\ntiley|0\nput|${id}|\nbuttonClicked|${button}`);
  const beginPut=async id=>{const mark=c.received.length;c.tile(id,2,0);await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("mannequin_put"));};
  const sync=async()=>{const mark=c.received.length;c.chat("/events");await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Use /event"));};
  await beginPut(hat);c.send(putPacket(hat,"No"));await sync();
  assert.equal(freshStore().loadPlayerState().inventory.get(hat),1);assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.clothing[0],0);
  await beginPut(hat);let mark=c.received.length;c.send(putPacket(otherHat));
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("selection expired"));
  assert.equal(freshStore().loadPlayerState().inventory.get(hat),1);
  await beginPut(hat);mark=c.received.length;c.send(putPacket(hat));
  assert.equal(inventoryEntries(await c.waitInventory(mark)).has(hat),false);
  await c.waitVariant("OnSetClothing",mark);
  await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/change_clothes.wav");
  assert.equal(freshStore().loadPlayerState().clothing.hat,0);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.clothing[0],hat);
  mark=c.received.length;c.send(putPacket(hat));await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
  await stopServer();c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
  assert.equal(freshStore().loadPlayerState().inventory.has(hat),false);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.clothing[0],hat);
  // Swapping must admit the old item before taking the new one.
  mark=c.received.length;c.chat(`/item ${hat} 200`);await c.waitInventory(mark);
  mark=c.received.length;c.tile(otherHat,2,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("room in your backpack"));
  assert.equal(freshStore().loadPlayerState().inventory.get(otherHat),1);
  mark=c.received.length;c.chat(`/item ${hat} 199`);await c.waitInventory(mark);
  await beginPut(otherHat);mark=c.received.length;c.send(putPacket(otherHat));
  const swapped=inventoryEntries(await c.waitInventory(mark));assert.equal(swapped.get(hat),200);assert.equal(swapped.has(otherHat),false);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.clothing[0],otherHat);
  mark=c.received.length;c.tile(otherHat,2,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("clothing item in your backpack"));
  mark=c.received.length;c.chat(`/item ${otherHat} 200`);await c.waitInventory(mark);
  mark=c.received.length;c.tile(otherHat,2,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("two identical items"));
  assert.equal(freshStore().loadPlayerState().inventory.get(otherHat),200);
  const clear=TextPacket.from(2,"action|dialog_return\ndialog_name|mannequin_edit\ntilex|2\ntiley|0\nmannequin_clear_all|1\nmannequin_label|MODEL\nbuttonClicked|Update");
  mark=c.received.length;c.tile(18,2,0);await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("mannequin_edit"));
  mark=c.received.length;c.send(clear);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("room in your backpack"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.clothing[0],otherHat);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.label,"");
  mark=c.received.length;c.chat(`/item ${otherHat} 199`);await c.waitInventory(mark);
  mark=c.received.length;c.tile(18,2,0);await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("mannequin_edit"));
  mark=c.received.length;c.send(clear);assert.equal(inventoryEntries(await c.waitInventory(mark)).get(otherHat),200);
  await c.waitTile(mark,2,0);assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.clothing[0],0);
  mark=c.received.length;c.tile(18,2,0);
  await c.waitPacket(packet=>packet.readUInt32LE(0)===4&&packet[4]===5&&packet.readInt32LE(48)===2&&packet.readInt32LE(52)===0&&packet.readUInt16LE(60)===0,"empty mannequin removed",mark);
  assert.equal(freshStore().loadPlayerState().inventory.get(otherHat),200);
  await stopServer();
  const privateWorld=freshStore().loadWorld("HEADLESS");
  applyBasicTileAction(privateWorld.tileAt(2,0),itemLookup.byID.get(1420),{world:privateWorld});
  privateWorld.tileAt(2,0).extra.clothing[0]=otherHat;
  applyBasicTileAction(privateWorld.tileAt(20,0),itemLookup.byID.get(242),{world:privateWorld});privateWorld.tileAt(20,0).extra.ownerUserID=2;
  freshStore().saveWorld(privateWorld);
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
  mark=c.received.length;c.tile(hat,2,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("access to change this mannequin"));
  for(const tool of [18,32]) {
    mark=c.received.length;c.tile(tool,2,0);
    const dialog=variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("mannequin_view")))[1];
    assert.ok(!dialog.includes("mannequin_clear_all"));assert.ok(!dialog.includes("add_text_input"));
  }
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),privateWorld.toJSON());
  const finalPlayer=freshStore().loadPlayerState();
  await stopServer();c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),privateWorld.toJSON());
  assert.deepEqual(freshStore().loadPlayerState(),finalPlayer);await stopServer();
  checks.push("mannequin Yes/No and bound item confirmation transfer owned clothing, unequip last copies, return replaced/cleared items, reject full backpacks, exhausted supplies, forged/replayed replies and private-lock edits, preserve dressed mannequins on punch, emit clothing feedback and persist across restart");
}

async function runDisplayBlockChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const hat=[...itemLookup.byID.values()].find(i=>i.type===20&&i.bodyPart===0&&!(i.flags&0x8000)).id;
  const water=[...itemLookup.byID.values()].find(i=>i.name==="Water Bucket").id;
  const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(2946),{world});
  const player=store.loadPlayerState();
  store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1],[hat,1],[water,2],[242,1]]),gems:321,
    controls:{...player.controls,instantBreak:true,feedbackSounds:true},clothing:{...Object.fromEntries(Object.keys(player.clothing).map(slot=>[slot,0])),hat}});
  let c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
  let mark=c.received.length;c.tile(hat,2,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Lock this area"));
  assert.equal(freshStore().loadPlayerState().inventory.get(hat),1);
  c.send(TankPacket.from({type:0,xPos:20*32,yPos:0}));
  mark=c.received.length;c.tile(242,20,0);await c.waitInventory(mark);
  c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
  mark=c.received.length;c.tile(hat,2,0);
  assert.equal(inventoryEntries(await c.waitInventory(mark)).has(hat),false);
  await c.waitVariant("OnSetClothing",mark);await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/blorb.wav");
  const effect=await c.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===19&&p[7]===4,"display deposit effect",mark);
  assert.equal(effect.readInt32LE(48),hat);assert.equal(effect.readFloatLE(28),80);assert.equal(effect.readFloatLE(32),16);
  assert.equal(freshStore().loadPlayerState().clothing.hat,0);assert.equal(freshStore().loadPlayerState().gems,321);
  mark=c.received.length;c.tile(water,2,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Remove the displayed item first"));
  assert.equal(freshStore().loadPlayerState().inventory.get(water),2);assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).flags,0);
  await stopServer();c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.displayedItemID,hat);
  const reply=(button="Pick it up",x=2)=>TextPacket.from(2,`action|dialog_return\ndialog_name|displayblock_edit\ntilex|${x}\ntiley|0\nbuttonClicked|${button}`);
  const open=async()=>{const m=c.received.length;c.tile(32,2,0);await c.waitVariant("OnDialogRequest",m,v=>v[1].includes("displayblock_edit"));};
  const sync=async()=>{const m=c.received.length;c.chat("/events");await c.waitVariant("OnConsoleMessage",m,v=>v[1].includes("Use /event"));};
  await open();c.send(reply("Leave it"));await sync();assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.displayedItemID,hat);
  await open();mark=c.received.length;c.send(reply("Pick it up",3));await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
  await open();mark=c.received.length;c.send(reply());assert.equal(inventoryEntries(await c.waitInventory(mark)).get(hat),1);
  const recovery=await c.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===19&&p[7]===5,"display recovery effect",mark);assert.equal(recovery.readInt32LE(48),hat);
  mark=c.received.length;c.send(reply());await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
  mark=c.received.length;c.tile(hat,2,0);await c.waitInventory(mark);
  mark=c.received.length;c.chat(`/item ${hat} 200`);await c.waitInventory(mark);
  await open();mark=c.received.length;c.send(reply());await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("room in your backpack"));
  mark=c.received.length;c.tile(18,2,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("room in your backpack"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).fg,2946);assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.displayedItemID,hat);
  mark=c.received.length;c.chat(`/item ${hat} 199`);await c.waitInventory(mark);
  mark=c.received.length;c.tile(18,2,0);assert.equal(inventoryEntries(await c.waitInventory(mark)).get(hat),200);
  const broken=await c.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===19&&p[7]===5,"display break recovery",mark);assert.equal(broken.readInt32LE(48),hat);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).fg,0);
  await stopServer();
  const privateWorld=freshStore().loadWorld("HEADLESS");
  applyBasicTileAction(privateWorld.tileAt(2,0),itemLookup.byID.get(2946),{world:privateWorld});
  privateWorld.tileAt(20,0).extra.ownerUserID=2;privateWorld.tileAt(20,0).extra.accessIDs=[1];privateWorld.tileAt(20,0).flags=0x80;
  freshStore().saveWorld(privateWorld);c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
  mark=c.received.length;c.tile(water,2,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Only the block's owner"));
  await stopServer();privateWorld.tileAt(2,0).extra.displayedItemID=hat;freshStore().saveWorld(privateWorld);
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:2*32,yPos:0}));
  mark=c.received.length;c.tile(18,2,0);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Only the block's owner"));
  mark=c.received.length;c.tile(32,2,0);const view=variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("displayblock_view")))[1];assert.ok(!view.includes("Pick it up"));
  mark=c.received.length;c.send(reply());await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),privateWorld.toJSON());
  assert.equal(freshStore().loadPlayerState().inventory.get(hat),200);assert.equal(freshStore().loadPlayerState().inventory.get(water),2);assert.equal(freshStore().loadPlayerState().gems,321);
  await stopServer();
  checks.push("Display Blocks require lock ownership and one owned item, unequip last copies, reject replacement and full backpacks, bind/cancel/replay-protect retrieval, return contents on break, keep public/admin visitors read-only, and preserve inventory, gems and contents across restart with deposit/recovery feedback");
}

async function runTextTileAccessChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const families=[
    {id:12,x:2,name:"door",fields:"door_name|Saved Door\ndoor_target|:AWAY\ndoor_id|HOME\ncheckbox_locked|0",expected:{label:"Saved Door",destination:":AWAY",id:"HOME",flags:8}},
    {id:20,x:3,name:"sign",fields:"sign_text|Saved Sign",expected:{text:"Saved Sign"}},
    {id:1042,x:5,name:"sign",fields:"sign_text|Welcome to the West 雪",expected:{text:"Welcome to the West 雪"}},
    {id:1684,x:4,name:"path_marker",fields:"marker_id|AWAY",expected:{kind:"path-marker",id:"AWAY"}},
  ];
  for(const role of ["owner","admin","public","unlocked","private","area-private","area-admin"]) {
    const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
    for(const f of families)applyBasicTileAction(world.tileAt(f.x,0),itemLookup.byID.get(f.id),{world});
    if(role!=="unlocked") {
      applyBasicTileAction(world.tileAt(30,0),itemLookup.byID.get(242),{world});
      const lock=world.tileAt(30,0);lock.extra.ownerUserID=role==="owner"||role.startsWith("area-")?1:2;
      lock.extra.accessIDs=role==="admin"?[1]:[];lock.flags=role==="public"?0x80:0;
      if(role.startsWith("area-")) {
        applyBasicTileAction(world.tileAt(10,0),itemLookup.byID.get(202),{world});
        world.tileAt(10,0).extra.ownerUserID=2;world.tileAt(10,0).extra.accessIDs=role==="area-admin"?[1]:[];
        for(const f of families)world.tileAt(f.x,0).parent=10;
      }
    }
    store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1],[2,5]]),gems:456});
    let c=await connect();await c.waitInventory(0);
    const beforePlayer=freshStore().loadPlayerState();
    const reply=(f,button="OK",x=f.x)=>TextPacket.from(2,`action|dialog_return\ndialog_name|${f.name}_edit\ntilex|${x}\ntiley|0\n${f.fields}\nbuttonClicked|${button}`);
    const open=async(f,suffix="edit")=>{c.send(TankPacket.from({type:0,state:0,xPos:(f.x-1)*32,yPos:0}));const m=c.received.length;c.tile(32,f.x,0);return variantValues(await c.waitVariant("OnDialogRequest",m,v=>v[1].includes(`${f.name}_${suffix}`)))[1];};
    const sync=async()=>{const m=c.received.length;c.chat("/events");await c.waitVariant("OnConsoleMessage",m,v=>v[1].includes("Use /event"));};
    const denied=role==="private"||role==="area-private";
    for(const f of families) {
      const before=structuredClone(freshStore().loadWorld("HEADLESS").tileAt(f.x,0));
      if(denied) {
        const view=await open(f,"view");assert.ok(!view.includes("add_text_input"));assert.ok(!view.includes("add_checkbox"));
        const mark=c.received.length;c.send(reply(f));await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
        assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(f.x,0),before);continue;
      }
      await open(f);c.send(reply(f,"Cancel|"));await sync();assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(f.x,0),before);
      await open(f);let mark=c.received.length;c.send(reply(f,"OK",f.x+1));await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
      assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(f.x,0),before);
      await open(f);mark=c.received.length;c.send(reply(f));await c.waitTile(mark,f.x,0);
      assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(f.x,0).extra,f.expected);
      mark=c.received.length;c.send(reply(f));await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
    }
    if(role==="admin") {
      const f=families[1];await open(f);let mark=c.received.length;c.chat("/unaccess");await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Removed your access"));
      mark=c.received.length;c.send(reply(f));await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
      await open(f,"view");assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(f.x,0).extra,f.expected);
    }
    assert.deepEqual(freshStore().loadPlayerState(),beforePlayer);
    const savedWorld=structuredClone(freshStore().loadWorld("HEADLESS").toJSON());
    await stopServer();c=await connect();await c.waitInventory(0);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),savedWorld);assert.deepEqual(freshStore().loadPlayerState(),beforePlayer);
    await stopServer();
  }
  checks.push("Sign, Western Banner, Door and Path Marker editors enforce owner/listed/public/unlocked access with area precedence, show private visitors read-only views, ignore Cancel and forged/replayed/revoked replies, and persist complete text/destination edits across restart without changing inventory or gems");
}

async function runDoorAccessChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  for(const role of ["private","owner","admin","public","unlocked","area-private","area-admin"]) {
    const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup}),other=LocalWorld.create("DOOROTHER",40,24,{itemLookup});
    for(const [x,id,destination,flags] of [[2,12,":TO",8],[3,12,":TO",0],[4,12,"",0],[5,12,"EXIT",8],[6,544,"",8],[7,12,"DOOROTHER:LAND",8]]) {
      applyBasicTileAction(world.tileAt(x,0),itemLookup.byID.get(id),{world});Object.assign(world.tileAt(x,0).extra,{destination,flags,id:x===4?"TO":""});
    }
    applyBasicTileAction(other.tileAt(8,0),itemLookup.byID.get(12),{world:other});other.tileAt(8,0).extra.id="LAND";
    if(role!=="unlocked") {
      applyBasicTileAction(world.tileAt(30,0),itemLookup.byID.get(242),{world});
      let lock=world.tileAt(30,0);lock.extra.ownerUserID=role==="owner"||role.startsWith("area-")?1:2;
      lock.extra.accessIDs=role==="admin"?[1]:[];lock.flags=role==="public"?0x80:0;
      if(role.startsWith("area-")) {
        applyBasicTileAction(world.tileAt(10,0),itemLookup.byID.get(202),{world});lock=world.tileAt(10,0);lock.extra.ownerUserID=2;lock.extra.accessIDs=role==="area-admin"?[1]:[];
        for(const x of [2,3,5,6,7])world.tileAt(x,0).parent=10;
      }
    }
    store.saveWorld(other);store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1],[2,5]]),gems:678});
    let c=await connect();await c.waitInventory(0);
    const beforePlayer=freshStore().loadPlayerState(),beforeWorld=structuredClone(freshStore().loadWorld("HEADLESS").toJSON());
    const denied=role==="private"||role==="area-private";
    const position=async()=>{const m=c.received.length;c.send(TankPacket.from({type:0,state:0,xPos:64,yPos:0}));c.chat("/events");await c.waitVariant("OnConsoleMessage",m,v=>v[1].includes("Use /event"));};
    const use=async(x,blocked,expected)=>{
      await position();const mark=c.received.length;c.send(TankPacket.from({type:7,xPunch:x,yPunch:0}));
      await c.waitVariant("OnSetFreezeState",mark,v=>v[1]===0);
      const pos=variantValues(await c.waitVariant("OnSetPos",mark))[1];assert.deepEqual(pos,blocked?[64,0]:expected);
      if(blocked){await c.waitVariant("OnTalkBubble",mark,v=>v[2]==="The door is locked.");await c.waitVariant("OnZoomCamera",mark);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("The door is locked"));assert.equal(c.received.slice(mark).some(p=>variantValues(p)[1]==="audio/door_open.wav"),false);}
      else await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/door_open.wav");
    };
    await use(2,denied,[128,0]);
    await use(3,false,[128,0]);
    await use(6,denied,[world.defaultSpawn().x*32,world.defaultSpawn().y*32]);
    if(denied){await use(5,true);await use(7,true);}
    else {
      await position();const mark=c.received.length;c.send(TankPacket.from({type:7,xPunch:7,yPunch:0}));
      await c.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===4,"door destination map",mark);
      const spawn=variantValues(await c.waitVariant("OnSpawn",mark,v=>v[1].includes("type|local")))[1];assert.match(spawn,/posXY\|256\|0/);
      await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/door_open.wav");
      const rejoin=c.received.length;c.send(TextPacket.from(3,"action|join_request\nname|HEADLESS"));await c.waitVariant("OnSpawn",rejoin,v=>v[1].includes("type|local"));
    }
    if(role==="admin") {
      const mark=c.received.length;c.chat("/unaccess");await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Removed your access"));await use(2,true);
    } else assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),beforeWorld);
    assert.deepEqual(freshStore().loadPlayerState(),beforePlayer);
    const afterWorld=structuredClone(freshStore().loadWorld("HEADLESS").toJSON());
    await stopServer();c=await connect();await c.waitInventory(0);
    await use(2,denied||role==="admin",[128,0]);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),afterWorld);assert.deepEqual(freshStore().loadPlayerState(),beforePlayer);
    await stopServer();
  }
  checks.push("closed source doors and portals enforce owner/listed/public/unlocked access with area precedence before local travel, cross-world loading, EXIT and empty-portal fallback; denial restores position/unfreezes without an opening sound, open doors admit visitors, access revocation is immediate and restart preserves permissions and player state");
}

async function runPasswordDoorChecks() {
  const freshStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup}),password="A123456789B123456789C123";
  for(const id of [762,4190]) {
    const store=freshStore(),world=LocalWorld.create("HEADLESS",40,24,{itemLookup}),other=LocalWorld.create("PASSOTHER",40,24,{itemLookup});
    for(const [x,itemID] of [[2,id],[4,12],[30,242]])applyBasicTileAction(world.tileAt(x,0),itemLookup.byID.get(itemID),{world});
    world.tileAt(4,0).extra.id="LAND";
    applyBasicTileAction(other.tileAt(8,0),itemLookup.byID.get(12),{world:other});other.tileAt(8,0).extra.id="LAND";store.saveWorld(other);
    store.saveWorldAndPlayerState(world,{inventory:new Map([[18,1],[32,1],[2,5]]),gems:789});
    let c=await connect();await c.waitInventory(0);const beforePlayer=freshStore().loadPlayerState();
    const sync=async()=>{const m=c.received.length;c.chat("/events");await c.waitVariant("OnConsoleMessage",m,v=>v[1].includes("Use /event"));};
    const move=async(x=2)=>{c.send(TankPacket.from({type:0,state:0,xPos:x*32,yPos:0}));await sync();};
    const activate=()=>c.send(TankPacket.from({type:7,xPunch:2,yPunch:0}));
    const response=(button="OK",value=password.toLowerCase(),x=2)=>TextPacket.from(2,`action|dialog_return\ndialog_name|password_reply\ntilex|${x}\ntiley|0\npassword|${value}\nbuttonClicked|${button}`);
    const begin=async()=>{await move();const mark=c.received.length;activate();const dialog=variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("password_reply")))[1];
      assert.ok(!dialog.includes(password));assert.ok(!dialog.includes(":LAND"));await c.waitVariant("OnSetFreezeState",mark,v=>v[1]===0);await c.waitVariant("OnZoomCamera",mark);
      assert.deepEqual(variantValues(await c.waitVariant("OnSetPos",mark))[1],[64,0]);return mark;};
    const configure=async(destination=":LAND",open="1")=>{await move();const mark=c.received.length;c.tile(32,2,0);
      const editor=variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("door_edit")))[1];assert.match(editor,/door_id\|Password\|/);
      c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|door_edit\ntilex|2\ntiley|0\ndoor_name|Guarded\ndoor_target|${destination}\ndoor_id|${password.toLowerCase()}\ncheckbox_locked|${open}\nbuttonClicked|OK`));
      await c.waitTile(mark,2,0);assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.id,password);};
    await move();let mark=c.received.length;activate();await c.waitVariant("OnTalkBubble",mark,v=>v[2].includes("No password has been set"));assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==="OnDialogRequest"),false);
    await configure();const savedWorld=structuredClone(freshStore().loadWorld("HEADLESS").toJSON());
    await begin();mark=c.received.length;c.send(response("Cancel|"));await sync();assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==="OnSetPos"),false);
    await begin();mark=c.received.length;c.send(response("OK","incorrect"));await c.waitVariant("OnTalkBubble",mark,v=>v[2]==="Wrong password!");assert.deepEqual(variantValues(await c.waitVariant("OnSetPos",mark))[1],[64,0]);assert.equal(c.received.slice(mark).some(p=>variantValues(p)[1]==="audio/door_open.wav"),false);
    await begin();mark=c.received.length;c.send(response("OK",password,3));await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
    await begin();await move(5);mark=c.received.length;c.send(response());await c.waitVariant("OnTalkBubble",mark,v=>v[2].includes("from this distance"));assert.deepEqual(variantValues(await c.waitVariant("OnSetPos",mark))[1],[160,0]);
    await begin();mark=c.received.length;c.send(response());await c.waitVariant("OnTalkBubble",mark,v=>v[2]==="The door opens!");assert.deepEqual(variantValues(await c.waitVariant("OnSetPos",mark))[1],[128,0]);await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/door_open.wav");
    mark=c.received.length;c.send(response());await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),savedWorld);assert.deepEqual(freshStore().loadPlayerState(),beforePlayer);
    await stopServer();c=await connect();await c.waitInventory(0);await begin();mark=c.received.length;c.send(response());assert.deepEqual(variantValues(await c.waitVariant("OnSetPos",mark))[1],[128,0]);
    await configure("");await begin();mark=c.received.length;c.send(response());await c.waitVariant("OnTalkBubble",mark,v=>v[2].includes("nothing is behind it"));assert.deepEqual(variantValues(await c.waitVariant("OnSetPos",mark))[1],[64,0]);assert.equal(c.received.slice(mark).some(p=>variantValues(p)[1]==="audio/door_open.wav"),false);
    await configure("PASSOTHER:LAND");await begin();mark=c.received.length;c.send(response());const spawn=variantValues(await c.waitVariant("OnSpawn",mark,v=>v[1].includes("type|local")))[1];assert.match(spawn,/posXY\|256\|0/);await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/door_open.wav");
    mark=c.received.length;c.send(TextPacket.from(3,"action|join_request\nname|HEADLESS"));await c.waitVariant("OnSpawn",mark,v=>v[1].includes("type|local"));
    await configure(":LAND","0");await stopServer();
    const privateWorld=freshStore().loadWorld("HEADLESS");privateWorld.tileAt(30,0).extra.ownerUserID=2;privateWorld.tileAt(30,0).extra.accessIDs=[1];freshStore().saveWorld(privateWorld);
    c=await connect();await c.waitInventory(0);await begin();mark=c.received.length;c.chat("/unaccess");await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Removed your access"));
    mark=c.received.length;c.send(response());await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("editor expired"));
    await move();mark=c.received.length;activate();await c.waitVariant("OnTalkBubble",mark,v=>v[2]==="The door is locked.");assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==="OnDialogRequest"),false);
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,0).extra.id,password);assert.deepEqual(freshStore().loadPlayerState(),beforePlayer);
    await stopServer();
  }
  checks.push("Password and Haunted Doors expose password editors, preserve 24-byte passwords, prompt without exposing secrets, reject wrong/distant/forged/replayed/cancelled replies, recheck revoked access, handle unset/empty destinations, travel locally/across worlds only after a case-insensitive match and survive restart without changing inventory or gems");
}

async function runVendingOwnerChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const hat = [...itemLookup.byID.values()].find(i => i.type === 20 && i.bodyPart === 0 && !(i.flags & 0x8000)).id;
  for (const id of [2978, 9268]) {
    const store = freshStore(), world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
    for (const [x, itemID] of [[2, id], [30, 242]]) applyBasicTileAction(world.tileAt(x, 0), itemLookup.byID.get(itemID), { world });
    const player = store.loadPlayerState();
    store.saveWorldAndPlayerState(world, { inventory: new Map([[18, 1], [32, 1], [hat, 2], [2, 20]]), gems: 876,
      controls: { ...player.controls, instantBreak: true, feedbackSounds: true }, clothing: { ...Object.fromEntries(Object.keys(player.clothing).map(slot => [slot, 0])), hat } });
    let c = await connect(); await c.waitInventory(0);
    const sync = async () => { const m = c.received.length; c.chat("/events"); await c.waitVariant("OnConsoleMessage", m, v => v[1].includes("Use /event")); };
    const move = async (x = 2) => { c.send(TankPacket.from({ type: 0, state: 0, xPos: x * 32, yPos: 0 })); await sync(); };
    const open = async () => { const m = c.received.length; c.tile(32, 2, 0); return variantValues(await c.waitVariant("OnDialogRequest", m, v => v[1].includes("vending_")))[1]; };
    const reply = (fields, x = 2) => c.send(TextPacket.from(2, `action|dialog_return\ndialog_name|vending_edit\ntilex|${x}\ntiley|0\n${fields}`));
    const extra = () => freshStore().loadWorld("HEADLESS").tileAt(2, 0).extra;
    const beforeDistantOpen = freshStore().loadWorld("HEADLESS").toJSON(), beforeDistantPlayer = freshStore().loadPlayerState();
    await move(6); let mark = c.received.length; c.tile(32, 2, 0); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("That tile is out of reach"));
    assert.equal(c.received.slice(mark).some(p => variantValues(p)[0] === "OnDialogRequest"), false);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), beforeDistantOpen);
    assert.deepEqual(freshStore().loadPlayerState(), beforeDistantPlayer);
    await move(); assert.match(await open(), /add_item_picker\|stockitem/);
    mark = c.received.length; reply(`stockitem|${hat}`); assert.equal(inventoryEntries(await c.waitInventory(mark)).has(hat), false);
    await c.waitVariant("OnSetClothing", mark); await c.waitVariant("OnDialogRequest", mark, v => v[1].includes("pullstocks"));
    assert.equal(extra().stock, 2); assert.equal(extra().itemID, hat); assert.ok(extra().readyAt > Date.now());
    assert.equal(freshStore().loadPlayerState().clothing.hat, 0);
    mark = c.received.length; reply(`stockitem|${hat}`); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Empty the machine"));
    await open(); reply("buttonClicked|Close|\nsetprice|999\nchk_peritem|1\nchk_perlock|0"); await sync(); assert.equal(extra().price, 0);
    await open(); mark = c.received.length; reply("buttonClicked|Update\nsetprice|2\nchk_peritem|1\nchk_perlock|0", 3); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
    await open(); await move(5); mark = c.received.length; reply("buttonClicked|Update\nsetprice|2\nchk_peritem|1\nchk_perlock|0"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Get closer"));
    await move(); await open(); mark = c.received.length; reply("buttonClicked|Update\nsetprice|2\nchk_peritem|0\nchk_perlock|1");
    const tilePacket = await c.waitTile(mark, 2, 0); assert.equal(tilePacket.readInt32LE(73), -2);
    await c.waitVariant("OnTalkBubble", mark, v => v[2].includes("2 items per World Lock"));
    await c.waitVariant("OnPlayPositioned", mark, v => v[1] === "audio/terraform.wav");
    await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 17 && p.readFloatLE(40) === 44, "vending price particles", mark);
    const deadline = extra().readyAt; assert.equal(extra().price, -2);
    mark = c.received.length; c.tile(18, 2, 0); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Empty the machine and collect"));
    await stopServer(); c = await connect(); await c.waitInventory(0); assert.equal(extra().readyAt, deadline); assert.equal(extra().price, -2);
    await move(); await open(); mark = c.received.length; reply("buttonClicked|pullstocks"); assert.equal(inventoryEntries(await c.waitInventory(mark)).get(hat), 2);
    assert.equal(extra().stock, 0); assert.equal(extra().price, 0); assert.equal(extra().readyAt, undefined);
    mark = c.received.length; reply("buttonClicked|pullstocks"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
    await open(); mark = c.received.length; reply("stockitem|2"); await c.waitInventory(mark); await c.waitVariant("OnDialogRequest", mark, v => v[1].includes("pullstocks"));
    mark = c.received.length; c.chat("/item 2 200"); await c.waitInventory(mark);
    await open(); mark = c.received.length; reply("buttonClicked|pullstocks"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("room in your backpack")); assert.equal(extra().stock, 20);
    await open(); mark = c.received.length; reply("buttonClicked|addstocks"); await c.waitInventory(mark); await c.waitVariant("OnDialogRequest", mark, v => v[1].includes("pullstocks")); assert.equal(extra().stock, 220);
    await open(); mark = c.received.length; reply("buttonClicked|pullstocks"); assert.equal(inventoryEntries(await c.waitInventory(mark)).get(2), 200); assert.equal(extra().stock, 20);
    await stopServer(); const ledgerWorld = freshStore().loadWorld("HEADLESS"); ledgerWorld.tileAt(2, 0).extra = { itemID: 0, price: 0, stock: 0, worldLockCount: 501 }; freshStore().saveWorld(ledgerWorld);
    c = await connect(); await c.waitInventory(0); await move();
    mark = c.received.length; c.tile(18, 2, 0); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("collect its earnings"));
    await open(); mark = c.received.length; reply("buttonClicked|withdraw"); const paid = inventoryEntries(await c.waitInventory(mark)); assert.equal(paid.get(1796), 5); assert.equal(paid.get(242), 1); assert.equal(extra().worldLockCount, 0);
    mark = c.received.length; reply("buttonClicked|withdraw"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
    await stopServer(); const foreign = freshStore().loadWorld("HEADLESS"); foreign.tileAt(30, 0).extra.ownerUserID = 2; foreign.tileAt(30, 0).extra.accessIDs = [1]; foreign.tileAt(30, 0).flags = 0x80; freshStore().saveWorld(foreign);
    c = await connect(); await c.waitInventory(0); await move(); const view = await open(); assert.match(view, /vending_view/); assert.doesNotMatch(view, /stockitem|setprice|pullstocks|withdraw/);
    mark = c.received.length; reply("stockitem|2"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
    mark = c.received.length; c.tile(18, 2, 0); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Only the machine's owner"));
    await stopServer(); foreign.tileAt(30, 0).extra.ownerUserID = 1; freshStore().saveWorld(foreign);
    c = await connect(); await c.waitInventory(0); await move(); mark = c.received.length; c.tile(18, 2, 0); assert.equal(inventoryEntries(await c.waitInventory(mark)).get(id), 1);
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 0).fg, 0); assert.equal(freshStore().loadPlayerState().gems, 876);
    await stopServer();
  }
  checks.push("Vending and DigiVend stock owned stacks, unequip last copies, persist signed prices and warm-up deadlines, reject cancellation/forged/replayed/distant owner edits, retrieve partial stock, pay conserved DL/WL earnings, protect filled machines and reject public/admin stock edits or breaking");
}

async function runVendingPurchaseChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  for (const id of [2978, 9268]) {
    const store = freshStore(), world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
    for (const [x, itemID] of [[2, id], [30, 242]]) applyBasicTileAction(world.tileAt(x, 0), itemLookup.byID.get(itemID), { world });
    world.tileAt(30, 0).extra.ownerUserID = 2;
    const deadline = Date.now() + 10000;
    Object.assign(world.tileAt(2, 0).extra, { itemID: 2, stock: 40, price: -10, worldLockCount: 0, readyAt: deadline });
    const initialPlayer = store.loadPlayerState();
    store.saveWorldAndPlayerState(world, { inventory: new Map([[18, 1], [32, 1], [7188, 1]]), gems: 765,
      controls: { ...initialPlayer.controls, feedbackSounds: true }, clothing: Object.fromEntries(Object.keys(initialPlayer.clothing).map(slot => [slot, 0])) });
    let c = await connect(); await c.waitInventory(0);
    const sync = async () => { const m = c.received.length; c.chat("/events"); await c.waitVariant("OnConsoleMessage", m, v => v[1].includes("Use /event")); };
    const move = async (x = 2) => { c.send(TankPacket.from({ type: 0, state: 0, xPos: x * 32, yPos: 0 })); await sync(); };
    const send = (name, fields, x = 2) => c.send(TextPacket.from(2, `action|dialog_return\ndialog_name|${name}\ntilex|${x}\ntiley|0\n${fields}`));
    const open = async (name = "vending_buy") => { const m = c.received.length; c.tile(32, 2, 0); return variantValues(await c.waitVariant("OnDialogRequest", m, v => v[1].includes(`end_dialog|${name}|`)))[1]; };
    const select = async (count = 29) => { const m = c.received.length; send("vending_buy", `buttonClicked|Buy\nbuycount|${count}`); return variantValues(await c.waitVariant("OnDialogRequest", m, v => v[1].includes("vending_purchase")))[1]; };
    const confirm = (fields = "", x = 2) => send("vending_purchase", `buttonClicked|OK\nbuycount|20\nexpectitem|2\nexpectprice|-10${fields}`, x);
    const extra = () => freshStore().loadWorld("HEADLESS").tileAt(2, 0).extra;
    await move(); assert.match(await open("vending_view"), /warming up/);
    let mark = c.received.length; send("vending_buy", "buttonClicked|Buy\nbuycount|20"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
    await delay(Math.max(0, deadline - Date.now() + 30));
    assert.match(await open(), /buycount\|How many would you like to buy\?\|0\|3/);
    const before = freshStore().loadPlayerState(); const quote = await select(); assert.match(quote, /Give: 2 World Locks/); assert.match(quote, /Get: 20 Dirt/);
    assert.deepEqual(freshStore().loadPlayerState(), before); assert.equal(extra().stock, 40);
    send("vending_purchase", "buttonClicked|Cancel|"); await sync(); assert.deepEqual(freshStore().loadPlayerState(), before);
    mark = c.received.length; confirm(); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
    await open(); await select(); mark = c.received.length; send("vending_purchase", "buttonClicked|OK\nbuycount|200\nexpectitem|2\nexpectprice|-10"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("confirmation expired"));
    await open(); await select(); mark = c.received.length; confirm("", 3); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
    await open(); await select(); await move(4); mark = c.received.length; confirm(); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Get closer"));
    await move(); await open(); mark = c.received.length; send("vending_buy", "buttonClicked|Buy\nbuycount|9"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("at least one World Lock"));
    await open(); await select(); mark = c.received.length; confirm();
    const bought = inventoryEntries(await c.waitInventory(mark)); assert.equal(bought.get(2), 20); assert.equal(bought.get(1796), 99); assert.equal(bought.get(242), 98); assert.equal(bought.has(7188), false);
    await c.waitVariant("OnPlayPositioned", mark, v => v[1] === "audio/cash_register.wav");
    const effect = await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 19 && p[7] === 5, "vending purchase item effect", mark);
    assert.equal(effect.readInt32LE(48), 2); assert.equal(effect.readFloatLE(28), 80); assert.equal(effect.readFloatLE(32), 16);
    assert.equal(extra().stock, 20); assert.equal(extra().worldLockCount, 2); assert.equal(freshStore().loadPlayerState().gems, 765);
    mark = c.received.length; confirm(); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
    await stopServer(); c = await connect(); await c.waitInventory(0); await move(); assert.equal(extra().stock, 20); assert.equal(extra().worldLockCount, 2);
    await open(); await select(20); mark = c.received.length; confirm(); assert.equal(inventoryEntries(await c.waitInventory(mark)).get(2), 40);
    assert.deepEqual(extra(), { itemID: 0, price: 0, stock: 0, worldLockCount: 4 }); assert.match(await open("vending_view"), /out of order/);
    await stopServer(); const owned = freshStore().loadWorld("HEADLESS"); owned.tileAt(30, 0).extra.ownerUserID = 1; freshStore().saveWorld(owned);
    c = await connect(); await c.waitInventory(0); await move(); await open("vending_edit"); mark = c.received.length; send("vending_edit", "buttonClicked|withdraw");
    const paid = inventoryEntries(await c.waitInventory(mark)); assert.equal((paid.get(242) ?? 0) + 100 * (paid.get(1796) ?? 0) + 10000 * (paid.get(7188) ?? 0), 10000);
    assert.equal(paid.get(2), 40); assert.equal(extra().worldLockCount, 0); assert.equal(freshStore().loadPlayerState().gems, 765);
    await stopServer();
    const blocked = freshStore().loadWorld("HEADLESS"); blocked.tileAt(30, 0).extra.ownerUserID = 2;
    Object.assign(blocked.tileAt(2, 0).extra, { itemID: 2, stock: 20, price: 20000, worldLockCount: 990000 }); freshStore().saveWorld(blocked);
    c = await connect(); await c.waitInventory(0); await move(); await open(); mark = c.received.length; send("vending_buy", "buttonClicked|Buy\nbuycount|1");
    await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("cannot hold the World Locks")); assert.equal(extra().worldLockCount, 990000); await stopServer();
  }
  checks.push("Vending/DigiVend enforce real warm-up, zero-default quantities, complete-bundle confirmation, cancellation and forged/distant/replayed reply rejection; BGL payment and exact change, recovery effects/cash-register sound packets, sold-out reset, earnings limits and owner collection conserve stock/currency across restart without changing gems");
}

async function runVendingUpgradeChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup }), store = freshStore();
  for (const [x, itemID] of [[2, 2978], [30, 242]]) applyBasicTileAction(world.tileAt(x, 0), itemLookup.byID.get(itemID), { world });
  Object.assign(world.tileAt(2, 0).extra, { itemID: 2, stock: 5199, price: -100, worldLockCount: 20050, readyAt: Date.now() + 60000 });
  const originalExtra = structuredClone(world.tileAt(2, 0).extra), initial = store.loadPlayerState();
  store.saveWorldAndPlayerState(world, { inventory: new Map([[18, 1], [32, 1], [242, 10], [2, 5]]), gems: 3999,
    controls: initial.controls, clothing: Object.fromEntries(Object.keys(initial.clothing).map(slot => [slot, 0])) });
  let c = await connect(); await c.waitInventory(0);
  const sync = async () => { const m = c.received.length; c.chat("/events"); await c.waitVariant("OnConsoleMessage", m, v => v[1].includes("Use /event")); };
  const move = async (x = 2) => { c.send(TankPacket.from({ type: 0, state: 0, xPos: x * 32, yPos: 0 })); await sync(); };
  const open = async () => { const m = c.received.length; c.tile(32, 2, 0); return variantValues(await c.waitVariant("OnDialogRequest", m, v => v[1].includes("vending_edit")))[1]; };
  const send = (name, button, x = 2) => c.send(TextPacket.from(2, `action|dialog_return\ndialog_name|${name}\ntilex|${x}\ntiley|0\nbuttonClicked|${button}\ngems|999999\ncost|1`));
  const request = async () => { await open(); const m = c.received.length; send("vending_edit", "upgradedigital"); const dialog = variantValues(await c.waitVariant("OnDialogRequest", m, v => v[1].includes("vending_upgrade")))[1]; assert.match(dialog, /4000 gems/); };
  await move(); assert.match(await open(), /upgradedigital/); let mark = c.received.length; send("vending_edit", "upgradedigital");
  await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("need 4000 gems")); assert.equal(freshStore().loadPlayerState().gems, 3999);
  await stopServer(); const funded = freshStore().loadPlayerState(); freshStore().saveWorldAndPlayerState(freshStore().loadWorld("HEADLESS"), { ...funded, gems: 4000 });
  c = await connect(); await c.waitInventory(0); await move(); const before = freshStore().loadPlayerState();
  await request(); assert.equal(freshStore().loadPlayerState().gems, 4000); assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 0).fg, 2978);
  send("vending_upgrade", "Cancel|"); await sync(); assert.equal(freshStore().loadPlayerState().gems, 4000);
  mark = c.received.length; send("vending_upgrade", "Upgrade"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
  await request(); mark = c.received.length; send("vending_upgrade", "Upgrade", 3); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
  await request(); await move(4); mark = c.received.length; send("vending_upgrade", "Upgrade"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Get closer"));
  await move(); await request(); mark = c.received.length; send("vending_upgrade", "Upgrade");
  assert.equal(variantValues(await c.waitVariant("OnSetBux", mark))[1], 0);
  const update = await c.waitTile(mark, 2, 0); assert.equal(update.readUInt16LE(60), 9268);
  await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 17 && p.readFloatLE(40) === 44, "DigiVend upgrade particles", mark);
  assert.equal(c.received.slice(mark).some(p => p.readUInt32LE(0) === 4 && p[4] === 9), false, "a gem-only upgrade does not resend inventory");
  assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(2, 0).extra, originalExtra);
  assert.deepEqual(freshStore().loadPlayerState(), { ...before, gems: 0 });
  mark = c.received.length; send("vending_upgrade", "Upgrade"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
  assert.doesNotMatch(await open(), /upgradedigital/);
  await stopServer(); c = await connect(); await c.waitInventory(0); await move(); assert.doesNotMatch(await open(), /upgradedigital/);
  assert.deepEqual(freshStore().loadPlayerState(), { ...before, gems: 0 }); assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(2, 0).extra, originalExtra);
  await stopServer();
  checks.push("DigiVend upgrades require 4000 owned gems and a separate owner confirmation, reject insufficient gems/cancelled/forged/distant/replayed replies, charge once, preserve stock/price/earnings/deadline/inventory, emit gem/tile/particle updates and survive restart");
}

async function runDisplayShelfChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const hat = [...itemLookup.byID.values()].find(i => i.type === 20 && i.bodyPart === 0 && !(i.flags & 0x8000)).id;
  for (const shelfID of [3794, 10190, 10552, 14962]) {
    const store = freshStore(), world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup }), player = store.loadPlayerState();
    applyBasicTileAction(world.tileAt(2, 0), itemLookup.byID.get(shelfID), { world });
    store.saveWorldAndPlayerState(world, { inventory: new Map([[18, 1], [32, 1], [2, 3], [hat, 1], [242, 1]]), gems: 321,
      controls: { ...player.controls, instantBreak: true }, clothing: { ...Object.fromEntries(Object.keys(player.clothing).map(slot => [slot, 0])), hat } });
    let c = await connect(); await c.waitInventory(0);
    const slots = () => freshStore().loadWorld("HEADLESS").tileAt(2, 0).extra.itemIDs;
    const sync = async () => { const m = c.received.length; c.chat("/events"); await c.waitVariant("OnConsoleMessage", m, v => v[1].includes("Use /event")); };
    const open = async () => { c.send(TankPacket.from({ type: 0, xPos: 2 * 32, yPos: 0 })); const m = c.received.length; c.tile(32, 2, 0); return variantValues(await c.waitVariant("OnDialogRequest", m, v => v[1].includes("display_shelf_edit")))[1]; };
    const send = (action, x = 2) => c.send(TextPacket.from(2, `action|dialog_return\ndialog_name|display_shelf_edit\ntilex|${x}\ntiley|0\n${action}`));
    const transfer = async action => { await open(); const m = c.received.length; send(action); await c.waitInventory(m); const packet = await c.waitTile(m, 2, 0); assert.equal(packet[68], 43); assert.deepEqual([0, 1, 2, 3].map(i => packet.readUInt32LE(69 + 4 * i)), slots()); return m; };
    const dialog = await open(); assert.deepEqual([...dialog.matchAll(/add_item_picker\|replace(\d)/g)].map(m => +m[1]), [2, 1, 3, 4]); assert.doesNotMatch(dialog, /add_text_input|Take All/);
    send(`replace2|${hat}\nbuttonClicked|Cancel|`); await sync(); assert.equal(freshStore().loadPlayerState().inventory.get(hat), 1);
    let mark = c.received.length; send(`replace2|${hat}`); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
    await open(); mark = c.received.length; send(`replace2|${hat}`, 3); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
    mark = c.received.length; c.chat("/fill 14 2 0 2 0"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Filled 1 changed tiles"));
    mark = await transfer(`replace2|${hat}`); await c.waitVariant("OnSetClothing", mark);
    mark = c.received.length; c.chat("/undo"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("would change stored items"));
    assert.equal(freshStore().loadPlayerState().inventory.has(hat), false); assert.equal(freshStore().loadPlayerState().clothing.hat, 0);
    assert.deepEqual(slots(), [0, hat, 0, 0]); assert.match(await open(), /Take All Items/);
    mark = c.received.length; send(`replace1|${hat}`); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("need that item"));
    await transfer("replace1|2"); await transfer("replace3|242"); await transfer("replace4|2"); assert.deepEqual(slots(), [2, hat, 242, 2]);
    assert.equal(freshStore().loadPlayerState().inventory.get(2), 1); assert.equal(freshStore().loadPlayerState().inventory.has(242), false);
    mark = c.received.length; c.tile(18, 2, 0); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Empty the Display Shelf")); assert.deepEqual(slots(), [2, hat, 242, 2]);
    await stopServer(); c = await connect(); await c.waitInventory(0); assert.deepEqual(slots(), [2, hat, 242, 2]);
    mark = c.received.length; c.chat(`/item ${hat} 200`); await c.waitInventory(mark);
    mark = await transfer("buttonClicked|remove"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Some displayed items"));
    assert.deepEqual(slots(), [0, hat, 242, 2]); assert.equal(freshStore().loadPlayerState().inventory.get(2), 2);
    await open(); mark = c.received.length; send("buttonClicked|remove"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("no room in your backpack")); assert.deepEqual(slots(), [0, hat, 242, 2]);
    mark = c.received.length; c.chat(`/item ${hat} 199`); await c.waitInventory(mark);
    const otherBackground = [...itemLookup.byID.values()].find(i => i.type === 18 && i.id !== 14).id;
    mark = c.received.length; c.chat(`/fill ${otherBackground} 2 0 2 0`); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Filled 1 changed tiles"));
    await transfer("buttonClicked|remove"); assert.deepEqual(slots(), [0, 0, 0, 0]);
    mark = c.received.length; c.chat("/undo"); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("would change stored items"));
    assert.deepEqual(slots(), [0, 0, 0, 0]);
    assert.equal(freshStore().loadPlayerState().inventory.get(hat), 200); assert.equal(freshStore().loadPlayerState().inventory.get(242), 1); assert.equal(freshStore().loadPlayerState().inventory.get(2), 3);
    await transfer("replace2|2"); await transfer(`replace2|${hat}`); assert.equal(freshStore().loadPlayerState().inventory.get(2), 3); assert.equal(freshStore().loadPlayerState().inventory.get(hat), 199);
    await transfer("buttonClicked|remove"); assert.equal(freshStore().loadPlayerState().gems, 321);
    mark = c.received.length; c.tile(18, 2, 0); await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 5 && p.readInt32LE(48) === 2 && p.readInt32LE(52) === 0 && p.readUInt16LE(60) === 0, "empty shelf removed", mark);
    const saved = freshStore().loadPlayerState(); await stopServer(); c = await connect(); await c.waitInventory(0);
    assert.deepEqual(freshStore().loadPlayerState(), saved); assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 0).fg, 0); await stopServer();
  }
  for (const role of ["private", "public", "admin"]) {
    const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
    applyBasicTileAction(world.tileAt(2, 0), itemLookup.byID.get(3794), { world });
    applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
    const lock = world.tileAt(30, 0); lock.extra.ownerUserID = 2; lock.extra.accessIDs = role === "admin" ? [1] : []; lock.flags = role === "public" ? 0x80 : 0;
    freshStore().saveWorldAndPlayerState(world, { inventory: new Map([[18, 1], [32, 1], [2, 1]]), gems: 321 });
    const c = await connect(); await c.waitInventory(0);
    c.send(TankPacket.from({ type: 0, xPos: 2 * 32, yPos: 0 }));
    let mark = c.received.length; c.tile(32, 2, 0);
    const dialog = variantValues(await c.waitVariant("OnDialogRequest", mark, v => v[1].includes("display_shelf_")))[1];
    if (role === "private") { assert.match(dialog, /display_shelf_view/); assert.doesNotMatch(dialog, /add_item_picker|Take All/); }
    else assert.match(dialog, /display_shelf_edit/);
    mark = c.received.length; c.send(TextPacket.from(2, "action|dialog_return\ndialog_name|display_shelf_edit\ntilex|2\ntiley|0\nreplace1|2"));
    if (role === "private") { await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired")); assert.equal(freshStore().loadPlayerState().inventory.get(2), 1); }
    else { await c.waitInventory(mark); assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 0).extra.itemIDs[0], 2); assert.equal(freshStore().loadPlayerState().inventory.has(2), false); }
    await stopServer();
  }
  checks.push("All four Display Shelves use owned backpack pickers in reference order, debit/return/swap exactly one item, unequip last copies, preserve currencies and gems, stop Take All at the first full stack, reject forged/replayed/cancelled/unowned requests, enforce private/public/listed access, reject undo after deposits/withdrawals, protect filled shelves and persist transfers across restart with exact four-slot wire updates");
}

async function runPhoneBoothChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup }), store = freshStore(), initial = store.loadPlayerState();
  applyBasicTileAction(world.tileAt(2, 2), itemLookup.byID.get(2208), { world });
  applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
  world.tileAt(2, 2).extra.clothing = [66, 0, 0, 0, 0, 0, 156, 0, 0];
  store.saveWorldAndPlayerState(world, { inventory: new Map([[18, 1], [32, 1], [36, 1], [44, 1]]), gems: 432,
    controls: { ...initial.controls, instantBreak: true, feedbackSounds: true }, clothing: { ...Object.fromEntries(Object.keys(initial.clothing).map(slot => [slot, 0])), shirt: 36, hair: 44 } });
  let c = await connect(); await c.waitInventory(0);
  const sync = async () => { const m = c.received.length; c.chat("/events"); await c.waitVariant("OnConsoleMessage", m, v => v[1].includes("Use /event")); };
  const move = async (x = 2) => { c.send(TankPacket.from({ type: 0, state: 0, xPos: x * 32, yPos: 64 })); await sync(); };
  const open = async (swap = true) => { const m = c.received.length; c.tile(swap ? 18 : 32, 2, 2); return variantValues(await c.waitVariant("OnDialogRequest", m, v => v[1].includes(swap ? "phone_booth_swap" : "phone_booth_edit")))[1]; };
  const send = (swap = true, button = swap ? "phone_booth_confirm_swap" : "phone_booth_clear", x = 2) => c.send(TextPacket.from(2, `action|dialog_return\ndialog_name|phone_booth_${swap ? "swap" : "edit"}\ntilex|${x}\ntiley|2\nbuttonClicked|${button}`));
  const stored = () => freshStore().loadWorld("HEADLESS").tileAt(2, 2).extra.clothing;
  const transfer = async (swap = true) => { await open(swap); const m = c.received.length; send(swap); await c.waitInventory(m); const packet = await c.waitTile(m, 2, 2); assert.equal(packet[68], 19); assert.deepEqual(Array.from({ length: 9 }, (_, i) => packet.readUInt16LE(69 + i * 2)), stored()); return m; };
  await move(); await open(); send(true, "No"); await sync(); assert.equal(freshStore().loadPlayerState().inventory.get(36), 1);
  let mark = c.received.length; send(); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
  await open(); mark = c.received.length; send(true, "phone_booth_confirm_swap", 3); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
  await open(); await move(3); mark = c.received.length; send(); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Stand inside")); await move();
  mark = await transfer(); await c.waitVariant("OnSetClothing", mark); await c.waitVariant("OnPlayPositioned", mark, v => v[1] === "audio/change_clothes.wav");
  await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 17 && p.readFloatLE(40) === 1 && p.readFloatLE(28) === 80 && p.readFloatLE(32) === 80 && p.readFloatLE(44) === 1, "booth smoke", mark);
  assert.deepEqual(stored(), [0, 36, 0, 0, 0, 0, 0, 44, 0]);
  let player = freshStore().loadPlayerState(); assert.equal(player.inventory.get(66), 1); assert.equal(player.inventory.get(156), 1); assert.equal(player.inventory.has(36), false); assert.equal(player.clothing.hat, 66); assert.equal(player.clothing.back, 156);
  await stopServer(); c = await connect(); await c.waitInventory(0); await move(); assert.deepEqual(freshStore().loadPlayerState(), player);
  await open(false); send(false, "Close"); await sync(); assert.equal(stored()[1], 36);
  mark = await transfer(false); assert.equal(freshStore().loadPlayerState().clothing.hat, 66); assert.equal(freshStore().loadPlayerState().inventory.get(36), 1); assert.deepEqual(stored(), Array(9).fill(0));
  assert.equal(c.received.slice(mark).some(p => variantValues(p)[0] === "OnPlayPositioned" && variantValues(p)[1] === "audio/change_clothes.wav"), false);
  await transfer(); assert.equal(freshStore().loadPlayerState().inventory.has(66), false); assert.equal(freshStore().loadPlayerState().clothing.hat, 0);
  mark = c.received.length; c.chat("/item 156 200"); await c.waitInventory(mark);
  const before = freshStore().loadPlayerState(); await open(false); mark = c.received.length; send(false); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("inventory space")); assert.deepEqual(freshStore().loadPlayerState(), before); assert.equal(stored()[0], 66);
  await move(3); mark = c.received.length; c.tile(18, 2, 2); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("inventory space")); assert.equal(stored()[6], 156); assert.equal(freshStore().loadPlayerState().inventory.has(66), false);
  mark = c.received.length; c.chat("/item 156 199"); await c.waitInventory(mark);
  mark = c.received.length; c.tile(18, 2, 2); await c.waitInventory(mark); await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 5 && p.readInt32LE(48) === 2 && p.readInt32LE(52) === 2 && p.readUInt16LE(60) === 0, "filled booth removed after complete return", mark);
  player = freshStore().loadPlayerState(); assert.equal(player.inventory.get(66), 1); assert.equal(player.inventory.get(156), 200); assert.equal(player.clothing.hat, 0); assert.equal(player.gems, 432);
  await stopServer(); c = await connect(); await c.waitInventory(0); assert.deepEqual(freshStore().loadPlayerState(), player); assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 0); await stopServer();
  for (const role of ["public", "admin", "unlocked"]) {
    const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup }); applyBasicTileAction(world.tileAt(2, 2), itemLookup.byID.get(2208), { world }); world.tileAt(2, 2).extra.clothing[0] = 66;
    if (role !== "unlocked") { applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world }); const lock = world.tileAt(30, 0); lock.extra.ownerUserID = 2; lock.extra.accessIDs = role === "admin" ? [1] : []; lock.flags = role === "public" ? 0x80 : 0; }
    freshStore().saveWorldAndPlayerState(world, { inventory: new Map([[18, 1], [32, 1]]), gems: 432 });
    c = await connect(); await c.waitInventory(0); await move(); mark = c.received.length; c.tile(32, 2, 2);
    const dialog = variantValues(await c.waitVariant("OnDialogRequest", mark, v => v[1].includes("phone_booth_view")))[1]; assert.doesNotMatch(dialog, /phone_booth_clear/);
    mark = c.received.length; send(false); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("editor expired"));
    mark = c.received.length; c.tile(18, 2, 2); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Only the world owner"));
    assert.equal(stored()[0], 66); assert.equal(freshStore().loadPlayerState().inventory.has(66), false); await stopServer();
  }
  checks.push("Phone Booths require world ownership, confirm real nine-slot inventory/outfit swaps, emit clothing/smoke/sound packets, reject cancel/replay/forged/distant replies, retrieve without equipping, preserve all contents on capacity failure and return filled-booth contents on break with restart persistence");
}

async function runProviderDropChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const store = freshStore(), player = store.loadPlayerState();
  const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
  for (const x of [2, 3]) Object.assign(world.tileAt(x, 2), {
    fg: 3888, extra: { kind: "provider", placedAtMs: 1_000 },
  });
  world.lastDroppedObjectUID = 1;
  world.droppedObjects = [{ uid: 1, itemID: 3890, count: 198, x: 100, y: 68, flags: 0 }];
  store.saveWorldAndPlayerState(world, { inventory: new Map([[18, 1], [32, 1], [3914, 1], [3890, 200]]),
    clothing: { ...player.clothing, hand: 3914 }, controls: { ...player.controls, feedbackSounds: true } });
  let c = await connect(); await c.waitInventory(0);
  const isObject = p => p.readUInt32LE(0) === 4 && p[4] === 14;
  let mark = c.received.length; c.tile(18, 2, 2);
  const spawn = await c.waitPacket(p => isObject(p) && p.readInt32LE(8) === -1 && p.readInt32LE(24) === 3890, "provider Wool spawn", mark);
  await c.waitTile(mark, 2, 2);
  assert.equal(spawn.readFloatLE(20), 2);
  const reward = freshStore().loadWorld("HEADLESS").droppedObjects.find(o => o.uid !== 1);
  assert.equal(spawn.readFloatLE(28), reward.x); assert.equal(spawn.readFloatLE(32), reward.y);
  assert.equal(freshStore().loadPlayerState().inventory.get(3890), 200);
  assert.equal(c.received.slice(mark).some(p => variantValues(p)[0] === "OnPlayPositioned"), false);
  assert.equal(c.received.slice(mark).some(p => p.readUInt32LE(0) === 4 && p[4] === 9), false);
  mark = c.received.length; c.tile(18, 3, 2);
  await c.waitPacket(p => isObject(p) && p.readInt32LE(8) === -3 && p.readInt32LE(12) === 1 && p.readInt32LE(24) === 3890 && p.readFloatLE(20) === 200, "provider Wool merge", mark);
  await c.waitTile(mark, 3, 2);
  const saved = freshStore().loadWorld("HEADLESS").toJSON();
  await stopServer(); c = await connect(); await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), saved);
  mark = c.received.length; c.tile(18, 2, 2); await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("charge time"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), saved);
  mark = c.received.length; c.chat("/item 3890 198"); await c.waitInventory(mark);
  c.send(TankPacket.from({ type: 0, state: 0, xPos: reward.x, yPos: reward.y }));
  mark = c.received.length;
  c.send(TankPacket.from({ type: 11, state: 0, info: reward.uid, xPos: reward.x, yPos: reward.y,
    xPunch: droppedObjectPickupToken(reward.x, reward.y) }));
  assert.equal(inventoryEntries(await c.waitInventory(mark)).get(3890), 200);
  await c.waitPacket(p => isObject(p) && p.readInt32LE(8) === 1 && p.readInt32LE(24) === reward.uid, "native provider reward collector", mark);
  assert.equal(c.received.slice(mark).some(p => variantValues(p)[0] === "OnPlayPositioned"), false);
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some(o => o.uid === reward.uid), false);
  await stopServer();
  checks.push("provider native spawn and merge packets, full-stack harvest, equipped Sheep Shears, persisted loot/cooldown across restart and collection-only feedback");
}

async function runProviderPunchChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  let c;
  const setup = async ({ providerID = 866, mature = true, hand = 0, instantBreak = false, stock = 0, role = "owner" } = {}) => {
    await stopServer();
    const store = freshStore(), player = store.loadPlayerState();
    const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
    applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
    const lock = world.tileAt(30, 0);
    lock.extra.ownerUserID = role === "owner" ? 1 : 2;
    lock.extra.accessIDs = role === "listed" ? [1] : [];
    lock.flags = role === "public" ? 0x80 : 0;
    Object.assign(world.tileAt(2, 2), { fg: providerID, bg: 14, parent: 0, flags: 0,
      extra: { kind: "provider", placedAtMs: mature ? 1_000 : Date.now() } });
    const inventory = new Map([[18, 1], [32, 1]]); if (hand) inventory.set(hand, 1); if (stock) inventory.set(providerID, stock);
    store.saveWorldAndPlayerState(world, { inventory, gems: 321,
      clothing: { ...Object.fromEntries(Object.keys(player.clothing).map(key => [key, 0])), hand },
      controls: { ...player.controls, instantBreak, feedbackSounds: true } });
    c = await connect(); await c.waitInventory(0);
    c.send(TankPacket.from({ type: 0, xPos: 2 * 32, yPos: 1 * 32 }));
  };
  const punch = async () => {
    const mark = c.received.length; c.tile(18, 2, 2);
    // Await this punch's response before sending the chat barrier. Tank and
    // text requests can otherwise race, especially late in the full suite.
    await c.waitPacket(p => {
      const v = variantValues(p);
      return v[0] === "OnConsoleMessage" && /provider|no room/i.test(v[1]) ||
        p.readUInt32LE(0) === 4 && p[4] === 5 && p.readInt32LE(48) === 2 &&
        p.readInt32LE(52) === 2 && p.readUInt16LE(60) === 0;
    }, "provider punch response", mark);
    const barrier = c.received.length; c.chat("/events");
    await c.waitVariant("OnConsoleMessage", barrier, v => v[1].includes("Use /event"));
    return mark;
  };
  for (const role of ["owner", "listed", "public", "private"]) {
    await setup({ role });
    const before = freshStore().loadWorld("HEADLESS").toJSON();
    for (let i = 0; i < 6; i++) {
      const mark = await punch();
      const current = freshStore().loadWorld("HEADLESS");
      if (role === "private") {
        assert.deepEqual(current.toJSON(), before);
        assert.equal(c.received.slice(mark).some(p => p.readUInt32LE(0) === 4 && p[4] === 14), false);
      } else {
        assert.equal(current.tileAt(2, 2).fg, i === 5 ? 0 : 866);
        assert.equal(current.droppedObjects.filter(o => o.itemID === 868).reduce((n, o) => n + o.count, 0), 1, `${role} hit ${i + 1}: ${logs.slice(-3500)}`);
        if (i > 0 && i < 5) assert.equal(c.received.slice(mark).some(p => p.readUInt32LE(0) === 4 && p[4] === 5), false, "charging punches retain predicted cracks");
      }
    }
  }
  await setup({ providerID: 928, mature: false, hand: 98 });
  for (let i = 0; i < 5; i++) { await punch(); assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, i === 4 ? 0 : 928); }
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some(o => [914, 916, 918, 920, 924].includes(o.itemID)), false);
  await setup({ providerID: 1008, stock: 200 });
  for (let i = 0; i < 8; i++) await punch();
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 1008);
  assert.equal(freshStore().loadPlayerState().inventory.get(1008), 200);
  let mark = c.received.length; c.chat("/item 1008 199"); await c.waitInventory(mark);
  for (let i = 0; i < 7; i++) { await punch(); assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, i === 6 ? 0 : 1008); }
  assert.equal(freshStore().loadPlayerState().inventory.get(1008), 200);
  assert.equal(freshStore().loadPlayerState().gems, 321);
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.length, 0);
  await stopServer(); c = await connect(); await c.waitInventory(0);
  assert.equal(freshStore().loadPlayerState().inventory.get(1008), 200);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 0);
  await setup({ providerID: 1008, mature: false, instantBreak: true }); await punch();
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 0);
  assert.equal(freshStore().loadPlayerState().inventory.get(1008), 1);
  await setup({ hand: 3066, instantBreak: true, mature: false });
  const beforeHose = freshStore().loadWorld("HEADLESS").toJSON();
  for (let i = 0; i < 8; i++) await punch();
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), beforeHose);
  await stopServer();
  checks.push("provider harvest/break access for owners, listed players, public and private worlds; normal six-hit Cow, five-hit Pickaxe Science Station, unsupported mature ATM eight-hit recovery with full-stack rollback/restart, instant break and Fire Hose no-damage");
}

async function runGrowthUndoChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const store = freshStore(), player = store.loadPlayerState();
  const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
  Object.assign(world.tileAt(2, 2), { fg: 866, extra: { kind: "provider", placedAtMs: 1000 } });
  for (const [x, id, placedAtMs] of [[3, 3, 1000], [4, 543, Date.now()], [5, 3, 1000]]) {
    Object.assign(world.tileAt(x, 2), { fg: id, flags: 0,
      extra: { kind: "seed", placedAtMs, fruitCount: 3, willSpawnSeed: true } });
  }
  store.saveWorldAndPlayerState(world, { inventory: new Map([[18, 1], [32, 1], [228, 1]]),
    clothing: Object.fromEntries(Object.keys(player.clothing).map(key => [key, 0])),
    controls: { ...player.controls, instantBreak: false }, gems: 123 });
  let c = await connect(); await c.waitInventory(0);
  c.send(TankPacket.from({ type: 0, xPos: 3 * 32, yPos: 1 * 32 }));
  const command = async (text, expected) => {
    const mark = c.received.length; c.chat(text);
    await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes(expected));
    return mark;
  };
  await command("/fill 14 2 2 2 2", "Filled 1");
  let mark = c.received.length; c.tile(18, 2, 2);
  await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("provider timer was reset"));
  const harvestedAt = freshStore().loadWorld("HEADLESS").tileAt(2, 2).extra.placedAtMs;
  const providerObjects = freshStore().loadWorld("HEADLESS").droppedObjects;
  await command("/undo", "Restored 1");
  let current = freshStore().loadWorld("HEADLESS");
  assert.equal(current.tileAt(2, 2).bg, 0); assert.equal(current.tileAt(2, 2).extra.placedAtMs, harvestedAt);
  assert.deepEqual(current.droppedObjects, providerObjects);
  mark = c.received.length; c.tile(18, 2, 2);
  await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("charge time"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects, providerObjects);
  await command("/fill 14 3 2 6 2", "Filled 4");
  mark = c.received.length; c.tile(18, 3, 2);
  await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Mature tree harvested"));
  const afterHarvest = freshStore().loadWorld("HEADLESS").toJSON();
  await command("/undo", "tree or provider changed");
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), afterHarvest);
  await command("/undo", "no local world edit");
  await command("/fill 52 4 2 4 2", "Filled 1");
  mark = c.received.length; c.tile(228, 4, 2); await c.waitInventory(mark); await c.waitTile(mark, 4, 2);
  const paidGrowth = freshStore().loadWorld("HEADLESS").tileAt(4, 2).extra;
  assert.equal(freshStore().loadPlayerState().inventory.has(228), false);
  await command("/undo", "Restored 1");
  assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(4, 2).extra, paidGrowth);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(4, 2).bg, 14);
  const beforeClear = freshStore().loadWorld("HEADLESS").tileAt(5, 2);
  const beforeClearDrops = freshStore().loadWorld("HEADLESS").droppedObjects;
  await command("/clear 5 2 5 2", "Cleared 1");
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(5, 2).fg, 0);
  await command("/undo", "Restored 1");
  assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(5, 2), beforeClear);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects, beforeClearDrops);
  await command("/undo", "no local world edit");
  const saved = freshStore().loadWorld("HEADLESS").toJSON(), savedPlayer = freshStore().loadPlayerState();
  await stopServer(); c = await connect(); await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), saved);
  assert.deepEqual(freshStore().loadPlayerState(), savedPlayer);
  await stopServer();
  checks.push("construction undo preserves harvested provider cooldown/drops and paid growth sprays, rejects harvested-tree resurrection atomically across a mixed rectangle, retains one-use undo and restores explicit creative clears with restart persistence");
}

async function runImmatureTreeChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  let c;
  const setup = async ({ hand = 0, instantBreak = false, owner = 1 } = {}) => {
    await stopServer();
    const store = freshStore(), player = store.loadPlayerState();
    const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
    applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
    world.tileAt(30, 0).extra.ownerUserID = owner;
    Object.assign(world.tileAt(2, 2), { fg: 3, bg: 14, flags: 0,
      extra: { kind: "seed", placedAtMs: Date.now(), fruitCount: 4, willSpawnSeed: true } });
    const inventory = new Map([[18, 1], [32, 1], [228, 1], [3, 200]]); if (hand) inventory.set(hand, 1);
    store.saveWorldAndPlayerState(world, { inventory, gems: 321,
      clothing: { ...Object.fromEntries(Object.keys(player.clothing).map(key => [key, 0])), hand },
      controls: { ...player.controls, instantBreak, feedbackSounds: true } });
    c = await connect(); await c.waitInventory(0);
    c.send(TankPacket.from({ type: 0, xPos: 4 * 32, yPos: 2 * 32 }));
  };
  const punch = async ({ final = false } = {}) => {
    const mark = c.received.length; c.tile(18, 2, 2);
    if (final) await c.waitTile(mark, 2, 2);
    // Growing punches intentionally have no tile response. A Wrench request
    // on a separate empty tile uses the same tank channel as an ordered fence.
    c.tile(32, 6, 2); await c.waitTile(mark, 6, 2);
    return mark;
  };
  for (const [hand, hits] of [[0, 20], [98, 15]]) {
    await setup({ hand });
    const before = freshStore().loadWorld("HEADLESS").toJSON();
    for (let n = 1; n <= hits; n++) {
      const mark = await punch({ final: n === hits });
      const current = freshStore().loadWorld("HEADLESS");
      assert.equal(current.tileAt(2, 2).fg, n === hits ? 0 : 3);
      if (n < hits) {
        assert.deepEqual(current.toJSON(), before);
        assert.equal(c.received.slice(mark).some(p => p.readUInt32LE(0) === 4 && p[4] === 5 && p.readInt32LE(48) === 2), false, "growing punch retains client cracks");
      }
    }
    const current = freshStore().loadWorld("HEADLESS");
    assert.equal(current.tileAt(2, 2).bg, 14);
    assert.ok(current.droppedObjects.every(o => o.itemID === 3 && o.count === 1));
    assert.ok(current.droppedObjects.length <= 1);
    assert.equal(freshStore().loadPlayerState().inventory.get(3), 200);
    assert.equal(freshStore().loadPlayerState().gems, 321);
    await stopServer(); c = await connect(); await c.waitInventory(0);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), current.toJSON());
  }
  await setup();
  for (let n = 0; n < 19; n++) await punch();
  let mark = c.received.length; c.tile(228, 2, 2); await c.waitInventory(mark); await c.waitTile(mark, 2, 2);
  mark = c.received.length; c.tile(18, 2, 2);
  await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Mature tree harvested"));
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.filter(o => o.itemID === 2).reduce((n, o) => n + o.count, 0), 4);
  assert.equal(freshStore().loadPlayerState().inventory.has(228), false);
  await setup({ owner: 2 });
  const locked = freshStore().loadWorld("HEADLESS").toJSON();
  await punch({ final: true }); assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), locked);
  await setup({ instantBreak: true }); await punch({ final: true });
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 0);
  await setup({ hand: 3066, instantBreak: true });
  const hose = freshStore().loadWorld("HEADLESS").toJSON();
  for (let n = 0; n < 20; n++) await punch({ final: true });
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), hose);
  await stopServer();
  checks.push("immature trees break after 20 normal or 15 Pickaxe hits without crack-reset packets, never give early fruit/gems, preserve full seed inventory/background/restart state, switch to mature harvest after paid growth, obey locks, instant break and Fire Hose");
}

async function runChestChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  let c;
  const chestEntropy = join(root, "chest-entropy.mjs");
  writeFileSync(chestEntropy, "Math.random = () => 0.99;\n");
  const setup = async ({ id = 596, hand = 0, role = "owner", instantBreak = false } = {}) => {
    await stopServer();
    const store = freshStore(), player = store.loadPlayerState();
    const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
    applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
    const lock = world.tileAt(30, 0);
    lock.extra.ownerUserID = role === "owner" ? 1 : 2;
    lock.extra.accessIDs = role === "listed" ? [1] : [];
    lock.flags = role === "public" ? 0x80 : 0;
    Object.assign(world.tileAt(2, 2), { fg: id, bg: 14, flags: itemLookup.byID.get(id).flags & 1 ? 0x20 : 0 });
    world.lastDroppedObjectUID = 2;
    world.droppedObjects = [{ uid: 1, itemID: 2, count: 3, x: 64, y: 64, flags: 0 },
      { uid: 2, itemID: 112, count: 5, x: 64, y: 64, flags: 0 }];
    const inventory = new Map([[18, 1], [32, 1]]); if (hand) inventory.set(hand, 1);
    store.saveWorldAndPlayerState(world, { inventory, gems: 321,
      clothing: { ...Object.fromEntries(Object.keys(player.clothing).map(key => [key, 0])), hand },
      controls: { ...player.controls, instantBreak, feedbackSounds: true } });
    c = await connect({ randomModule: chestEntropy }); await c.waitInventory(0);
    c.send(TankPacket.from({ type: 0, xPos: 2 * 32, yPos: 1 * 32 }));
  };
  const punch = async ({ update = false, damage = 6 } = {}) => {
    const mark = c.received.length; c.tile(18, 2, 2);
    if (update) await c.waitTile(mark, 2, 2);
    else {
      const p = await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 8 && p.readInt32LE(48) === 2 && p.readInt32LE(52) === 2, "chest damage/toggle", mark);
      assert.equal(p.readInt32LE(8), 1); assert.equal(p.readInt32LE(24), damage);
      assert.equal(c.received.slice(mark).some(p => p.readUInt32LE(0) === 4 && p[4] === 5), false);
    }
    return mark;
  };
  for (const id of [596, 824, 1530, 3090, 3398, 5618, 8968, 14752]) {
    await setup({ id });
    const contents = freshStore().loadWorld("HEADLESS").droppedObjects;
    const hits = itemLookup.byID.get(id).breakHits;
    for (let n = 1; n <= hits; n++) {
      await punch({ update: n === hits });
      const world = freshStore().loadWorld("HEADLESS");
      assert.equal(world.tileAt(2, 2).fg, n === hits ? 0 : id);
      if (n < hits) assert.equal(world.tileAt(2, 2).flags, (itemLookup.byID.get(id).flags & 1 ? 0x20 : 0) | (n % 2 ? 0x40 : 0));
      assert.equal(world.tileAt(2, 2).bg, 14);
      for (const object of contents.filter(o => o.itemID !== 112)) assert.deepEqual(world.droppedObjects.find(o => o.uid === object.uid), object);
      const expectedGems = 5 + (n === hits ? blockGemAmount(itemLookup.byID.get(id), {
        sample: 0.99, bonusSample: 0.99, amountSample: 0.99,
      }) : 0);
      assert.equal(world.droppedObjects.filter(o => o.itemID === 112).reduce((sum, o) => sum + o.count, 0), expectedGems, "original contents plus exact final-break gems");
    }
  }
  for (const role of ["listed", "public", "private"]) {
    await setup({ role }); const before = freshStore().loadWorld("HEADLESS").toJSON();
    await punch({ update: role === "private" });
    if (role === "private") assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), before);
    else assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).flags & 0x40, 0x40);
  }
  await setup({ id: 824, hand: 98 });
  for (let n = 1; n <= 8; n++) await punch({ update: n === 8, damage: 8 });
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 0);
  await setup({ instantBreak: true }); await punch({ update: true });
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 0);
  await setup({ hand: 3066, instantBreak: true });
  for (let n = 0; n < 12; n++) await punch({ update: true });
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 596);
  await setup();
  c.send(TankPacket.from({ type: 0, state: 0, xPos: 64, yPos: 64 }));
  const collect = async (uid, accepted) => {
    const mark = c.received.length;
    c.send(TankPacket.from({ type: 11, state: 0, info: uid, xPos: 64, yPos: 64, xPunch: droppedObjectPickupToken(64, 64) }));
    if (accepted) await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 14 && p.readInt32LE(8) === 1 && p.readInt32LE(24) === uid, "chest content collector", mark);
    c.tile(32, 6, 2); await c.waitTile(mark, 6, 2);
    assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some(o => o.uid === uid), !accepted);
  };
  await collect(1, false); await collect(2, false);
  assert.equal(freshStore().loadPlayerState().gems, 321);
  await punch(); await collect(1, true);
  assert.equal(freshStore().loadPlayerState().inventory.get(2), 3);
  await punch(); await collect(2, false);
  await punch(); await collect(2, true);
  assert.equal(freshStore().loadPlayerState().gems, 326);
  const saved = freshStore().loadWorld("HEADLESS").toJSON(), savedPlayer = freshStore().loadPlayerState();
  await stopServer(); c = await connect(); await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), saved);
  assert.deepEqual(freshStore().loadPlayerState(), savedPlayer);
  await stopServer();
  checks.push("all eight chests toggle and accumulate catalogue damage with native type-8 feedback, preserve contents/background on final break, honor owner/listed/public/private access, Pickaxe and Fire Hose; closed item/gem pickup rejects, open pickup conserves contents and persists across restart");
}

async function runPickupAccessChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  let c;
  const setup = async ({ id = 0, role = "owner", ring = null, publicGate = false } = {}) => {
    await stopServer();
    const store = freshStore(), player = store.loadPlayerState();
    const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
    applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
    Object.assign(world.tileAt(30, 0).extra, { ownerUserID: role === "owner" ? 1 : 2, accessIDs: role === "listed" ? [1] : [] });
    world.tileAt(30, 0).flags = role === "public" ? 0x80 : 0;
    Object.assign(world.tileAt(4, 2), { fg: id, bg: 14, flags: publicGate ? 0x80 : 0 });
    if (ring !== null) for (const [x,y] of [[3,2],[5,2],[4,1],[4,3]]) world.tileAt(x,y).fg = ring;
    world.lastDroppedObjectUID = 2;
    world.droppedObjects = [{ uid: 1, itemID: 2, count: 5, x: 128, y: 64, flags: 0 },
      { uid: 2, itemID: 112, count: 5, x: 128, y: 64, flags: 0 }];
    store.saveWorldAndPlayerState(world, { inventory: new Map([[18,1],[32,1]]), gems: 321,
      clothing: Object.fromEntries(Object.keys(player.clothing).map(key => [key,0])),
      controls: { ...player.controls, instantBreak: true } });
    c = await connect(); await c.waitInventory(0);
    c.send(TankPacket.from({ type: 0, state: 0, xPos: 64, yPos: 64 }));
    const mark = c.received.length; c.tile(32, 6, 2); await c.waitTile(mark, 6, 2);
  };
  const collect = async (uid, accepted, { claimedX = 64 } = {}) => {
    const worldBefore = freshStore().loadWorld("HEADLESS").toJSON(), playerBefore = freshStore().loadPlayerState();
    const mark = c.received.length;
    c.send(TankPacket.from({ type: 11, state: 0, info: uid, xPos: claimedX, yPos: 64, xPunch: droppedObjectPickupToken(claimedX, 64) }));
    if (accepted) await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 14 && p.readInt32LE(8) === 1 && p.readInt32LE(24) === uid, "reachable object collection", mark);
    c.tile(32, 6, 2); await c.waitTile(mark, 6, 2);
    if (!accepted) {
      assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), worldBefore);
      assert.deepEqual(freshStore().loadPlayerState(), playerBefore);
      assert.equal(c.received.slice(mark).some(p => p.readUInt32LE(0) === 4 && [9,14].includes(p[4])), false);
    } else {
      assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some(o => o.uid === uid), false);
      const player = freshStore().loadPlayerState();
      if (uid === 1) { assert.equal(player.inventory.get(2), 5); assert.equal(player.gems, playerBefore.gems); }
      else assert.equal(player.gems, playerBefore.gems + 5);
    }
  };
  for (const scenario of [
    { id: 2, accepted: false }, { id: 0, accepted: true },
    { ring: 2, accepted: false }, { ring: 102, accepted: true }, { id: 102, accepted: false },
    { id: 224, role: "owner", accepted: true }, { id: 224, role: "listed", accepted: true },
    { id: 224, role: "public", accepted: true }, { id: 224, role: "private", accepted: false },
    { id: 224, role: "private", publicGate: true, accepted: true },
    ...[1422,2488].flatMap(id => ["owner","listed","public","private"].map(role => ({ id, role, accepted: ["owner","listed"].includes(role) }))),
  ]) {
    await setup(scenario);
    await collect(1, scenario.accepted); await collect(2, scenario.accepted);
  }
  await setup({ ring: 2 });
  await collect(1, false, { claimedX: 128 });
  await collect(2, false, { claimedX: 128 });
  const mark = c.received.length; c.chat("/clear 3 2 3 2");
  await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Cleared 1"));
  await collect(1, true); await collect(2, true);
  const saved = freshStore().loadWorld("HEADLESS").toJSON(), savedPlayer = freshStore().loadPlayerState();
  await stopServer(); c = await connect(); await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), saved);
  assert.deepEqual(freshStore().loadPlayerState(), savedPlayer);
  await collect(1, false); await collect(2, false);
  await stopServer();
  checks.push("pickup rejects solid destinations and sealed routes for items/gems, traverses platform routes and accessible gateways, protects Display Box/Transmatter contents against public and private visitors, ignores forged starting positions, responds to opened routes, rejects replay and persists exact balances across restart");
}

async function runMechanicalInteractionChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  let c;
  const entropy = join(root, "mechanical-entropy.mjs");
  writeFileSync(entropy, "Math.random = () => 0.99;\n");
  const setup = async ({ ids = [62], role = "owner", publicTile = false, hand = 0, instantBreak = false, full = false } = {}) => {
    await stopServer();
    const store = freshStore(), player = store.loadPlayerState();
    const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
    applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
    Object.assign(world.tileAt(30, 0).extra, { ownerUserID: role === "owner" ? 1 : 2, accessIDs: role === "listed" ? [1] : [] });
    world.tileAt(30, 0).flags = role === "public" ? 0x80 : 0;
    const inventory = new Map([[18, 1], [32, 1]]);
    ids.forEach((id, i) => {
      const tile = world.tileAt(2 + i % 20, 2 + Math.floor(i / 20));
      Object.assign(tile, { fg: id, bg: 14, flags: (itemLookup.byID.get(id).flags & 1 ? 0x20 : 0) | (publicTile ? 0x80 : 0) });
      inventory.set(id, full ? 200 : 1);
    });
    if (hand) inventory.set(hand, 1);
    store.saveWorldAndPlayerState(world, { inventory, gems: 321,
      clothing: { ...Object.fromEntries(Object.keys(player.clothing).map(key => [key, 0])), hand },
      controls: { ...player.controls, instantBreak, feedbackSounds: true } });
    c = await connect({ randomModule: entropy }); await c.waitInventory(0);
    c.send(TankPacket.from({ type: 0, xPos: 64, yPos: 32 }));
  };
  const punch = async ({ x = 2, y = 2, update = false, damage = 6 } = {}) => {
    c.send(TankPacket.from({ type: 0, xPos: x * 32, yPos: (y - 1) * 32 }));
    const mark = c.received.length; c.tile(18, x, y);
    if (update) await c.waitTile(mark, x, y);
    else {
      const packet = await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 8 && p.readInt32LE(48) === x && p.readInt32LE(52) === y, "mechanical damage and toggle", mark);
      assert.equal(packet.readInt32LE(8), 1); assert.equal(packet.readInt32LE(24), damage);
      assert.equal(c.received.slice(mark).some(p => p.readUInt32LE(0) === 4 && p[4] === 5), false);
      assert.equal(c.received.slice(mark).some(p => variantValues(p)[1] === "audio/switch.wav"), false, "native feedback must not be doubled with a generic switch sound");
    }
    return mark;
  };
  const family = items.filter(isPunchToggleItem);
  assert.equal(family.length, 132);
  await setup({ ids: family.map(item => item.id) });
  for (let i = 0; i < family.length; i++) {
    const item = family[i], x = 2 + i % 20, y = 2 + Math.floor(i / 20);
    for (let n = 1; n <= item.breakHits; n++) {
      await punch({ x, y, update: n === item.breakHits });
      const tile = freshStore().loadWorld("HEADLESS").tileAt(x, y);
      assert.equal(tile.fg, n === item.breakHits ? 0 : item.id, `${item.name} punch ${n}`);
      assert.equal(tile.bg, 14);
      if (n < item.breakHits) assert.equal(tile.flags & 0x40, n % 2 ? 0x40 : 0);
    }
    assert.equal(freshStore().loadPlayerState().inventory.get(item.id), item.flags & 0x200 ? 2 : 1, item.name);
  }
  const broken = freshStore().loadWorld("HEADLESS").toJSON(), balances = freshStore().loadPlayerState();
  await stopServer(); c = await connect(); await c.waitInventory(0);
  c.send(TankPacket.from({ type: 0, xPos: 64, yPos: 32 }));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), broken); assert.deepEqual(freshStore().loadPlayerState(), balances);
  for (const id of [1446, 62, 6772]) {
    for (const role of ["listed", "public", "private"]) {
      await setup({ ids: [id], role }); const before = freshStore().loadWorld("HEADLESS").toJSON();
      await punch({ update: role === "private" });
      if (role === "private") assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), before);
      else assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).flags & 0x40, 0x40);
    }
    await setup({ ids: [id], role: "private", publicTile: true, instantBreak: true });
    for (let n = 0; n < itemLookup.byID.get(id).breakHits + 2; n++) await punch({ update: true });
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, id);
    assert.equal(freshStore().loadPlayerState().inventory.get(id), 1);
  }
  await setup({ ids: [62], hand: 98 });
  for (let n = 1; n <= 8; n++) await punch({ update: n === 8, damage: 8 });
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 0);
  await setup({ ids: [6772], hand: 3066, instantBreak: true });
  for (let n = 0; n < 12; n++) await punch({ update: true });
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 6772);
  await setup({ ids: [1446], instantBreak: true }); await punch({ update: true });
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 0);
  await setup({ ids: [6772], full: true });
  await punch();
  for (let n = 2; n < 8; n++) await punch({ update: true });
  const fullWorld = freshStore().loadWorld("HEADLESS").toJSON();
  await punch({ update: true });
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), fullWorld);
  assert.equal(freshStore().loadPlayerState().inventory.get(6772), 200);
  const submit = (id, values = {}) => {
    const item = itemLookup.byID.get(id);
    c.send(TextPacket.from(2, Object.entries({ action: "dialog_return", dialog_name: mechanicalDialogName(item), tilex: "2", tiley: "2", buttonClicked: "OK", checkbox_public: "1", ...(item.type === 12 || item.type === 122 ? { checkbox_silence: "1" } : {}), ...values }).map(([key, value]) => `${key}|${value}`).join("\n")));
  };
  const wrench = async id => {
    const mark = c.received.length; c.tile(32, 2, 2);
    const dialog = variantValues(await c.waitVariant("OnDialogRequest", mark))[1];
    assert.ok(dialog.includes(`end_dialog|${mechanicalDialogName(itemLookup.byID.get(id))}|`));
    return dialog;
  };
  for (const id of [60, 1446, 62, 6772]) {
    await setup({ ids: [id] });
    const before = freshStore().loadWorld("HEADLESS").toJSON(), player = freshStore().loadPlayerState();
    let dialog = await wrench(id);
    assert.ok(dialog.includes(`checkbox_public|${id === 60 ? "Is open to public" : "Usable by public"}|0`));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), before, "opening Wrench must not toggle access");
    let mark = c.received.length; submit(id, { buttonClicked: "Cancel" }); c.chat("/events");
    await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Use /event"));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), before);
    await wrench(id); mark = c.received.length; submit(id, { checkbox_public: "9" });
    await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("invalid-mechanical-setting"));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), before);
    await wrench(id); mark = c.received.length; submit(id, { buttonClicked: "" }); const update = await c.waitTile(mark, 2, 2);
    assert.equal(update.readUInt16LE(66) & 0x80, 0x80);
    const audio = [62, 6772].includes(id);
    assert.equal(update.readUInt16LE(66) & 0x200, audio ? 0x200 : 0);
    assert.deepEqual(freshStore().loadPlayerState(), player);
    const saved = freshStore().loadWorld("HEADLESS").toJSON();
    mark = c.received.length; submit(id, { checkbox_public: "0" });
    await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("expired"));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), saved);
    await stopServer(); c = await connect(); await c.waitInventory(0);
    c.send(TankPacket.from({ type: 0, xPos: 64, yPos: 32 }));
    dialog = await wrench(id); assert.ok(dialog.includes(`checkbox_public|${id === 60 ? "Is open to public" : "Usable by public"}|1`));
    if (audio) assert.ok(dialog.includes("checkbox_silence|Silenced|1"));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), saved);
    // Switch/gateway public use cannot turn a visitor into a settings editor.
    await stopServer(); const store = freshStore(), world = store.loadWorld("HEADLESS");
    world.tileAt(30, 0).extra.ownerUserID = 2; store.saveWorld(world);
    c = await connect(); await c.waitInventory(0);
    c.send(TankPacket.from({ type: 0, xPos: 64, yPos: 32 }));
    mark = c.received.length; c.tile(32, 2, 2);
    const view = variantValues(await c.waitVariant("OnDialogRequest", mark))[1];
    assert.ok(view.includes("need lock access")); assert.equal(view.includes("add_checkbox"), false);
    const privateBefore = freshStore().loadWorld("HEADLESS").toJSON();
    mark = c.received.length; submit(id, { checkbox_public: "0" });
    await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("expired"));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), privateBefore);
  }
  await stopServer();
  checks.push("all 132 toggle blocks accumulate native punch damage and break with conserved recovery/restart state; roles, public-only use, Pickaxe, Fire Hose, instant break and full auto-pickup capacity are checked; gateway/switch/audio Wrench settings persist public/silence flags and reject cancellation, invalid values, replay and visitor escalation");
}

async function runWeatherPunchChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  let c;
  const setup = async ({ ids = [934], role = "owner", hand = 0, instantBreak = false, full = false, active = false, configured = false } = {}) => {
    await stopServer(); const store = freshStore(), player = store.loadPlayerState();
    const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
    applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
    const lock = world.tileAt(30, 0);
    Object.assign(lock.extra, { ownerUserID: ["owner", "area-private", "builder-build", "builder-break"].includes(role) ? 1 : 2, accessIDs: role === "listed" ? [1] : [] });
    lock.flags = role === "public" ? 0x80 : 0;
    const inventory = new Map([[18, 1], [32, 1], [3066, 1]]); if (hand) inventory.set(hand, 1);
    ids.forEach((id, i) => {
      const tile = world.tileAt(2 + i % 16, 2 + Math.floor(i / 16));
      assert.equal(applyBasicTileAction(tile, itemLookup.byID.get(id), { world }).changed, true);
      tile.bg = 14; inventory.set(id, full ? 200 : 1);
      if (configured && tile.extra && Object.hasOwn(tile.extra, "value")) tile.extra.value = 14;
    });
    if (role.startsWith("area-") || role.startsWith("builder-")) {
      const area = world.tileAt(3, 2), id = role.startsWith("builder-") ? 4994 : 202;
      Object.assign(area, { fg: id, bg: 0, parent: 0, flags: 0, extra: createWorldLockExtra({ ownerUserID: 2, accessIDs: role === "area-private" ? [] : [1], settings: role === "builder-build" ? 0xc0 : role === "builder-break" ? 0x80 : 0 }) });
      world.tileAt(2, 2).parent = 83;
    }
    if (active) toggleWeatherMachine(world, 2, 2);
    world.lastDroppedObjectUID = 1; world.droppedObjects = [{ uid: 1, itemID: 2, count: 3, x: 64, y: 64, flags: 0 }];
    store.saveWorldAndPlayerState(world, { inventory, gems: 321,
      clothing: { ...Object.fromEntries(Object.keys(player.clothing).map(key => [key, 0])), hand },
      controls: { ...player.controls, instantBreak, feedbackSounds: true } });
    c = await connect(); await c.waitInventory(0);
  };
  const punch = async ({ x = 2, y = 2, weather = null, damage = 6, final = false, denied = false } = {}) => {
    c.send(TankPacket.from({ type: 0, xPos: x * 32, yPos: (y - 1) * 32 }));
    const mark = c.received.length; c.tile(18, x, y);
    if (!final && !denied && damage > 0) {
      const p = await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 8 && p.readInt32LE(48) === x && p.readInt32LE(52) === y, "weather machine damage", mark);
      assert.equal(p.readInt32LE(8), 1); assert.equal(p.readInt32LE(24), damage);
    } else if (final || denied || weather === null) await c.waitTile(mark, x, y);
    if (weather !== null) await c.waitVariant("OnSetCurrentWeather", mark, v => v[1] === weather);
    // Fence every expected absence after the action's actual response.
    c.tile(32, 39, 1); await c.waitTile(mark, 39, 1);
    const packets = c.received.slice(mark), changes = packets.map(variantValues).filter(v => v[0] === "OnSetCurrentWeather");
    assert.equal(changes.length, weather === null ? 0 : 1);
    if (!final && !denied && damage > 0 && weather === null) assert.equal(packets.some(p => p.readUInt32LE(0) === 4 && p[4] === 5 && p.readInt32LE(48) === x && p.readInt32LE(52) === y), false, "partial hits must retain native cracks");
    if (!final && weather !== null && damage > 0) {
      const changed = packets.findIndex(p => p.readUInt32LE(0) === 4 && p[4] === 5 && p.readInt32LE(48) === x && p.readInt32LE(52) === y);
      const hit = packets.findIndex(p => p.readUInt32LE(0) === 4 && p[4] === 8);
      if (changed !== -1) assert.ok(changed < hit, "source flag update must precede damage");
    }
    return mark;
  };
  const ids = [...WEATHER_MACHINE_WEATHER_BY_ITEM_ID.keys()];
  await setup({ ids });
  const contents = freshStore().loadWorld("HEADLESS").droppedObjects;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i], x = 2 + i % 16, y = 2 + Math.floor(i / 16), item = itemLookup.byID.get(id);
    const extra = structuredClone(freshStore().loadWorld("HEADLESS").tileAt(x, y).extra);
    for (let n = 1; n <= item.breakHits; n++) {
      await punch({ x, y, final: n === item.breakHits, weather: n === 1 ? WEATHER_MACHINE_WEATHER_BY_ITEM_ID.get(id) : n === item.breakHits ? DEFAULT_WEATHER_ID : null });
      const world = freshStore().loadWorld("HEADLESS"), tile = world.tileAt(x, y);
      assert.equal(tile.fg, n === item.breakHits ? 0 : id, `${item.name} hit ${n}`); assert.equal(tile.bg, 14);
      if (n < item.breakHits) { assert.equal(tile.flags & 0x40, 0x40); assert.deepEqual(tile.extra, extra); }
      assert.deepEqual(world.droppedObjects, contents);
    }
    assert.equal(freshStore().loadPlayerState().inventory.get(id), 2);
    assert.equal(freshStore().loadPlayerState().gems, 321);
  }
  const broken = freshStore().loadWorld("HEADLESS").toJSON(), balances = freshStore().loadPlayerState();
  await stopServer(); c = await connect(); await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), broken); assert.deepEqual(freshStore().loadPlayerState(), balances);
  await setup({ ids: [934, 932, 934] });
  await punch({ weather: 2 }); await punch({ x: 4, weather: DEFAULT_WEATHER_ID });
  await punch(); assert.equal(freshStore().loadWorld("HEADLESS").weatherID, DEFAULT_WEATHER_ID);
  await punch({ x: 3, weather: 4 });
  for (let n = 3; n <= 10; n++) await punch({ final: n === 10 });
  assert.equal(freshStore().loadWorld("HEADLESS").weatherID, 4, "inactive removal keeps the other machine's weather");
  for (let n = 2; n <= 10; n++) await punch({ x: 3, final: n === 10, weather: n === 10 ? DEFAULT_WEATHER_ID : null });
  await setup(); await punch({ weather: 2 }); await punch();
  await delay(2050); await punch({ weather: DEFAULT_WEATHER_ID }); await punch();
  await stopServer(); c = await connect(); await c.waitInventory(0);
  assert.equal(freshStore().loadWorld("HEADLESS").weatherID, DEFAULT_WEATHER_ID);
  await punch({ weather: 2 });
  await setup(); let mark = c.received.length; c.chat("/weather night");
  await c.waitVariant("OnSetCurrentWeather", mark, v => v[1] === 2);
  await punch({ weather: DEFAULT_WEATHER_ID });
  for (const role of ["listed", "public", "private", "area-private", "area-listed", "builder-build", "builder-break"]) {
    await setup({ role }); const before = freshStore().loadWorld("HEADLESS").toJSON();
    const denied = ["private", "area-private", "builder-build"].includes(role);
    await punch({ denied, weather: denied ? null : 2 });
    if (denied) assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), before);
  }
  await setup({ hand: 98 });
  for (let n = 1; n <= 8; n++) await punch({ damage: 8, final: n === 8, weather: n === 1 ? 2 : n === 8 ? DEFAULT_WEATHER_ID : null });
  for (const active of [false, true]) {
    await setup({ instantBreak: true, active });
    await punch({ final: true, weather: active ? DEFAULT_WEATHER_ID : null });
    assert.equal(freshStore().loadPlayerState().inventory.get(934), 2);
  }
  await setup({ hand: 3066, instantBreak: true });
  for (let n = 0; n < 12; n++) await punch({ damage: 0, weather: n % 2 ? DEFAULT_WEATHER_ID : 2 });
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).fg, 934);
  assert.equal(freshStore().loadPlayerState().inventory.get(934), 1);
  await setup(); await punch({ weather: 2 }); await punch();
  mark = c.received.length; c.send(TankPacket.from({ type: 10, info: 3066 }));
  await c.waitVariant("OnSetClothing", mark); await punch({ damage: 0 });
  await delay(2050); await punch({ damage: 0, weather: DEFAULT_WEATHER_ID });
  await setup({ full: true }); await punch({ weather: 2 });
  for (let n = 2; n < 10; n++) await punch({ denied: true });
  const fullWorld = freshStore().loadWorld("HEADLESS").toJSON(), fullPlayer = freshStore().loadPlayerState();
  mark = await punch({ final: true });
  await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("no room to pick it up"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), fullWorld); assert.deepEqual(freshStore().loadPlayerState(), fullPlayer);
  await setup({ ids: [5000], configured: true }); await punch({ weather: 34 }); await punch();
  const configured = freshStore().loadWorld("HEADLESS").toJSON();
  await stopServer(); c = await connect(); await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), configured);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).extra.value, 14);
  await stopServer();
  checks.push("all 44 fixed weather machines activate on healthy surviving hits, retain weather through partial damage, break/recover atomically and reset only their active source; native checks cover Restore, duplicate and command-selected weather, permissions/area/Builder rules, Pickaxe, Fire Hose, instant break, full inventory, configured extra preservation and restart");
}

async function runGuardianChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup }); let c;
  const setup = async ({ hand = 0, role = 'owner', publicTile = false, active = false, instantBreak = false, full = false, burning = false } = {}) => {
    await stopServer(); const store = freshStore(), player = store.loadPlayerState(), world = LocalWorld.create('HEADLESS', 40, 24, { itemLookup });
    applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
    const lock = world.tileAt(30, 0); Object.assign(lock.extra, { ownerUserID: role === 'owner' || role.startsWith('area-') || role.startsWith('builder-') ? 1 : 2, accessIDs: role === 'listed' ? [1] : [] }); lock.flags = role === 'public' ? 0x80 : 0;
    const tile = world.tileAt(2, 2); applyBasicTileAction(tile, itemLookup.byID.get(3616), { world });
    tile.bg = 14; tile.flags = 0x20 | (active ? 0x40 : 0) | (publicTile ? 0x80 : 0) | (burning ? 0x1000 : 0);
    applyBasicTileAction(world.tileAt(4, 2), itemLookup.byID.get(10), { world });
    if (role.startsWith('area-') || role.startsWith('builder-')) {
      Object.assign(world.tileAt(3, 2), { fg: role.startsWith('builder-') ? 4994 : 202, bg: 0, flags: 0, parent: 0,
        extra: createWorldLockExtra({ ownerUserID: 2, accessIDs: role === 'area-private' ? [] : [1], settings: role === 'builder-build' ? 0xc0 : role === 'builder-break' ? 0x80 : 0 }) }); tile.parent = 83;
    }
    const inventory = new Map([[18, 1], [32, 1], [3616, full ? 200 : 1], [196, 2], [3400, 2]]); if (hand) inventory.set(hand, 1);
    store.saveWorldAndPlayerState(world, { inventory, gems: 321, firesExtinguished: 0,
      clothing: { ...Object.fromEntries(Object.keys(player.clothing).map(key => [key, 0])), hand }, controls: { ...player.controls, instantBreak, feedbackSounds: true } });
    c = await connect(); await c.waitInventory(0);
    const joined = c.received.length; c.tile(32, 39, 1); await c.waitTile(joined, 39, 1);
  };
  const punch = async ({ update = false, damage = 6 } = {}) => {
    c.send(TankPacket.from({ type: 0, xPos: 2 * 32, yPos: 32 }));
    const mark = c.received.length; c.tile(18, 2, 2);
    if (update) await c.waitTile(mark, 2, 2);
    else { const packet = await waitPunchDamage(c, mark, 2, 2); assert.equal(packet.readInt32LE(24), damage); assert.equal(packet.readInt32LE(8), 1); }
    c.tile(32, 39, 1); await c.waitTile(mark, 39, 1);
    const packets = c.received.slice(mark);
    assert.equal(packets.filter(p => p.readUInt32LE(0) === 4 && p[4] === 8).length, update ? 0 : 1);
    if (!update) assert.equal(packets.some(p => p.readUInt32LE(0) === 4 && p[4] === 5 && p.readInt32LE(48) === 2 && p.readInt32LE(52) === 2), false, 'damage cannot reset cracks');
    assert.equal(packets.map(variantValues).some(v => typeof v[1] === 'string' && (v[1] === 'audio/switch.wav' || /Guardian Pineapple (?:activated|deactivated)/.test(v[1]))), false);
    return mark;
  };
  const blockedConsumables = async () => {
    c.send(TankPacket.from({ type: 0, xPos: 3 * 32, yPos: 32 }));
    const world = freshStore().loadWorld('HEADLESS').toJSON(), player = freshStore().loadPlayerState(), effects = freshStore().loadTemporaryEffects();
    for (const use of [() => c.send(TankPacket.from({ type: 10, info: 196 })), () => c.tile(3400, 4, 2)]) {
      const mark = c.received.length; use(); await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes("Can't use consumables"));
      assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), world); assert.deepEqual(freshStore().loadPlayerState(), player); assert.deepEqual(freshStore().loadTemporaryEffects(), effects);
    }
  };
  for (const hand of [0, 98]) {
    await setup({ hand }); const hits = hand ? 23 : 30;
    for (let n = 1; n <= hits; n++) {
      const mark = await punch({ update: n === hits, damage: hand ? 8 : 6 });
      const world = freshStore().loadWorld('HEADLESS'), tile = world.tileAt(2, 2);
      assert.equal(tile.fg, n === hits ? 0 : 3616); assert.equal(tile.bg, 14); assert.equal(tile.flags & 0x40, n === hits ? 0 : 0x40);
      if (n === 1 || n === hits - 1) await blockedConsumables();
      if (n === hits) {
        assert.equal(freshStore().loadPlayerState().inventory.get(3616), 2); assert.equal(freshStore().loadPlayerState().gems, 321); assert.deepEqual(world.droppedObjects, []);
        await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 19 && p.readInt32LE(48) === 3616, 'Guardian return to backpack', mark);
      }
    }
    let mark = c.received.length; c.tile(3400, 4, 2); await c.waitInventory(mark); await c.waitTile(mark, 4, 2);
    assert.equal(freshStore().loadPlayerState().inventory.get(3400), 1); assert.equal(freshStore().loadWorld('HEADLESS').tileAt(4, 2).fg, 392);
    mark = c.received.length; c.send(TankPacket.from({ type: 10, info: 196 })); await c.waitInventory(mark); assert.equal(freshStore().loadPlayerState().inventory.get(196), 1);
    c.send(TankPacket.from({ type: 0, xPos: 5 * 32, yPos: 32 }));
    mark = c.received.length; c.tile(3616, 5, 2); await c.waitInventory(mark); await c.waitTile(mark, 5, 2);
    assert.equal(freshStore().loadWorld('HEADLESS').tileAt(5, 2).fg, 3616, 'removal releases one-Guardian placement restriction');
    const saved = freshStore().loadWorld('HEADLESS').toJSON(), player = freshStore().loadPlayerState();
    await stopServer(); c = await connect(); await c.waitInventory(0); assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), saved); assert.deepEqual(freshStore().loadPlayerState(), player);
  }
  for (const role of ['private', 'listed', 'public', 'area-private', 'area-listed', 'builder-build', 'builder-break']) {
    await setup({ role }); const denied = ['private', 'area-private'].includes(role), useOnly = role === 'builder-build';
    const before = freshStore().loadWorld('HEADLESS').toJSON();
    for (let n = 1; n <= 30; n++) {
      await punch({ update: denied || useOnly || n === 30 });
      if (useOnly) assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).flags & 0x40, n % 2 ? 0x40 : 0);
    }
    assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).fg, denied || useOnly ? 3616 : 0);
    if (denied) assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), before);
  }
  for (const role of ['private', 'area-private']) {
    await setup({ role, publicTile: true, instantBreak: true });
    for (let n = 0; n < 32; n++) await punch({ update: true });
    assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).fg, 3616); assert.equal(freshStore().loadPlayerState().inventory.get(3616), 1);
  }
  await setup(); await punch(); await punch(); await delay(4050); await punch();
  assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).flags & 0x40, 0);
  for (let n = 2; n <= 30; n++) await punch({ update: n === 30 });
  await setup({ hand: 3066, instantBreak: true });
  for (let n = 1; n <= 32; n++) { await punch({ update: true }); assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).flags & 0x40, n % 2 ? 0x40 : 0); }
  await setup(); await punch();
  let mark = c.received.length; c.chat('/item 3066 1'); await c.waitInventory(mark); mark = c.received.length; c.send(TankPacket.from({ type: 10, info: 3066 })); await c.waitVariant('OnSetClothing', mark);
  await punch({ update: true }); assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).flags & 0x40, 0x40);
  await delay(4050); await punch({ update: true }); assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).flags & 0x40, 0);
  await setup({ hand: 3066, burning: true }); await punch({ update: true });
  const wetGuardian = freshStore().loadWorld('HEADLESS').tileAt(2, 2); assert.equal(wetGuardian.flags & (0x1000 | 0x40), 0); assert.equal(wetGuardian.fg, 3616); assert.equal(freshStore().loadPlayerState().firesExtinguished, 1);
  await setup({ instantBreak: true, active: true }); await punch({ update: true }); assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).fg, 0);
  await setup({ full: true }); await punch();
  // Capacity rejection does not refresh damage: keep this check inside the
  // four-second Restore window rather than assuming thirty rejections freeze it.
  let deniedMark = await punch({ update: true });
  await c.waitVariant("OnConsoleMessage", deniedMark, v => v[1].includes("no room to pick it up"));
  const full = freshStore().loadWorld('HEADLESS').toJSON(), fullPlayer = freshStore().loadPlayerState(); await punch({ update: true });
  assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), full); assert.deepEqual(freshStore().loadPlayerState(), fullPlayer); await blockedConsumables();
  await stopServer(); c = await connect(); await c.waitInventory(0); assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), full); await blockedConsumables();
  await setup(); const wrench = async () => { c.send(TankPacket.from({ type: 0, xPos: 2 * 32, yPos: 32 })); const mark = c.received.length; c.tile(32, 2, 2); return variantValues(await c.waitVariant('OnDialogRequest', mark))[1]; };
  const submit = (values = {}) => c.send(TextPacket.from(2, Object.entries({ action: 'dialog_return', dialog_name: 'boombox_edit', tilex: '2', tiley: '2', buttonClicked: 'OK', checkbox_public: '1', checkbox_silence: '1', ...values }).map(([k, v]) => `${k}|${v}`).join('\n')));
  const before = freshStore().loadWorld('HEADLESS').toJSON(); let dialog = await wrench(); assert.ok(dialog.includes('checkbox_silence|Silenced|0'));
  mark = c.received.length; submit({ buttonClicked: 'Cancel' }); c.chat('/events'); await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes('Use /event')); assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), before);
  await wrench(); mark = c.received.length; submit({ checkbox_silence: '2' }); await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes('invalid-mechanical-setting'));
  await wrench(); mark = c.received.length; submit(); const update = await c.waitTile(mark, 2, 2); assert.equal(update.readUInt16LE(66) & 0x2c0, 0x280);
  const configured = freshStore().loadWorld('HEADLESS').toJSON(); mark = c.received.length; submit(); await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes('expired'));
  assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), configured); await punch(); assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).flags & 0x2c0, 0x2c0); await blockedConsumables();
  const activeSettings = freshStore().loadWorld('HEADLESS').toJSON(); await stopServer(); c = await connect(); await c.waitInventory(0); dialog = await wrench(); assert.ok(dialog.includes('checkbox_silence|Silenced|1')); assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), activeSettings);
  await stopServer(); const store = freshStore(), privateWorld = store.loadWorld('HEADLESS'); privateWorld.tileAt(30, 0).extra.ownerUserID = 2; store.saveWorld(privateWorld);
  c = await connect(); await c.waitInventory(0); dialog = await wrench(); assert.ok(dialog.includes('need lock access')); assert.equal(dialog.includes('add_checkbox'), false);
  mark = c.received.length; submit({ checkbox_public: '0' }); await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes('expired')); assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).flags & 0x80, 0x80);
  await stopServer();
  checks.push('Guardian Pineapple uses healthy-hit toggling, 30 Fist/23 Pickaxe damage, Restore, covering lock and public-use permissions, Fire Hose extinguishing/use, atomic backpack recovery/full-capacity rejection, persistent public/Silenced settings, and retains consumable protection until deactivation or removal');
}

async function runRandomBlockChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const entropy = join(root, 'random-block-entropy.mjs'); let c;
  const setup = async ({ id = 456, role = 'owner', publicTile = false, hand = 0, instantBreak = false, fullObjects = false } = {}) => {
    await stopServer(); writeFileSync(entropy, `Math.random = () => ${fullObjects ? 0 : 0.99};\n`);
    const store = freshStore(), player = store.loadPlayerState(), world = LocalWorld.create('HEADLESS', 40, 24, { itemLookup });
    // Keep login event announcements present in focused runs too, as in the full suite.
    const events = store.loadLocalEvents(), now = Date.now();
    for (const id of ['winterfest', 'lunarnewyear']) events.events[id] = { mode: 'scheduled', startMs: now - 1000, endMs: now + 3_600_000 };
    store.saveLocalEvents(events);
    applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
    const lock = world.tileAt(30, 0); Object.assign(lock.extra, { ownerUserID: role === 'owner' || role.startsWith('area-') || role.startsWith('builder-') ? 1 : 2, accessIDs: role === 'listed' ? [1] : [] });
    lock.flags = role === 'public' ? 0x80 : 0;
    const tile = world.tileAt(2, 2); applyBasicTileAction(tile, itemLookup.byID.get(id), { world }); tile.bg = 14; tile.flags |= publicTile ? 0x80 : 0;
    if (role.startsWith('area-') || role.startsWith('builder-')) {
      Object.assign(world.tileAt(3, 2), { fg: role.startsWith('builder-') ? 4994 : 202, bg: 0, flags: 0, parent: 0,
        extra: createWorldLockExtra({ ownerUserID: 2, accessIDs: role === 'area-private' ? [] : [1], settings: role === 'builder-build' ? 0xc0 : role === 'builder-break' ? 0x80 : 0 }) });
      tile.parent = 83;
    }
    if (fullObjects) world.lastDroppedObjectUID = MAX_DROPPED_OBJECT_UID;
    const inventory = new Map([[18, 1], [32, 1], [id, 1]]); if (hand) inventory.set(hand, 1);
    store.saveWorldAndPlayerState(world, { inventory, gems: 321,
      clothing: { ...Object.fromEntries(Object.keys(player.clothing).map(key => [key, 0])), hand },
      controls: { ...player.controls, instantBreak, feedbackSounds: true } });
    c = await connect({ randomModule: entropy }); await c.waitInventory(0);
    c.send(TankPacket.from({ type: 0, xPos: 2 * 32, yPos: 32 }));
    // Inventory/appearance precede active-season notices. Fence the completed
    // join on the ordered request channel before attributing packets to a roll.
    const joined = c.received.length; c.tile(32, 2, 0); await c.waitTile(joined, 2, 0);
    for (const name of ['WinterFest', 'Lunar New Year']) assert.ok(c.received.map(variantValues).some(v => v[0] === 'OnConsoleMessage' && v[1].includes(`Offline ${name} is active`)));
  };
  const punch = async ({ damage = 6, symbol = 5, update = false } = {}) => {
    c.send(TankPacket.from({ type: 0, xPos: 2 * 32, yPos: 32 }));
    const mark = c.received.length; c.tile(18, 2, 2);
    if (update) await c.waitTile(mark, 2, 2);
    else await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 8 && p.readInt32LE(48) === 2 && p.readInt32LE(52) === 2, 'random block native roll', mark);
    c.tile(32, 2, 0); await c.waitTile(mark, 2, 0);
    const packets = c.received.slice(mark), rolls = packets.filter(p => p.readUInt32LE(0) === 4 && p[4] === 8);
    assert.equal(rolls.length, update ? 0 : 1, 'one roll per surviving hit, none on rejection/destruction');
    if (!update) {
      assert.equal(rolls[0][7], symbol); assert.equal(rolls[0].readInt32LE(24), damage); assert.equal(rolls[0].readInt32LE(8), 1);
      assert.equal(packets.some(p => p.readUInt32LE(0) === 4 && p[4] === 5 && p.readInt32LE(48) === 2 && p.readInt32LE(52) === 2), false, 'roll must not replace/reset the tile');
      assert.deepEqual(packets.map(variantValues).filter(v => v[0] === 'OnConsoleMessage'), [], 'native roll needs no invented console text');
    }
    assert.equal(packets.map(variantValues).some(v => v[1] === 'audio/switch.wav'), false);
  };
  for (const id of [456, 1300]) {
    const symbol = id === 456 ? 5 : 3;
    for (const hand of [0, 98]) {
      await setup({ id, hand }); const player = freshStore().loadPlayerState(), hits = hand ? 8 : 10;
      for (let n = 1; n <= hits; n++) {
        await punch({ damage: hand ? 8 : 6, symbol, update: n === hits });
        const tile = freshStore().loadWorld('HEADLESS').tileAt(2, 2);
        assert.equal(tile.fg, n === hits ? 0 : id); assert.equal(tile.bg, 14);
        if (n < hits) assert.equal(tile.extra.symbol, symbol);
      }
      assert.deepEqual(freshStore().loadPlayerState().inventory, player.inventory); assert.equal(freshStore().loadPlayerState().gems, 321);
    }
    for (const role of ['private', 'listed', 'public', 'area-private', 'area-listed', 'builder-build', 'builder-break']) {
      await setup({ id, role }); const denied = ['private', 'area-private'].includes(role), useOnly = role === 'builder-build';
      const before = freshStore().loadWorld('HEADLESS').toJSON();
      for (let n = 1; n <= 10; n++) await punch({ symbol, damage: useOnly ? 0 : 6, update: denied || !useOnly && n === 10 });
      if (denied) assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), before);
      assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).fg, denied || useOnly ? id : 0);
    }
    for (const options of [{ role: 'private', publicTile: true }, { role: 'area-private', publicTile: true }, { hand: 3066 }]) {
      await setup({ id, ...options, instantBreak: true });
      for (let n = 0; n < 12; n++) await punch({ symbol, damage: 0 });
      assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).fg, id);
    }
    await setup({ id }); await punch({ symbol }); await punch({ symbol }); await delay(2050);
    for (let n = 1; n <= 10; n++) await punch({ symbol, update: n === 10 });
    assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).fg, 0);
    await setup({ id, instantBreak: true }); await punch({ update: true });
    assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).fg, 0);
    await setup({ id, fullObjects: true });
    for (let n = 1; n < 10; n++) await punch({ symbol: id === 456 ? 0 : 1 });
    const full = freshStore().loadWorld('HEADLESS').toJSON(), player = freshStore().loadPlayerState();
    await punch({ update: true }); assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), full);
    assert.deepEqual(freshStore().loadPlayerState(), player);
    await stopServer(); c = await connect(); await c.waitInventory(0);
    assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), full); assert.deepEqual(freshStore().loadPlayerState(), player);
    await setup({ id }); await punch({ symbol });
    const wrench = async () => { c.send(TankPacket.from({ type: 0, xPos: 2 * 32, yPos: 32 })); const mark = c.received.length; c.tile(32, 2, 2); return variantValues(await c.waitVariant('OnDialogRequest', mark))[1]; };
    const submit = (values = {}) => c.send(TextPacket.from(2, Object.entries({ action: 'dialog_return', dialog_name: 'switcheroo_edit', tilex: '2', tiley: '2', buttonClicked: 'OK', checkbox_public: '1', ...values }).map(([k, v]) => `${k}|${v}`).join('\n')));
    let dialog = await wrench(); assert.ok(dialog.includes('checkbox_public|Usable by public|0')); assert.equal(dialog.includes('checkbox_silence'), false);
    const before = freshStore().loadWorld('HEADLESS').toJSON();
    let mark = c.received.length; submit({ buttonClicked: 'Cancel' }); c.chat('/events'); await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes('Use /event'));
    assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), before);
    await wrench(); mark = c.received.length; submit({ checkbox_public: '2' }); await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes('invalid-mechanical-setting'));
    assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), before);
    await wrench(); mark = c.received.length; submit(); const update = await c.waitTile(mark, 2, 2);
    assert.equal(update.readUInt16LE(66) & 0x80, 0x80); assert.equal(update[68], 8); assert.equal(update[69], symbol);
    const saved = freshStore().loadWorld('HEADLESS').toJSON();
    mark = c.received.length; submit({ checkbox_public: '0' }); await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes('expired'));
    assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), saved);
    await stopServer(); c = await connect(); await c.waitInventory(0); dialog = await wrench();
    assert.ok(dialog.includes('checkbox_public|Usable by public|1')); assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), saved);
    // Public rollers cannot obtain an editable dialog or submit forged settings.
    await stopServer(); const store = freshStore(), world = store.loadWorld('HEADLESS'); world.tileAt(30, 0).extra.ownerUserID = 2; store.saveWorld(world);
    c = await connect(); await c.waitInventory(0); dialog = await wrench(); assert.ok(dialog.includes('need lock access')); assert.equal(dialog.includes('add_checkbox'), false);
    const privateBefore = freshStore().loadWorld('HEADLESS').toJSON(); mark = c.received.length; submit({ checkbox_public: '0' });
    await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes('expired')); assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), privateBefore);
  }
  await stopServer();
  checks.push('Dice and Roshambo emit one native roll per surviving hit with independent symbol/damage fields, use normal/Pickaxe durability, Restore and Fire Hose rules, enforce world/area/Builder permissions, allow zero-damage public use, atomically reject exhausted loot IDs, and persist context-bound public settings and roll symbols through restart');
}

async function runCheckpointChecks() {
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const entropy = join(root, 'checkpoint-entropy.mjs'); let c;
  const setup = async ({ ids = [410], hand = 0, role = 'owner', instantBreak = false, fullObjects = false } = {}) => {
    await stopServer(); writeFileSync(entropy, `Math.random = () => ${fullObjects ? 0 : 0.99};\n`);
    const store = freshStore(), player = store.loadPlayerState(), world = LocalWorld.create('HEADLESS', 40, 24, { itemLookup });
    applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
    const lock = world.tileAt(30, 0); Object.assign(lock.extra, { ownerUserID: role === 'owner' || role.startsWith('area-') || role.startsWith('builder-') ? 1 : 2, accessIDs: role === 'listed' ? [1] : [] });
    lock.flags = role === 'public' ? 0x80 : 0;
    const inventory = new Map([[18, 1], [32, 1]]);
    ids.forEach((id, i) => { const tile = world.tileAt(2 + i % 20, 2 + Math.floor(i / 20));
      applyBasicTileAction(tile, itemLookup.byID.get(id), { world }); tile.bg = 14; inventory.set(id, 1); });
    if (role.startsWith('area-') || role.startsWith('builder-')) {
      Object.assign(world.tileAt(3, 2), { fg: role.startsWith('builder-') ? 4994 : 202, bg: 0, flags: 0, parent: 0,
        extra: createWorldLockExtra({ ownerUserID: 2, accessIDs: role === 'area-private' ? [] : [1], settings: role === 'builder-build' ? 0xc0 : role === 'builder-break' ? 0x80 : 0 }) });
      world.tileAt(2, 2).parent = 83;
    }
    if (fullObjects) world.lastDroppedObjectUID = MAX_DROPPED_OBJECT_UID;
    if (hand) inventory.set(hand, 1);
    store.saveWorldAndPlayerState(world, { inventory, gems: 321, respawn: null,
      clothing: { ...Object.fromEntries(Object.keys(player.clothing).map(key => [key, 0])), hand },
      controls: { ...player.controls, instantBreak, feedbackSounds: true } });
    c = await connect({ randomModule: entropy }); await c.waitInventory(0);
  };
  const touch = async (x = 2, y = 2, { denied = false, move = true } = {}) => {
    const mark = c.received.length;
    if (move) c.send(TankPacket.from({ type: 0, xPos: x * 32, yPos: y * 32 }));
    c.send(TankPacket.from({ type: 7, xPunch: x, yPunch: y }));
    if (denied) await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes('too far away'));
    else await c.waitVariant('SetRespawnPos', mark, v => v[1] === x + y * 40);
    c.tile(32, 39, 1); await c.waitTile(mark, 39, 1);
    const variants = c.received.slice(mark).map(variantValues);
    assert.equal(variants.filter(v => v[0] === 'SetRespawnPos').length, denied ? 0 : 1);
    assert.equal(variants.some(v => v[1] === 'audio/switch.wav'), false);
    return mark;
  };
  const punch = async (x = 2, y = 2, { update = false, resets = false } = {}) => {
    const mark = c.received.length; c.tile(18, x, y);
    if (update) await c.waitTile(mark, x, y);
    if (resets) {
      await c.waitVariant('SetRespawnPos', mark, v => v[1] === -1);
    }
    c.tile(32, 39, 1); await c.waitTile(mark, 39, 1);
    assert.equal(c.received.slice(mark).map(variantValues).filter(v => v[0] === 'SetRespawnPos').length, resets ? 1 : 0);
  };
  const ids = [...CHECKPOINT_ITEM_IDS];
  for (const hand of [0, 98]) {
    await setup({ ids, hand });
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i], x = 2 + i % 20, y = 2 + Math.floor(i / 20), hits = Math.ceil(itemLookup.byID.get(id).breakDamage / (hand ? 8 : 6));
      await touch(x, y);
      assert.deepEqual(freshStore().loadPlayerState().respawn, { worldName: 'HEADLESS', x, y });
      let mark = c.received.length; c.chat('/respawn');
      await c.waitVariant('OnSetPos', mark, v => v[1][0] === x * 32 && v[1][1] === y * 32);
      for (let n = 1; n <= hits; n++) {
        await punch(x, y, { update: n === hits, resets: n === hits });
        const tile = freshStore().loadWorld('HEADLESS').tileAt(x, y);
        assert.equal(tile.fg, n === hits ? 0 : id, `${id} hand ${hand} hit ${n}`); assert.equal(tile.bg, 14);
        assert.equal(freshStore().loadPlayerState().respawn === null, n === hits);
      }
      assert.equal(freshStore().loadPlayerState().inventory.get(id), 1);
    }
    const before = freshStore().loadPlayerState(), worldBefore = freshStore().loadWorld('HEADLESS').toJSON();
    await stopServer(); c = await connect(); await c.waitInventory(0);
    assert.deepEqual(freshStore().loadPlayerState(), before); assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), worldBefore);
  }
  for (const role of ['private', 'listed', 'public', 'area-private', 'area-listed', 'builder-build', 'builder-break']) {
    await setup({ role }); await touch();
    const denied = ['private', 'area-private', 'builder-build'].includes(role);
    for (let n = 1; n <= 7; n++) await punch(2, 2, { update: denied || n === 7, resets: !denied && n === 7 });
    assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).fg, denied ? 410 : 0);
    assert.equal(freshStore().loadPlayerState().respawn === null, !denied);
  }
  await setup(); await punch();
  assert.equal(freshStore().loadPlayerState().respawn, null, 'punching never sets respawn');
  await touch(); await punch(); await delay(4050);
  for (let n = 1; n <= 7; n++) await punch(2, 2, { update: n === 7, resets: n === 7 });
  await setup({ ids: [410, 1770] }); await touch(3, 2);
  for (let n = 1; n <= 7; n++) await punch(2, 2, { update: n === 7 });
  assert.deepEqual(freshStore().loadPlayerState().respawn, { worldName: 'HEADLESS', x: 3, y: 2 });
  await stopServer(); c = await connect(); await c.waitInventory(0);
  let mark = c.received.length; c.chat('/respawn'); await c.waitVariant('OnSetPos', mark, v => v[1][0] === 96 && v[1][1] === 64);
  await setup({ instantBreak: true }); await touch(); await punch(2, 2, { update: true, resets: true });
  await setup({ hand: 3066, instantBreak: true }); await touch();
  for (let n = 0; n < 10; n++) await punch(2, 2, { update: true });
  assert.equal(freshStore().loadWorld('HEADLESS').tileAt(2, 2).fg, 410);
  await setup(); await touch(2, 2, { denied: true, move: false });
  assert.equal(freshStore().loadPlayerState().respawn, null);
  await setup({ fullObjects: true }); await touch();
  const fullWorld = freshStore().loadWorld('HEADLESS').toJSON(), fullPlayer = freshStore().loadPlayerState();
  for (let n = 1; n <= 7; n++) await punch(2, 2, { update: n === 7 });
  assert.deepEqual(freshStore().loadWorld('HEADLESS').toJSON(), fullWorld); assert.deepEqual(freshStore().loadPlayerState(), fullPlayer);
  await setup(); await touch();
  mark = c.received.length; c.chat('/place 162 10 2'); await c.waitTile(mark, 10, 2);
  mark = c.received.length; c.send(TankPacket.from({ type: 0, xPos: 320, yPos: 64 }));
  await c.waitVariant('OnKilled', mark); await c.waitVariant('OnSetPos', mark, v => v[1][0] === 64 && v[1][1] === 64);
  for (let n = 1; n <= 7; n++) await punch(2, 2, { update: n === 7, resets: n === 7 });
  await delay(LOCAL_DEATH_COOLDOWN_MS + 50);
  const fallback = findDoorArrival(freshStore().loadWorld('HEADLESS'));
  mark = c.received.length; c.send(TankPacket.from({ type: 0, xPos: 320, yPos: 64 }));
  await c.waitVariant('OnKilled', mark); await c.waitVariant('OnSetPos', mark, v => v[1][0] === fallback.x * 32 && v[1][1] === fallback.y * 32);
  await stopServer();
  checks.push('all 27 checkpoints activate through type-7 contact and use ordinary Fist/Pickaxe damage; checks cover public contact vs lock/area/Builder break access, hazard death/respawn and restart, transactional removal fallback, inactive removal, Restore, Fire Hose, instant break, distant rejection and loot-capacity denial');
}

async function runWeatherDefaultChecks() {
  for (const schema of [3, 4]) for (const sunny of [false, true]) for (const pending of [false, true]) {
    await stopServer();
    const store = new LocalSandboxStore(dataDirectory, { itemLookup });
    const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
    if (sunny) {
      assert.equal(applyBasicTileAction(world.tileAt(2, 2), itemLookup.byID.get(932), { world }).changed, true);
      toggleWeatherMachine(world, 2, 2);
    }
    store.saveWorldAndPlayerState(world, { inventory: new Map([[2, 20], [932, 1]]), gems: 41 });
    const raw = world.toJSON(); raw.weatherID = sunny ? 0 : 41; raw.schema = schema;
    if (schema === 3) { delete raw.droppedObjects; delete raw.lastDroppedObjectUID; }
    if (pending) {
      const player = JSON.parse(readFileSync(join(dataDirectory, "player.json"), "utf8"));
      player.inventory = [[2, 19], [932, 2]]; player.gems = 123;
      writeFileSync(store.transactionJournalPath(), JSON.stringify({ schema: 1,
        transactionID: "12345678-1234-4123-8123-123456789abc", world: { name: world.name, value: raw }, player }));
    } else writeFileSync(store.worldPath(world.name), JSON.stringify(raw));
    let c = await connect(); const inventory = inventoryEntries(await c.waitInventory(0));
    await c.waitVariant("OnSetCurrentWeather", 0, v => v[1] === (sunny ? 4 : 0));
    const restored = new LocalSandboxStore(dataDirectory, { itemLookup });
    assert.equal(restored.loadWorld("HEADLESS").weatherID, sunny ? 4 : 0);
    assert.equal(restored.loadWorld("HEADLESS").weatherSourceIndex, sunny ? 82 : null);
    assert.equal(inventory.get(2), pending ? 19 : 20); assert.equal(inventory.get(932), pending ? 2 : 1);
    assert.equal(restored.loadPlayerState().gems, pending ? 123 : 41);
    for (const [command, id] of [["sunny", 4], ["default", 0], ["night", 2], ["41", 0]]) {
      const mark = c.received.length; c.chat(`/weather ${command}`);
      await c.waitVariant("OnSetCurrentWeather", mark, v => v[1] === id);
    }
    await stopServer(); c = await connect();
    await c.waitVariant("OnSetCurrentWeather", 0, v => v[1] === 0);
    assert.deepEqual(inventoryEntries(await c.waitInventory(0)), inventory);
  }
  await stopServer();
  checks.push("default weather emits client ID 0 and Sunny emits 4; legacy clear and active Sunny schema-3/4 saves and pending inventory journals migrate before login, preserve balances, accept weather command aliases and survive restart");
}

function runNativeLifecycleChecks() {
  const retained = []; // Prove close releases sockets even while wrappers remain reachable.
  for (const asClient of [false, true]) {
    const create = port => new Host("127.0.0.1", port, 2, 2, asClient, false);
    let host = create(0), port = host.port;
    try {
      assert.throws(() => create(port), /Failed to bind ENet socket/);
      assert.ok(host.port > 0); // A bind error must leave the running host intact.
      assert.throws(() => host.connect("invalid", port), /Invalid ENet address/);
      assert.equal(host.connect("127.0.0.1", port), true);
      const peer = host.getPeer(0);
      host.setEmitter(() => {}); host.setEmitter(() => {});
      host.close(); host.close();
      const operations = [
        ...["ipAddress", "port", "peerLimit", "channelLimit", "mtu"].map(key => () => host[key]),
        () => host.connect("127.0.0.1", port), () => host.connect("invalid", port), () => host.getPeer(0),
        () => host.checkEvents(), () => host.peerCount(), () => host.now(),
        () => host.send(0, Buffer.alloc(4), 0), () => host.flush(),
        () => host.broadcast(Buffer.alloc(4), 0), () => host.setChannelLimit(2),
        () => host.setBandwidthLimit(null, null), () => host.getBandwidthLimit(),
        () => host.setMtu(1400), () => host.setEmitter(() => {}), () => host.service(),
        () => peer.ping(host), () => peer.send(host, 0, Buffer.alloc(4)),
        () => peer.disconnect(host, 0), () => peer.disconnectNow(host, 0),
        () => peer.disconnectLater(host, 0), () => peer.reset(host),
        () => peer.setTimeout(host, 0, 0, 0), () => peer.setPingInterval(host, 500),
        () => peer.setThrottle(host, 1000, 2, 2), () => peer.setMtu(host, 1400),
      ];
      for (const operation of operations) assert.throws(operation, /ENet host is closed/);
      retained.push(host);
      for (let i = 0; i < 100; i++) {
        host = create(port); host.setEmitter(() => {});
        assert.equal(host.port, port); host.close(); retained.push(host);
      }
    } finally { host.close(); }
  }
  assert.throws(() => new Host("invalid", 0, 2, 2, false, false), /Invalid ENet address/);
  assert.throws(() => new Host("127.0.0.1", 0, 0, 2, false, false), /Failed to create ENet host/);
  checks.push("native hosts close idempotently, release occupied ports for 200 immediate rebinds with retained wrappers, reject every host/peer operation after close, and surface bind/address/settings errors without process abort");
}

async function runNativePortChecks() {
  runNativeLifecycleChecks();
  for (const enetPort of [65534, 65535]) {
    await stopServer();
    const c = await connect({ enetPort }); await c.waitInventory(0);
    let mark = c.received.length; c.chat("/item 2 5");
    assert.equal(inventoryEntries(await c.waitInventory(mark)).get(2), 5);
    mark = c.received.length; c.chat("/events");
    await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Use /event"));
    await stopServer();
  }
  checks.push("patched native new-header transport completes authenticated login, fragmented world transfer, inventory and reliable request/reply on ports 65534 and 65535");
}

async function runProbeLoggingChecks() {
  const path = join(dataDirectory, "player.json");
  const before = existsSync(path) ? readFileSync(path, "utf8") : null;
  const c = await connect({ autoLogin: false, probe: true });
  c.send(TankPacket.from({ type: 3, info: 242, xPunch: 3, yPunch: 2 }));
  c.send(TextPacket.from(3, "action|join_request\nname|PROBEWORLD"));
  await until(() => logs.includes("game packet subtype=3") && logs.includes("name|PROBEWORLD"), "probe logs without login");
  assert.equal(c.received.some(p => p.readUInt32LE(0) === 4), false);
  assert.equal(existsSync(path) ? readFileSync(path, "utf8") : null, before);
  await stopServer();
  checks.push("probe mode logs native game and text packets without login while creating no avatar and leaving player state unchanged");
}

async function runWorldChatChecks() {
  const registry = new LocalIdentityRegistry(dataDirectory);
  const ids = ["offline-headless", "ChatPeer", "ChatElsewhere"].map(name => registry.resolve(name).identity.userID);
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  const previousPresentation = ids.map(id => ({ titles: fresh(id).loadTitlePreferences(), effects: fresh(id).loadTemporaryEffects() }));
  for (const [index, id] of ids.entries()) {
    fresh(id).savePlayerState(new Map([[18, 1], [32, 1], [676, 1]]), {},
      { feedbackSounds: false }, null, { displayName: ["Alice", "Bob", "Carol"][index] }, undefined, undefined, null);
    fresh(id).saveTitlePreferences(createTitlePreferences());
    fresh(id).saveTemporaryEffects(new Map());
  }
  const chatWorld = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
  Object.assign(chatWorld.tileAt(30, 0), { fg: 242,
    extra: createWorldLockExtra({ ownerUserID: ids[0], accessIDs: [ids[1]] }) });
  fresh(ids[0]).saveWorld(chatWorld);
  const a = await connect();
  const b = await connect({ serverPorts: a.ports, localName: "ChatPeer" });
  const elsewhere = await connect({ serverPorts: a.ports, localName: "ChatElsewhere", worldName: "CHATOTHER" });
  const clients = [a, b, elsewhere];
  const ownID = async c => Number(/netID\|(\d+)/u.exec(variantValues(await c.waitVariant("OnSpawn", 0, v => v[1].includes("type|local")))[1])[1]);
  const actorID = await ownID(a), peerID = await ownID(b);
  const fence = async c => {
    const mark = c.received.length; c.chat("/events");
    await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Use /event"));
  };
  const chatPackets = (c, mark) => c.received.slice(mark).map(variantValues).filter(v =>
    v[0] === "OnTalkBubble" || (v[0] === "OnConsoleMessage" && v[1].includes("_CT:[W]_")));
  const before = ids.map(id => fresh(id).loadPlayerState());
  {
    const marks=clients.map(c=>c.received.length);a.chat("/stats");
    const stats=variantValues(await a.waitVariant("OnConsoleMessage",marks[0],v=>v[1].startsWith("Local server uptime:")))[1];
    assert.match(stats,/Players online: 3\nWorlds active: 2$/);
    for(const [index,c] of clients.entries()){await fence(c);if(index>0)assert.equal(c.received.slice(marks[index]).some(p=>variantValues(p)[0]==="OnConsoleMessage"&&variantValues(p)[1].startsWith("Local server uptime:")),false);}
  }

  for (const action of ["looks around suspiciously", "a".repeat(120)]) {
    const marks=clients.map(c=>c.received.length);a.chat(`/me ${action}`);
    for(const [index,c] of [a,b].entries()) {
      assert.deepEqual(variantValues(await c.waitVariant("OnTalkBubble",marks[index])),["OnTalkBubble",actorID,`player_chat= \`6<\`\`\`0\`2Alice\`\` \`#${action}\`\`\`6>\`\``,0]);
      assert.deepEqual(variantValues(await c.waitVariant("OnConsoleMessage",marks[index],v=>v[1].includes("_CT:[W]_"))),["OnConsoleMessage",`CP:0_PL:0_OID:__CT:[W]_ \`6<\`\`\`2Alice\`\` \`#${action}\`\`\`6>\`\``]);
      await fence(c);assert.equal(chatPackets(c,marks[index]).length,2);
    }
    await fence(elsewhere);assert.equal(chatPackets(elsewhere,marks[2]).length,0);
  }
  {
    const marks=clients.map(c=>c.received.length);
    for(const message of ["/me", "/me "+"a".repeat(121), "/me waves 🌱", "/me {"])a.chat(message);
    await a.waitVariant("OnConsoleMessage",marks[0],v=>v[1].includes("role playing"));
    for(const [index,c] of clients.entries()){await fence(c);assert.equal(chatPackets(c,marks[index]).length,0);}
  }

  for (const [sender, name, id, text] of [[a, "Alice", actorID, "Olá 世界 🌱"], [b, "Bob", peerID, "Hello Alice"]]) {
    const marks = clients.map(c => c.received.length);
    sender.chat(`  ${text}  `);
    for (const c of [a, b]) {
      const start = marks[clients.indexOf(c)];
      const bubble = variantValues(await c.waitVariant("OnTalkBubble", start));
      assert.deepEqual(bubble, ["OnTalkBubble", id, `CP:0_PL:0_OID:_player_chat=${text}`]);
      const line = variantValues(await c.waitVariant("OnConsoleMessage", start, v => v[1].includes("_CT:[W]_")));
      assert.equal(line[1], `CP:0_PL:0_OID:_CT:[W]_ \`6<${sender === a ? "`2" : "`^"}${name}\`\`>\`\` \`$${text}\`\``);
      await fence(c);
      assert.equal(chatPackets(c, start).length, 2);
    }
    await fence(elsewhere);
    assert.equal(chatPackets(elsewhere, marks[2]).length, 0);
  }
  let marks = clients.map(c => c.received.length);
  for (const text of ["   ", "/", "/123", "/unknownchatcommand", "/profile"]) a.chat(text);
  await a.waitVariant("OnDialogRequest", marks[0]);
  for (const c of clients) await fence(c);
  for (const [index, c] of clients.entries()) assert.equal(chatPackets(c, marks[index]).length, 0);
  assert.equal(b.received.slice(marks[1]).some(p => variantValues(p)[0] === "OnDialogRequest"), false);
  marks = clients.map(c => c.received.length);
  a.chat("🌱".repeat(257));
  const longBubble = variantValues(await b.waitVariant("OnTalkBubble", marks[1]));
  assert.equal(longBubble[2], `CP:0_PL:0_OID:_player_chat=${"🌱".repeat(256)}`);
  for (const c of clients) await fence(c);
  for (const [index, id] of ids.entries()) assert.deepEqual(fresh(id).loadPlayerState(), before[index]);

  const checkPresentation = async (expectedName) => {
    const whoMarks = clients.map(c => c.received.length);
    b.chat("/who");
    const who = variantValues(await b.waitVariant("OnConsoleMessage", whoMarks[1], v => v[1].includes("Who's in")));
    assert.ok(who[1].includes(expectedName)); assert.ok(who[1].includes("HEADLESS"));
    assert.doesNotMatch(who[1], /Carol|CHATOTHER/);
    assert.deepEqual(variantValues(await b.waitVariant("OnTalkBubble", whoMarks[1])), ["OnTalkBubble", actorID, expectedName, 1, 1]);
    for (const client of clients) await fence(client);
    for (const index of [0, 2]) assert.equal(clients[index].received.slice(whoMarks[index]).some(p => {
      const v = variantValues(p); return v[0] === "OnTalkBubble" || v[0] === "OnConsoleMessage" && v[1].includes("Who's in");
    }), false);
    const statusMarks=clients.map(c=>c.received.length);a.chat("/status");
    const status=variantValues(await a.waitVariant("OnConsoleMessage",statusMarks[0],v=>v[1].includes("'s Status:")))[1];
    assert.ok(status.includes(expectedName));assert.match(status,/Current world: HEADLESS \(\d+, \d+\) \(2 people\)/);assert.match(status,/Backpack slots: 500/);assert.match(status,/Last visited: HEADLESS/);
    for(const [index,client] of clients.entries()){await fence(client);if(index>0)assert.equal(client.received.slice(statusMarks[index]).some(p=>variantValues(p)[0]==="OnConsoleMessage"&&variantValues(p)[1].includes("'s Status:")),false);}
    let mark = b.received.length;
    a.chat("Name presentation 🌱");
    const line = variantValues(await b.waitVariant("OnConsoleMessage", mark, v => v[1].includes("_CT:[W]_")))[1];
    assert.equal(line, `CP:0_PL:0_OID:_CT:[W]_ \`6<${expectedName}>\`\` \`$Name presentation 🌱\`\``);
    mark = b.received.length; b.send(TextPacket.from(2, `action|wrench\nnetid|${actorID}`));
    const menu = variantValues(await b.waitVariant("OnDialogRequest", mark, v => v[1].includes("end_dialog|popup")))[1];
    assert.ok(menu.includes(expectedName));
    mark = b.received.length;
    b.send(TextPacket.from(2, `action|dialog_return\ndialog_name|popup\nnetID|${actorID}\nbuttonClicked|show_clothes`));
    const clothes = variantValues(await b.waitVariant("OnDialogRequest", mark, v => v[1].includes("end_dialog|worn_clothes")))[1];
    assert.ok(clothes.includes(expectedName));
  };
  let nameMark = b.received.length;
  const selectedTitles = createTitlePreferences({ doctor: true, legendary: true });
  a.send(TextPacket.from(2, `action|dialog_return\ndialog_name|sandbox_titles\nbuttonClicked|Save\n${Object.entries(selectedTitles).map(([key, value]) => `title_${key}|${value ? 1 : 0}`).join("\n")}`));
  await b.waitVariant("OnNameChanged", nameMark, v => v[1] === "`4Dr. Alice of Legend``");
  await checkPresentation("`4Dr. Alice of Legend``");
  nameMark = b.received.length;
  a.send(TextPacket.from(2, "action|dialog_return\ndialog_name|sandbox_profile\nbuttonClicked|Save\nprofile_name|Alice Renamed\nprofile_level|17\nprofile_skin|0xff224466"));
  await b.waitVariant("OnNameChanged", nameMark, v => v[1] === "`4Dr. Alice Renamed of Legend``");
  await checkPresentation("`4Dr. Alice Renamed of Legend``");
  nameMark = b.received.length;
  a.send(TankPacket.from({ type: 10, info: 676 }));
  await b.waitVariant("OnNameChanged", nameMark, v => v[1] === "`2Alice Renamed``");
  await checkPresentation("`2Alice Renamed``");
  assert.deepEqual(fresh(ids[0]).loadTitlePreferences(), selectedTitles);
  nameMark = a.received.length; b.chat("/unaccess");
  await a.waitVariant("OnNameChanged", nameMark, v => v[1] === "`wBob``");
  nameMark = a.received.length; b.chat("No longer an admin");
  const guestLine = variantValues(await a.waitVariant("OnConsoleMessage", nameMark, v => v[1].includes("_CT:[W]_")))[1];
  assert.ok(guestLine.includes("`6<`wBob``>"));
  // Leaving a world removes both send and receive privileges for its chat.
  let mark = a.received.length;
  b.send(TextPacket.from(3, "action|quit_to_exit"));
  await a.waitVariant("OnRemove", mark);
  marks = clients.map(c => c.received.length);
  b.chat("/stats");await b.waitVariant("OnConsoleMessage",marks[1],v=>v[1].includes("Players online: 3\nWorlds active: 2"));
  b.chat("/status");await b.waitVariant("OnConsoleMessage",marks[1],v=>v[1].includes("Current world: World selector (0 people)"));
  b.chat("lobby must not speak"); b.chat("/me looks around"); await fence(b);
  a.chat("only Alice remains");
  await a.waitVariant("OnTalkBubble", marks[0]);
  for (const c of clients) await fence(c);
  assert.equal(chatPackets(a, marks[0]).length, 2);
  assert.equal(chatPackets(b, marks[1]).length, 0);
  assert.equal(chatPackets(elsewhere, marks[2]).length, 0);
  marks = clients.map(c => c.received.length);
  b.chat("/who"); await b.waitVariant("OnConsoleMessage", marks[1], v => v[1].includes("Enter a world"));
  a.chat("/who");
  const solo = variantValues(await a.waitVariant("OnConsoleMessage", marks[0], v => v[1].includes("Who's in")))[1];
  assert.ok(solo.includes("Alice Renamed")); assert.doesNotMatch(solo, /Bob|Carol/);
  for (const client of clients) await fence(client);
  for (const [index, client] of clients.entries()) assert.equal(client.received.slice(marks[index]).some(p => variantValues(p)[0] === "OnTalkBubble"), false);
  for (const [index, id] of ids.entries()) if (index > 0) assert.deepEqual(fresh(id).loadPlayerState(), before[index]);
  await stopServer();
  for (const [index, id] of ids.entries()) {
    fresh(id).saveTitlePreferences(previousPresentation[index].titles);
    fresh(id).saveTemporaryEffects(previousPresentation[index].effects);
  }
  checks.push("world chat broadcasts one native speech bubble and console line to same-world players, preserves UTF-8 and avatar attribution, bounds code points, keeps commands private and excludes other worlds/lobby; chat, Wrench and private /who listings follow owner/admin access, titles, rename and Doctor Repulsion without changing selected titles; /who labels only current-world peers to its requester and handles solo worlds and lobby rejection");
}

async function runActivityCheckpointChecks() {
  const registry=new LocalIdentityRegistry(dataDirectory),names=["offline-headless","CheckpointActivity"],ids=names.map(name=>registry.resolve(name).identity.userID);
  const paths=ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}).playerPath("player-activity.json"));
  for(const path of paths)if(existsSync(path))rmSync(path);
  const began=Date.now();let a=await connect();await a.waitInventory(0);const b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);
  let mark=b.received.length;b.send(TextPacket.from(2,"action|quit_to_exit"));await b.waitVariant("OnRequestWorldSelectMenu",mark);
  const read=index=>JSON.parse(readFileSync(paths[index],"utf8"));
  await until(()=>read(0).totalMs>0&&read(1).totalMs>0,"real sixty-second connected/lobby activity checkpoint",75000);
  const snapshots=paths.map((_,index)=>read(index));
  for(const value of snapshots){assert.ok(value.totalMs>=45000);assert.ok(value.totalMs<=Date.now()-began+5000);}
  // Disconnect must save total session elapsed, not add the checkpoint twice.
  a.disconnect();await until(()=>read(0).totalMs>snapshots[0].totalMs,"final elapsed activity save");
  const final=read(0);assert.ok(final.totalMs<=Date.now()-began+5000);a.close();
  await stopServer();
  a=await connect();await a.waitInventory(0);assert.equal(read(0).totalMs,final.totalMs);assert.equal(read(0).trackingSince,final.trackingSince);await stopServer();
  checks.push("real sixty-second activity timer saves world and lobby sessions; disconnect avoids double-counting the checkpoint; restart retains the last saved total and tracking date");
}

async function runEmoteAliasChecks() {
  const registry=new LocalIdentityRegistry(dataDirectory),names=['offline-headless','EmotePeer','EmoteElsewhere'],ids=names.map(n=>registry.resolve(n).identity.userID);
  const social=new LocalFriendshipStore(dataDirectory);social.change(ids[0],ids[1],'add');assert.equal(social.change(ids[1],ids[0],'settings',{mute:false,blockTrade:false}).accepted,true);
  const a=await connect();await a.waitInventory(0);const b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);const other=await connect({serverPorts:a.ports,localName:names[2],worldName:'EMOTEOTHER'});await other.waitInventory(0);
  const clients=[a,b,other],avatar=Number(/netID\|(\d+)/.exec(variantValues(a.received.find(p=>{const v=variantValues(p);return v[0]==='OnSpawn'&&v[1].includes('type|local');}))[1])[1]);
  const before=ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}).loadPlayerState());
  const fence=async c=>{const mark=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Use /event'));};
  const emote=p=>['OnAction','OnTalkBubble'].includes(variantValues(p)[0]);
  const aliases=[['fa','/fold'],['foldarms','/fold'],['facepalm','/fp'],['shrug','/idk'],['eyeroll','/rolleyes'],['stubborn','/fold'],['kiss','/love'],['laugh','/lol'],['cry',null]];
  for(const [command,action] of aliases){
    await delay(210);const marks=clients.map(c=>c.received.length);a.chat('/'+command);
    for(const [index,c] of [a,b].entries()){
      const kind=command==='cry'?'OnTalkBubble':'OnAction',packet=await c.waitVariant(kind,marks[index]);
      assert.deepEqual(variantValues(packet),command==='cry'?['OnTalkBubble',avatar,":'("]:['OnAction',action]);
      if(command!=='cry')assert.equal(packet.readInt32LE(8),avatar);
      await fence(c);assert.equal(c.received.slice(marks[index]).filter(emote).length,1);
    }
    await fence(other);assert.equal(other.received.slice(marks[2]).filter(emote).length,0);
  }
  assert.equal(social.change(ids[1],ids[0],'settings',{mute:true,blockTrade:false}).accepted,true);
  for(const [command] of aliases){
    await delay(210);const mark=b.received.length,own=a.received.length;a.chat('/'+command);await a.waitVariant(command==='cry'?'OnTalkBubble':'OnAction',own);await fence(b);assert.equal(b.received.slice(mark).filter(emote).length,0);
  }
  let mark=a.received.length;a.send(TextPacket.from(2,'action|quit_to_exit'));await a.waitVariant('OnRequestWorldSelectMenu',mark);const marks=clients.map(c=>c.received.length);await delay(210);for(const [command] of aliases)a.chat('/'+command);for(const [index,c] of clients.entries()){await fence(c);assert.equal(c.received.slice(marks[index]).filter(emote).length,0);}
  assert.deepEqual(ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}).loadPlayerState()),before);await stopServer();
  checks.push('emote aliases: eight aliases emit canonical actions, cry emits native tear bubble, same-world recipients and actor attribution, friend mute and lobby suppression for every alias, unchanged player saves');
}

async function runExperiencePotionChecks() {
  const fresh = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const original = fresh().loadPlayerState();
  fresh().saveWorld(LocalWorld.create('HEADLESS', 40, 24, { itemLookup }));
  const seed = (level, xp) => fresh().savePlayerState(new Map([[18, 1], [32, 1], [1488, 1]]), {},
    { feedbackSounds: false }, null, { level, displayName: 'PotionTester' }, 0, 0, { level, xp });
  seed(2, 299);
  let c = await connect(); await c.waitInventory(0);
  const observer = await connect({ serverPorts: c.ports, localName: 'PotionObserver' });
  await observer.waitInventory(0);
  const elsewhere = await connect({ serverPorts: c.ports, localName: 'PotionElsewhere', worldName: 'POTIONELSE' });
  await elsewhere.waitInventory(0);
  const clients = [c, observer, elsewhere], marks = clients.map(client => client.received.length);
  const activate = () => c.send(TankPacket.from({ type: 10, info: 1488 }));
  const fence = async client => {
    const mark = client.received.length; client.chat('/events');
    await client.waitVariant('OnConsoleMessage', mark, v => v[1].includes('Use /event'));
  };
  activate(); assert.equal(inventoryEntries(await c.waitInventory(marks[0])).has(1488), false);
  await c.waitVariant('OnTalkBubble', marks[0], v => v[2].includes('GULP!'));
  for (const [i, client] of [c, observer].entries()) {
    await client.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 17 && p.readInt32LE(24) === 2500,
      'last staggered level-up particle', marks[i]);
    const packets = client.received.slice(marks[i]);
    for (const name of ['OnTalkBubble', 'OnConsoleMessage']) {
      const levels = packets.filter(p => variantValues(p)[0] === name && variantValues(p).some(v => typeof v === 'string' && v.includes('is now level')));
      assert.equal(levels.length, 6);
      levels.forEach((p, index) => {
        assert.equal(p.readInt32LE(24), index * 500);
        assert.ok(variantValues(p).some(v => typeof v === 'string' && v.includes(`PotionTester`) && v.includes(`is now level ${index + 3}!`)));
      });
    }
    const particles = packets.filter(p => p.readUInt32LE(0) === 4 && p[4] === 17 && p.readFloatLE(40) === 46);
    assert.deepEqual(particles.map(p => p.readInt32LE(24)), [0, 500, 1000, 1500, 2000, 2500]);
  }
  await fence(elsewhere);
  assert.equal(elsewhere.received.slice(marks[2]).some(p => variantValues(p)[0] === 'OnTalkBubble' || p.readUInt32LE(0) === 4 && p[4] === 17), false);
  assert.deepEqual(fresh().loadPlayerState().progression, { level: 8, xp: 2749 });
  const before = fresh().loadPlayerState(); activate(); await fence(c);
  assert.deepEqual(fresh().loadPlayerState(), before);
  await stopServer(); c = await connect(); await c.waitInventory(0);
  assert.deepEqual(fresh().loadPlayerState(), before); await stopServer();

  // A Guardian rejects the activation before either debit or award.
  seed(2, 299);
  const guarded = fresh().loadWorld('HEADLESS');
  Object.assign(guarded.tileAt(6, 0), { fg: 3616, flags: 0x40 }); fresh().saveWorld(guarded);
  c = await connect(); await c.waitInventory(0);
  let mark = c.received.length; activate();
  await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes("Can't use consumables"));
  c.send(TankPacket.from({ type: 0, xPos: 320, yPos: 64 })); await fence(c);
  mark = c.received.length; c.tile(1488, 10, 2);
  await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes("Can't use consumables"));
  assert.equal(fresh().loadPlayerState().inventory.get(1488), 1);
  assert.deepEqual(fresh().loadPlayerState().progression, { level: 2, xp: 299 });
  await stopServer(); guarded.tileAt(6, 0).flags = 0; fresh().saveWorld(guarded);

  c = await connect(); await c.waitInventory(0);
  await fence(c);
  const blocked = fresh().playerPath('player.json') + '.tmp'; mkdirSync(blocked);
  mark = c.received.length; activate();
  await until(() => child?.exitCode !== null, 'interrupted Experience Potion save');
  assert.equal(child.exitCode, 1);
  assert.equal(c.received.slice(mark).some(p =>
    p.readUInt32LE(0) === 4 && [9, 17].includes(p[4]) ||
    variantValues(p)[0] === 'OnSetClothing' ||
    variantValues(p).some(v => typeof v === 'string' && /GULP!|is now level/.test(v))), false);
  await stopServer(); rmSync(blocked, { recursive: true });
  c = await connect(); await c.waitInventory(0);
  assert.equal(fresh().loadPlayerState().inventory.has(1488), false);
  assert.deepEqual(fresh().loadPlayerState().progression, { level: 8, xp: 2749 });
  await stopServer(); c = await connect(); await c.waitInventory(0);
  assert.deepEqual(fresh().loadPlayerState().progression, { level: 8, xp: 2749 }); await stopServer();

  seed(125, 0); c = await connect(); await c.waitInventory(0);
  mark = c.received.length; activate(); await c.waitVariant('OnTalkBubble', mark, v => v[2].includes('GULP!'));
  assert.equal(fresh().loadPlayerState().inventory.has(1488), false);
  assert.deepEqual(fresh().loadPlayerState().progression, { level: 125, xp: 0 });
  assert.equal(c.received.slice(mark).some(p => p.readUInt32LE(0) === 4 && p[4] === 17), false);
  await stopServer();
  // Direct use targets the requesting avatar, never the packet's claimed ID.
  seed(2, 299); c = await connect(); await c.waitInventory(0);
  const target = await connect({ serverPorts: c.ports, localName: 'PotionTarget' });
  await target.waitInventory(0);
  c.send(TankPacket.from({ type: 0, xPos: 320, yPos: 64 }));
  target.send(TankPacket.from({ type: 0, xPos: 384, yPos: 64 }));
  await fence(c); await fence(target);
  const unchanged = fresh().loadPlayerState();
  for (const x of [11, 12]) {
    mark = c.received.length; c.tile(1488, x, 2);
    await c.waitVariant('OnConsoleMessage', mark, v => v[1].includes('only be used on yourself'));
    assert.deepEqual(fresh().loadPlayerState(), unchanged);
  }
  mark = c.received.length;
  c.send(TankPacket.from({ type: 3, info: 1488, netID: 999, xPunch: 10, yPunch: 2 }));
  await c.waitInventory(mark); await c.waitTile(mark, 10, 2);
  assert.equal(fresh().loadPlayerState().inventory.has(1488), false);
  assert.deepEqual(fresh().loadPlayerState().progression, { level: 8, xp: 2749 });
  const targetID = new LocalIdentityRegistry(dataDirectory).resolve('PotionTarget').identity.userID;
  assert.equal(new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: targetID }).loadPlayerState().progression, null);
  c.tile(1488, 10, 2); await fence(c);
  assert.deepEqual(fresh().loadPlayerState().progression, { level: 8, xp: 2749 });
  await stopServer(); c = await connect(); await c.waitInventory(0);
  assert.deepEqual(fresh().loadPlayerState().progression, { level: 8, xp: 2749 });
  await stopServer();
  fresh().savePlayerState(original.inventory, original.clothing, original.controls, original.respawn,
    original.profile, original.gems, original.firesExtinguished, original.progression);
  checks.push('Experience Potion: 10000 XP/debit, six staggered level-up notices and particles in the same world, exhaustion and Guardian rejection, restart, interrupted-save recovery exactly once, capped consumption, direct self-targeting and air/other-avatar rejection');
}

async function runPlayerPullChecks() {
  const registry=new LocalIdentityRegistry(dataDirectory),names=['offline-headless','PullGuest','PullElsewhere'];
  const ids=names.map(name=>registry.resolve(name).identity.userID);
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  Object.assign(world.tileAt(3,0),{fg:242,extra:createWorldLockExtra({ownerUserID:ids[0]})});fresh().saveWorld(world);
  let a,b,other;
  const fence=async c=>{const mark=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Use /event'));};
  const connectAll=async()=>{a=await connect();await a.waitInventory(0);b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);other=await connect({serverPorts:a.ports,localName:names[2],worldName:'PULLELSE'});await other.waitInventory(0);};
  const position=async()=>{a.send(TankPacket.from({type:0,xPos:320,yPos:64}));b.send(TankPacket.from({type:0,xPos:640,yPos:64}));await fence(a);await fence(b);};
  const avatar=c=>Number(/netID\|(\d+)/.exec(variantValues(c.received.find(p=>variantValues(p)[0]==='OnSpawn'&&variantValues(p)[1].includes('type|local')))[1])[1]);
  const menu=async()=>{const mark=a.received.length;a.send(TextPacket.from(2,`action|wrench
netid|${avatar(b)}`));return variantValues(await a.waitVariant('OnDialogRequest',mark,v=>v[1].includes('end_dialog|popup')))[1];};
  const click=()=>a.send(TextPacket.from(2,`action|dialog_return
dialog_name|popup
netID|${avatar(b)}
buttonClicked|Pull`));
  await connectAll();await position();
  const before=ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}).loadPlayerState());
  assert.match(await menu(),/add_button\|Pull\|/);
  let marks=[a,b,other].map(c=>c.received.length);a.chat('/pull PullGuest');
  assert.deepEqual(variantValues(await b.waitVariant('OnSetPos',marks[1]))[1],[320,64]);
  await b.waitVariant('OnTextOverlay',marks[1],v=>v[1].includes('pulled by'));
  await a.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===0&&p.readInt32LE(8)===avatar(b)&&p.readFloatLE(28)===320,'pulled avatar movement',marks[0]);
  await fence(other);assert.equal(other.received.slice(marks[2]).some(p=>variantValues(p)[0]==='OnSetPos'||variantValues(p)[0]==='OnTextOverlay'),false);
  let mark=a.received.length;click();await a.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('expired'));
  await position();await menu();marks=[a,b].map(c=>c.received.length);click();await b.waitVariant('OnSetPos',marks[1]);
  mark=b.received.length;b.chat('/pull offline-headless');await b.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('area you control'));
  // Pulling a trader cancels the exchange before moving the target.
  await position();mark=a.received.length;a.chat('/trade PullGuest');await a.waitVariant('OnStartTrade',mark);
  mark=b.received.length;b.chat('/trade offline-headless');await b.waitVariant('OnStartTrade',mark);
  marks=[a,b].map(c=>c.received.length);a.chat('/pull PullGuest');
  await a.waitVariant('OnForceTradeEnd',marks[0]);await b.waitVariant('OnForceTradeEnd',marks[1]);await b.waitVariant('OnSetPos',marks[1]);
  assert.deepEqual(ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}).loadPlayerState()),before);
  await stopServer();
  const area=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  Object.assign(area.tileAt(3,0),{fg:202,extra:createWorldLockExtra({ownerUserID:ids[2],accessIDs:[ids[0]]})});
  Object.assign(area.tileAt(20,2),{fg:2,parent:3});fresh().saveWorld(area);
  await connectAll();await position();assert.match(await menu(),/add_button\|Pull\|/);
  b.send(TankPacket.from({type:0,xPos:672,yPos:64}));await fence(b);mark=a.received.length;const targetMark=b.received.length;click();
  await a.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('area you control'));await fence(b);
  assert.equal(b.received.slice(targetMark).some(p=>variantValues(p)[0]==='OnSetPos'),false);
  await position();await menu();mark=a.received.length;a.chat('/unaccess');await a.waitVariant('OnConsoleMessage',mark,v=>/access/i.test(v[1]));
  mark=a.received.length;click();await a.waitVariant('OnConsoleMessage',mark,v=>/area you control|expired/.test(v[1]));
  assert.doesNotMatch(await menu(),/add_button\|Pull\|/);
  await stopServer();
  checks.push('Pull command and Wrench: owner movement, native position/broadcast/overlay, stale menu rejection, trade cancellation, unchanged saves, area-target movement and access revocation checked at submission, other-world exclusion');
}

async function runKickAllChecks() {
  const registry=new LocalIdentityRegistry(dataDirectory),names=['offline-headless','KickAllAdmin','KickAllGuest'];
  const ids=names.map(name=>registry.resolve(name).identity.userID);
  const store=new LocalSandboxStore(dataDirectory,{itemLookup}),world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  Object.assign(world.tileAt(3,0),{fg:242,extra:createWorldLockExtra({ownerUserID:ids[0],accessIDs:[ids[1]]})});store.saveWorld(world);
  const cancelWorld=LocalWorld.create('KICKCANCEL',40,24,{itemLookup});Object.assign(cancelWorld.tileAt(3,0),{fg:242,extra:createWorldLockExtra({ownerUserID:ids[0]})});store.saveWorld(cancelWorld);
  const owner=await connect();await owner.waitInventory(0);
  const admin=await connect({serverPorts:owner.ports,localName:names[1]});await admin.waitInventory(0);
  const guest=await connect({serverPorts:owner.ports,localName:names[2]});await guest.waitInventory(0);
  const all=[owner,admin,guest];
  for(const c of all){const m=c.received.length;c.send(TankPacket.from({type:0,xPos:640,yPos:64}));c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));}
  const before=ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}).loadPlayerState());
  let mark=guest.received.length;guest.chat('/kickall');await guest.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('World Lock access'));
  const marks=all.map(c=>c.received.length),started=performance.now();owner.chat('/kickall');
  await guest.waitVariant('OnConsoleMessage',marks[2],v=>v[1].includes('in 5 seconds'));
  admin.chat('/kickall');await admin.waitVariant('OnConsoleMessage',marks[1],v=>v[1].includes('recharging'));
  await delay(500);assert.equal(guest.received.slice(marks[2]).some(p=>variantValues(p)[0]==='OnSetPos'),false);
  const pos=variantValues(await guest.waitVariant('OnSetPos',marks[2]))[1],arrival=findDoorArrival(world);
  assert.ok(performance.now()-started>=4900);assert.deepEqual(pos,[arrival.x*32,arrival.y*32]);
  for(const [i,c] of all.entries()){mark=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Use /event'));if(i<2)assert.equal(c.received.slice(marks[i]).some(p=>variantValues(p)[0]==='OnSetPos'),false);}
  assert.deepEqual(ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}).loadPlayerState()),before);
  for(const c of [owner,guest]){mark=c.received.length;c.chat('/world KICKCANCEL');await c.waitVariant('OnSpawn',mark,v=>v[1].includes('type|local'));}
  mark=guest.received.length;owner.chat('/kickall');await guest.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('in 5 seconds'));
  const cancelMark=guest.received.length;mark=owner.received.length;owner.chat('/world HEADLESS');await owner.waitVariant('OnSpawn',mark,v=>v[1].includes('type|local'));
  await delay(5250);mark=guest.received.length;guest.chat('/events');await guest.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Use /event'));
  assert.equal(guest.received.slice(cancelMark).some(p=>variantValues(p)[0]==='OnSetPos'),false);
  await stopServer();
  checks.push('Kickall: real five-second delay, shared admin cooldown, owner/admin exclusions, guest Main Door respawn, requester travel cancels delayed action, and unchanged player saves');
}

async function runWorldBanChecks() {
  const registry=new LocalIdentityRegistry(dataDirectory),names=['offline-headless','BanGuest'];
  const ids=names.map(name=>registry.resolve(name).identity.userID);
  const store=new LocalSandboxStore(dataDirectory,{itemLookup});
  for(const name of ['HEADLESS','BANOTHER']) {
    const world=LocalWorld.create(name,40,24,{itemLookup});
    Object.assign(world.tileAt(3,0),{fg:242,extra:createWorldLockExtra({ownerUserID:ids[0]})});
    if(name==='BANOTHER'){applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(12),{world});Object.assign(world.tileAt(2,0).extra,{destination:'HEADLESS',flags:0});}
    store.saveWorld(world);
  }
  let owner=await connect();await owner.waitInventory(0);
  let guest=await connect({serverPorts:owner.ports,localName:names[1]});await guest.waitInventory(0);
  const playerStore=new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID:ids[1]});
  const before=playerStore.loadPlayerState();
  let mark=guest.received.length;guest.chat('/sethome');await guest.waitVariant('OnTalkBubble',mark,v=>v[2].includes('set as'));
  mark=guest.received.length;guest.chat('/ban offline-headless');await guest.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('World Lock access'));
  mark=owner.received.length;owner.chat('/trade BanGuest');await owner.waitVariant('OnStartTrade',mark);
  mark=guest.received.length;guest.chat('/trade offline-headless');await guest.waitVariant('OnStartTrade',mark);
  mark=guest.received.length;owner.chat('/ban BanGuest');await guest.waitVariant('OnForceTradeEnd',mark);
  await guest.waitVariant('OnRequestWorldSelectMenu',mark);
  assert.deepEqual(playerStore.loadPlayerState(),before);
  mark=guest.received.length;guest.chat('/world HEADLESS');await guest.waitVariant('OnFailedToEnterWorld',mark);
  assert.equal(guest.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===4),false);
  mark=guest.received.length;guest.chat('/world BANOTHER');await guest.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===4,'other-world entry',mark);
  mark=guest.received.length;guest.chat('/home');await guest.waitVariant('OnFailedToEnterWorld',mark);
  mark=guest.received.length;guest.chat('/world BANOTHER');await guest.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===4,'return for banned door',mark);
  mark=guest.received.length;guest.send(TankPacket.from({type:0,xPos:64,yPos:0}));guest.chat('/events');
  await guest.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Use /event'));
  mark=guest.received.length;guest.send(TankPacket.from({type:7,xPunch:2,yPunch:0}));
  await guest.waitVariant('OnFailedToEnterWorld',mark);
  await guest.waitVariant('OnSetFreezeState',mark,v=>v[1]===0);
  await guest.waitVariant('OnRequestWorldSelectMenu',mark);
  guest.chat('/events');await guest.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Use /event'));
  assert.equal(guest.received.slice(mark).some(p=>variantValues(p)[0]==='OnPlayPositioned'),false);
  assert.equal(guest.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===4),false);
  await stopServer();
  owner=await connect();await owner.waitInventory(0);
  guest=await connect({serverPorts:owner.ports,localName:names[1],worldName:'BANOTHER'});await guest.waitInventory(0);
  mark=guest.received.length;guest.chat('/world HEADLESS');await guest.waitVariant('OnFailedToEnterWorld',mark);
  mark=owner.received.length;owner.chat('/uban');await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Removed 1 world ban'));
  mark=guest.received.length;guest.chat('/world HEADLESS');await guest.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===4,'entry after unban',mark);
  const guestAvatar=Number(/netID\|(\d+)/.exec(variantValues(guest.received.find(p=>variantValues(p)[0]==='OnSpawn'&&variantValues(p)[1].includes('type|local')))[1])[1]);
  mark=owner.received.length;owner.send(TextPacket.from(2,`action|wrench\nnetid|${guestAvatar}`));
  const dialog=variantValues(await owner.waitVariant('OnDialogRequest',mark,v=>v[1].includes('end_dialog|popup')))[1];
  assert.match(dialog,/add_button\|Ban\|/);
  const click=()=>owner.send(TextPacket.from(2,`action|dialog_return\ndialog_name|popup\nnetID|${guestAvatar}\nbuttonClicked|Ban`));
  mark=guest.received.length;click();await guest.waitVariant('OnRequestWorldSelectMenu',mark);
  mark=owner.received.length;click();await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('expired'));
  mark=owner.received.length;owner.chat('/uba');await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Removed 1 world ban'));

  assert.deepEqual(playerStore.loadPlayerState(),before);
  await stopServer();
  checks.push('World bans: command/Wrench, stale-menu rejection, authority checks, trade cancellation before ejection, blocked command/home/door entry without map or opening cue, door unfreeze, other-world access, account/restart persistence, unban aliases and unchanged player assets');
}

async function runPlayerKickChecks() {
  const registry=new LocalIdentityRegistry(dataDirectory),names=['offline-headless','KickGuest','KickElsewhere'];
  const ids=names.map(name=>registry.resolve(name).identity.userID);
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  Object.assign(world.tileAt(3,0),{fg:242,extra:createWorldLockExtra({ownerUserID:ids[0]})});world.tileAt(5,2).fg=410;fresh().saveWorld(world);
  const targetStore=new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID:ids[1]});
  const saved=targetStore.loadPlayerState();targetStore.savePlayerState(saved.inventory,saved.clothing,saved.controls,{worldName:'HEADLESS',x:5,y:2},saved.profile,saved.gems);
  const arrival=findDoorArrival(world),doorPosition=[arrival.x*32,arrival.y*32];
  let a,b,other;
  const fence=async c=>{const mark=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Use /event'));};
  const connectAll=async()=>{a=await connect();await a.waitInventory(0);b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);other=await connect({serverPorts:a.ports,localName:names[2],worldName:'PULLELSE'});await other.waitInventory(0);};
  const position=async()=>{a.send(TankPacket.from({type:0,xPos:320,yPos:64}));b.send(TankPacket.from({type:0,xPos:640,yPos:64}));await fence(a);await fence(b);};
  const avatar=c=>Number(/netID\|(\d+)/.exec(variantValues(c.received.find(p=>variantValues(p)[0]==='OnSpawn'&&variantValues(p)[1].includes('type|local')))[1])[1]);
  const menu=async()=>{const mark=a.received.length;a.send(TextPacket.from(2,`action|wrench
netid|${avatar(b)}`));return variantValues(await a.waitVariant('OnDialogRequest',mark,v=>v[1].includes('end_dialog|popup')))[1];};
  const click=()=>a.send(TextPacket.from(2,`action|dialog_return
dialog_name|popup
netID|${avatar(b)}
buttonClicked|Kick`));
  await connectAll();await position();
  const before=ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}).loadPlayerState());
  assert.match(await menu(),/add_button\|Kick\|/);
  let marks=[a,b,other].map(c=>c.received.length);a.chat('/kick KickGuest');
  assert.deepEqual(variantValues(await b.waitVariant('OnSetPos',marks[1]))[1],doorPosition);
  await b.waitVariant('OnKilled',marks[1]);
  await b.waitVariant('OnTextOverlay',marks[1],v=>v[1].includes('kicked by'));
  await a.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===0&&p.readInt32LE(8)===avatar(b)&&p.readFloatLE(28)===doorPosition[0],'kicked avatar movement',marks[0]);
  await fence(other);assert.equal(other.received.slice(marks[2]).some(p=>variantValues(p)[0]==='OnSetPos'||variantValues(p)[0]==='OnTextOverlay'),false);
  let mark=a.received.length;click();await a.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('expired'));
  await position();await menu();marks=[a,b].map(c=>c.received.length);click();await b.waitVariant('OnSetPos',marks[1]);
  mark=b.received.length;b.chat('/kick offline-headless');await b.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('area you control'));
  // Kicking a trader cancels the exchange before moving the target.
  await position();mark=a.received.length;a.chat('/trade KickGuest');await a.waitVariant('OnStartTrade',mark);
  mark=b.received.length;b.chat('/trade offline-headless');await b.waitVariant('OnStartTrade',mark);
  marks=[a,b].map(c=>c.received.length);a.chat('/kick KickGuest');
  await a.waitVariant('OnForceTradeEnd',marks[0]);await b.waitVariant('OnForceTradeEnd',marks[1]);await b.waitVariant('OnSetPos',marks[1]);
  assert.deepEqual(ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}).loadPlayerState()),before);
  mark=b.received.length;b.chat('/respawn');
  assert.deepEqual(variantValues(await b.waitVariant('OnSetPos',mark))[1],[160,64]);
  await stopServer();
  const area=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  Object.assign(area.tileAt(3,0),{fg:202,extra:createWorldLockExtra({ownerUserID:ids[2],accessIDs:[ids[0]]})});
  Object.assign(area.tileAt(20,2),{fg:2,parent:3});fresh().saveWorld(area);
  await connectAll();await position();assert.match(await menu(),/add_button\|Kick\|/);
  b.send(TankPacket.from({type:0,xPos:672,yPos:64}));await fence(b);mark=a.received.length;const targetMark=b.received.length;click();
  await a.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('area you control'));await fence(b);
  assert.equal(b.received.slice(targetMark).some(p=>variantValues(p)[0]==='OnSetPos'),false);
  await position();await menu();mark=a.received.length;a.chat('/unaccess');await a.waitVariant('OnConsoleMessage',mark,v=>/access/i.test(v[1]));
  mark=a.received.length;click();await a.waitVariant('OnConsoleMessage',mark,v=>/area you control|expired/.test(v[1]));
  assert.doesNotMatch(await menu(),/add_button\|Kick\|/);
  await stopServer();
  checks.push('Kick command and Wrench: owner movement, native position/broadcast/overlay, stale menu rejection, trade cancellation, checkpoint bypass and preservation, unchanged saves, area-target movement and access revocation checked at submission, other-world exclusion');
}

async function runOrdinaryFoodChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}),original=fresh().loadPlayerState();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  Object.assign(world.tileAt(6,0),{fg:3616,flags:0x40});fresh().saveWorld(world);
  fresh().savePlayerState(new Map([[18,1],[32,1],...ORDINARY_FOOD_IDS.map(id=>[id,2])]),{},{feedbackSounds:false},null,{level:2},0,0,{level:2,xp:299});
  let c=await connect();await c.waitInventory(0);
  for(const id of ORDINARY_FOOD_IDS){
    const mark=c.received.length;c.send(TankPacket.from({type:10,info:id}));
    await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes("Can't use consumables"));
    assert.equal(fresh().loadPlayerState().inventory.get(id),2);
  }
  assert.deepEqual(fresh().loadPlayerState().progression,{level:2,xp:299});await stopServer();
  world.tileAt(6,0).flags=0;fresh().saveWorld(world);
  c=await connect();await c.waitInventory(0);
  const recipient=await connect({serverPorts:c.ports,localName:'FoodRecipient'});await recipient.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:320,yPos:64}));recipient.send(TankPacket.from({type:0,xPos:384,yPos:64}));
  const fence=async client=>{const mark=client.received.length;client.chat('/events');await client.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Use /event'));};
  await fence(c);await fence(recipient);
  const targetID=new LocalIdentityRegistry(dataDirectory).resolve('FoodRecipient').identity.userID;
  const recipientStore=new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID:targetID}),recipientBefore=recipientStore.loadPlayerState();
  const spawn=variantValues(recipient.received.find(p=>variantValues(p)[0]==='OnSpawn'&&variantValues(p)[1].includes('type|local')))[1];
  const avatar=Number(/netID\|(\d+)/.exec(spawn)[1]);
  let uses=0;
  for(const id of ORDINARY_FOOD_IDS){
    let mark=c.received.length;c.tile(id,11,2);await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Must be used on a person'));
    assert.equal(fresh().loadPlayerState().inventory.get(id),2);
    mark=c.received.length;c.send(TankPacket.from({type:10,info:id}));
    assert.equal(inventoryEntries(await c.waitInventory(mark)).get(id),1);
    await c.waitVariant('OnTalkBubble',mark,v=>v[2]===':D`#YUM!``');uses++;
    const targetMark=recipient.received.length;mark=c.received.length;c.tile(id,12,2);
    assert.equal(inventoryEntries(await c.waitInventory(mark)).has(id),false);uses++;
    await recipient.waitVariant('OnTalkBubble',targetMark,v=>v[1]===avatar&&v[2]===':D`#YUM!``');
    const flying=await recipient.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===19&&p.readInt32LE(48)===id&&p.readInt32LE(12)===avatar,'ordinary food animation',targetMark);
    assert.equal(flying[7],5);assert.equal(flying.readInt32LE(12),avatar);assert.equal(flying.readInt32LE(52),1);
    const sound=await recipient.waitPacket(p=>variantValues(p)[0]==='OnPlayPositioned'&&variantValues(p)[1]==='audio/eat.wav'&&p.readInt32LE(8)===avatar,'recipient eating cue',targetMark);assert.equal(sound.readInt32LE(8),avatar);
    assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==='OnPlayPositioned'),false);
    assert.equal(recipient.received.slice(targetMark).some(p=>variantValues(p)[0]==='OnAction'),false);
    assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:uses-1});
    c.send(TankPacket.from({type:10,info:id}));await fence(c);
    assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:uses-1});
  }
  assert.deepEqual(recipientStore.loadPlayerState(),recipientBefore);
  let mark=c.received.length;c.chat('/item 868 1');await c.waitInventory(mark);await fence(c);
  const blocked=fresh().playerPath('player.json')+'.tmp';mkdirSync(blocked);mark=c.received.length;
  c.send(TankPacket.from({type:10,info:868}));await until(()=>child?.exitCode!==null,'ordinary food save failure');assert.equal(child.exitCode,1);
  assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&[9,19].includes(p[4])||variantValues(p).includes(':D`#YUM!``')),false);
  await stopServer();rmSync(blocked,{recursive:true});c=await connect();await c.waitInventory(0);
  assert.equal(fresh().loadPlayerState().inventory.has(868),false);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:uses});await stopServer();
  c=await connect();await c.waitInventory(0);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:uses});await stopServer();
  fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('eleven ordinary foods: owned activation and other-player feeding, Guardian/air/exhaustion rejection, giver XP/debit, recipient bubble/flight/eating cue, mute, no spurious love action, restart and exactly-once save recovery');
}

async function runConsumableXPChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}),original=fresh().loadPlayerState(),originalEffects=fresh().loadTemporaryEffects({nowMs:0});
  fresh().saveWorld(LocalWorld.create('HEADLESS',40,24,{itemLookup}));
  fresh().savePlayerState(new Map([[18,1],[32,1],[196,2]]),{},{feedbackSounds:false},null,{level:2},0,0,{level:2,xp:299});fresh().saveTemporaryEffects(new Map());
  let c=await connect();await c.waitInventory(0);
  const activate=()=>c.send(TankPacket.from({type:10,info:196}));
  let mark=c.received.length;activate();assert.equal(inventoryEntries(await c.waitInventory(mark)).get(196),1);await c.waitVariant('OnTalkBubble',mark,v=>v[2].includes('is now level 3!'));
  await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('activated'));
  assert.equal(c.received.slice(mark).filter(p=>variantValues(p)[0]==='OnSetClothing').length,1);
  assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:0});assert.equal(fresh().loadTemporaryEffects().size,1);
  mark=c.received.length;activate();assert.equal(inventoryEntries(await c.waitInventory(mark)).has(196),false);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:1});
  mark=c.received.length;activate();c.chat('/status');await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('XP: 1 / 550'));assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:1});
  await stopServer();c=await connect();await c.waitInventory(0);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:1});assert.equal(fresh().loadTemporaryEffects().size,1);
  mark=c.received.length;c.chat('/item 196 1');await c.waitInventory(mark);
  const blocked=fresh().playerPath('temporary-effects.json')+'.tmp';mkdirSync(blocked);mark=c.received.length;activate();await until(()=>child?.exitCode!==null,'failed consumable XP effect save');assert.equal(child.exitCode,1);
  assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===9),false);
  await stopServer();rmSync(blocked,{recursive:true});c=await connect();await c.waitInventory(0);assert.equal(fresh().loadPlayerState().inventory.has(196),false);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:2});assert.equal(fresh().loadTemporaryEffects().size,1);await stopServer();
  c=await connect();await c.waitInventory(0);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:2});await stopServer();
  // Cuddly Bunny uses the same base consumable XP rule through both inputs.
  fresh().savePlayerState(new Map([[18,1],[32,1],[616,2]]),{},{feedbackSounds:false},null,{level:2},0,0,{level:2,xp:299});
  const bunnyWorld=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  Object.assign(bunnyWorld.tileAt(6,0),{fg:3616,flags:0x40});fresh().saveWorld(bunnyWorld);
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:320,yPos:64}));
  mark=c.received.length;c.send(TankPacket.from({type:10,info:616}));
  await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes("Can't use consumables"));
  mark=c.received.length;c.tile(616,10,2);
  await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes("Can't use consumables"));
  assert.equal(fresh().loadPlayerState().inventory.get(616),2);
  assert.deepEqual(fresh().loadPlayerState().progression,{level:2,xp:299});await stopServer();
  bunnyWorld.tileAt(6,0).flags=0;fresh().saveWorld(bunnyWorld);
  c=await connect();await c.waitInventory(0);c.send(TankPacket.from({type:0,xPos:320,yPos:64}));
  mark=c.received.length;c.tile(616,11,2);
  await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Must be used on a person'));
  assert.deepEqual(fresh().loadPlayerState().progression,{level:2,xp:299});
  mark=c.received.length;c.send(TankPacket.from({type:10,info:616}));
  assert.equal(inventoryEntries(await c.waitInventory(mark)).get(616),1);
  await c.waitVariant('OnTalkBubble',mark,v=>v[2].includes('is now level 3!'));
  await c.waitVariant('OnAction',mark,v=>v[1]==='/love');
  assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:0});
  mark=c.received.length;c.tile(616,10,2);await c.waitInventory(mark);
  await c.waitVariant('OnTalkBubble',mark,v=>v[2]==="`4'Awwwww!'``");
  assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:1});
  mark=c.received.length;c.tile(616,10,2);
  await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('need a Cuddly Bunny'));
  assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:1});
  mark=c.received.length;c.chat('/item 616 1');await c.waitInventory(mark);
  const bunnyBlocked=fresh().playerPath('player.json')+'.tmp';mkdirSync(bunnyBlocked);
  mark=c.received.length;c.send(TankPacket.from({type:10,info:616}));
  await until(()=>child?.exitCode!==null,'failed Cuddly Bunny XP save');assert.equal(child.exitCode,1);
  assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&[9,19].includes(p[4])||variantValues(p)[0]==='OnAction'),false);
  await stopServer();rmSync(bunnyBlocked,{recursive:true});c=await connect();await c.waitInventory(0);
  assert.equal(fresh().loadPlayerState().inventory.has(616),false);
  assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:2});await stopServer();
  c=await connect();await c.waitInventory(0);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:2});await stopServer();
  c=await connect();await c.waitInventory(0);
  const bunnyRecipient=await connect({serverPorts:c.ports,localName:'BunnyRecipient'});await bunnyRecipient.waitInventory(0);
  const bunnyElsewhere=await connect({serverPorts:c.ports,localName:'BunnyElsewhere',worldName:'BUNNYELSE'});await bunnyElsewhere.waitInventory(0);
  const recipientID=new LocalIdentityRegistry(dataDirectory).resolve('BunnyRecipient').identity.userID;
  const recipientStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID:recipientID});
  const recipientBefore=recipientStore().loadPlayerState();
  const recipientSpawn=variantValues(bunnyRecipient.received.find(p=>variantValues(p)[0]==='OnSpawn'&&variantValues(p)[1].includes('type|local')))[1];
  const recipientAvatar=Number(/netID\|(\d+)/.exec(recipientSpawn)[1]);
  c.send(TankPacket.from({type:0,xPos:320,yPos:64}));
  bunnyRecipient.send(TankPacket.from({type:0,xPos:384,yPos:64}));
  let fenceMark=bunnyRecipient.received.length;bunnyRecipient.chat('/events');await bunnyRecipient.waitVariant('OnConsoleMessage',fenceMark,v=>v[1].includes('Use /event'));
  mark=c.received.length;c.chat('/item 616 1');await c.waitInventory(mark);
  const feedingClients=[c,bunnyRecipient,bunnyElsewhere],feedingMarks=feedingClients.map(client=>client.received.length);
  c.send(TankPacket.from({type:3,info:616,netID:999,xPunch:12,yPunch:2}));
  assert.equal(inventoryEntries(await c.waitInventory(feedingMarks[0])).has(616),false);
  for(const [index,client] of [c,bunnyRecipient].entries()) {
    await client.waitVariant('OnTalkBubble',feedingMarks[index],v=>v[1]===recipientAvatar&&v[2]==="`4'Awwwww!'``");
    const action=await client.waitVariant('OnAction',feedingMarks[index],v=>v[1]==='/love');
    assert.equal(action.readInt32LE(8),recipientAvatar);
    const flying=await client.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===19&&p[7]===5,'Cuddly Bunny flight',feedingMarks[index]);
    assert.equal(flying.readInt32LE(12),recipientAvatar);
    assert.equal(flying.readFloatLE(28),330);assert.equal(flying.readFloatLE(32),80);
    assert.equal(flying.readInt32LE(48),616);assert.equal(flying.readInt32LE(52),1);
  }
  fenceMark=bunnyElsewhere.received.length;bunnyElsewhere.chat('/events');await bunnyElsewhere.waitVariant('OnConsoleMessage',fenceMark,v=>v[1].includes('Use /event'));
  assert.equal(bunnyElsewhere.received.slice(feedingMarks[2]).some(p=>['OnTalkBubble','OnAction'].includes(variantValues(p)[0])),false);
  assert.equal(bunnyElsewhere.received.slice(feedingMarks[2]).some(p=>p.readUInt32LE(0)===4&&p[4]===19),false);
  assert.deepEqual(recipientStore().loadPlayerState(),recipientBefore);
  const eating=await bunnyRecipient.waitVariant('OnPlayPositioned',feedingMarks[1],v=>v[1]==='audio/eat.wav');
  assert.equal(eating.readInt32LE(8),recipientAvatar);
  assert.equal(c.received.slice(feedingMarks[0]).some(p=>variantValues(p)[0]==='OnPlayPositioned'&&variantValues(p)[1]==='audio/eat.wav'),false);
  assert.equal(bunnyElsewhere.received.slice(feedingMarks[2]).some(p=>variantValues(p)[0]==='OnPlayPositioned'&&variantValues(p)[1]==='audio/eat.wav'),false);
  assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:3});
  await stopServer();
  fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);fresh().saveTemporaryEffects(originalEffects);
  checks.push('temporary consumable and Cuddly Bunny XP: activation/direct use, same-world recipient targeting with giver debit/XP, recipient reaction and muted eating cue, Guardian/air/exhaustion rejection, level-up, restart and interrupted-save recovery without replay');
}

async function runSecurityCameraChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}), original=fresh().loadPlayerState();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(30,0),itemLookup.byID.get(242),{world});world.tileAt(30,0).flags|=128;
  applyBasicTileAction(world.tileAt(8,2),itemLookup.byID.get(2978),{world});Object.assign(world.tileAt(8,2).extra,{itemID:6,stock:10,price:2,worldLockCount:0});
  fresh().saveWorld(world);fresh().savePlayerState(new Map([[18,1],[32,1],[1436,10],[8246,10],[10258,10],[4,198],[6,10]]),{},{instantBreak:false},null,{level:3},0);
  let owner=await connect();await owner.waitInventory(0);
  const move=(c,x=2,y=2)=>c.send(TankPacket.from({type:0,state:0,xPos:x*32,yPos:y*32}));
  const fence=async c=>{const m=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));};
  const extra=(x=3,y=2)=>fresh().loadWorld('HEADLESS').tileAt(x,y).extra;
  const open=async(c,x=3,editable=true)=>{move(c,x-1);const m=c.received.length;c.tile(32,x,2);return variantValues(await c.waitVariant('OnDialogRequest',m,v=>v[1].includes(editable?'camera_edit':'camera_view')))[1];};
  const fields=overrides=>Object.entries({buttonClicked:'Save',camera_clear:'0',...Object.fromEntries(CAMERA_SETTING_KEYS.map(key=>['camera_'+key,key.startsWith('hide')?'0':'1'])),...overrides}).map(([k,v])=>`${k}|${v}`).join('\n');
  const submit=(c,values,x=3)=>c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|camera_edit\ntilex|${x}\ntiley|2\n${values}`));
  const save=async(overrides,x=3,c=owner)=>{const m=c.received.length;submit(c,fields(overrides),x);await c.waitVariant('OnDialogRequest',m,v=>v[1].includes('camera_edit'));};
  const drop=async(c,itemID,count)=>{move(c,6);let m=c.received.length;c.send(TextPacket.from(2,`action|drop\nitemID|${itemID}`));await c.waitVariant('OnDialogRequest',m,v=>v[1].includes('local_inventory_drop'));m=c.received.length;c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|local_inventory_drop\nbuttonClicked|inventory_drop_confirm\ninventory_amount|${count}`));await c.waitInventory(m);};
  for(const [i,id] of [1436,8246,10258].entries()){move(owner,2+i);const m=owner.received.length;owner.send(TankPacket.from({type:3,state:16,info:id,xPunch:3+i,yPunch:2}));await owner.waitInventory(m);const p=await owner.waitTile(m,3+i,2);assert.equal(p.length,76);assert.equal(p.readUInt16LE(60),id);assert.equal(p.subarray(66).toString('hex'),'21000700000000000008');}
  for(let x=2;x<7;x++){move(owner,x-1,4);const m=owner.received.length;owner.tile(1436,x,4);await owner.waitInventory(m);}
  move(owner,9);let mark=owner.received.length;owner.tile(1436,10,2);await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('eight security'));assert.equal(fresh().loadPlayerState().inventory.get(1436),4);
  const visitorID=new LocalIdentityRegistry(dataDirectory).resolve('camera-visitor').identity.userID;
  const visitorStore=()=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID:visitorID});visitorStore().savePlayerState(new Map([[18,1],[32,1],[4,10],[242,20]]),{},{},null,{displayName:'camera-visitor'});
  let visitor=await connect({serverPorts:owner.ports,localName:'camera-visitor'});await visitor.waitInventory(0);
  assert.equal(extra().entries.filter(e=>e.event==='enter'&&e.userID===visitorID).length,1);
  const privateDialog=await open(visitor,3,false);assert.doesNotMatch(privateDialog,/camera-visitor|camera_enter|13804/);
  mark=visitor.received.length;submit(visitor,fields({camera_clear:'1'}));await visitor.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('expired'));assert.equal(extra().entries.length,1);
  const map=visitor.received.find(p=>p.readUInt32LE(0)===4&&p[4]===4);assert.equal(map.includes(Buffer.from('camera-visitor')),false);
  await open(owner);await save({camera_pickup:'0',camera_hideOwner:'1'});
  await drop(visitor,4,4);assert.deepEqual(extra().entries.at(-1),{event:'drop',userID:visitorID,name:'camera-visitor',atMs:extra().entries.at(-1).atMs,role:'visitor',itemID:4,count:4});
  const object=fresh().loadWorld('HEADLESS').droppedObjects.find(o=>o.itemID===4);
  const pickup=async(c,o,accepted=true)=>{move(c,6);const m=c.received.length;c.send(TankPacket.from({type:11,state:0,info:o.uid,xPos:192,yPos:64,xPunch:droppedObjectPickupToken(192,64)}));if(accepted)await c.waitInventory(m);await fence(c);};
  await pickup(owner,object);assert.equal(extra(4).entries.at(-1).event,'pickup');assert.equal(extra(4).entries.at(-1).count,2);assert.equal(extra().entries.some(e=>e.event==='pickup'),false);
  const remainder=fresh().loadWorld('HEADLESS').droppedObjects.find(o=>o.itemID===4),beforeRejected=extra(4).entries;await pickup(owner,remainder,false);assert.deepEqual(extra(4).entries,beforeRejected);await pickup(visitor,remainder);
  // Existing editor accepts new activity without discarding it.
  await open(owner);const other=await connect({serverPorts:owner.ports,localName:'camera-late-visitor'});await other.waitInventory(0);await save({camera_pickup:'0',camera_hideOwner:'1'});assert.equal(extra().entries.at(-1).event,'enter');
  mark=other.received.length;other.send(TextPacket.from(3,'action|quit_to_exit'));await other.waitVariant('OnRequestWorldSelectMenu',mark);assert.equal(extra().entries.at(-1).event,'exit');const exits=extra().entries.filter(e=>e.event==='exit').length;
  other.disconnect();await fence(owner);assert.equal(extra().entries.filter(e=>e.event==='exit').length,exits);
  const disconnectExits=extra().entries.filter(e=>e.event==='exit'&&e.userID===visitorID).length;
  visitor.disconnect();await until(()=>extra().entries.filter(e=>e.event==='exit'&&e.userID===visitorID).length===disconnectExits+1,'camera disconnect recording');
  visitor=await connect({serverPorts:owner.ports,localName:'camera-visitor'});await visitor.waitInventory(0);
  // A real vending purchase stores quantity and actual charged World Locks.
  move(visitor,8);mark=visitor.received.length;visitor.tile(32,8,2);await visitor.waitVariant('OnDialogRequest',mark,v=>v[1].includes('vending_buy'));
  mark=visitor.received.length;visitor.send(TextPacket.from(2,'action|dialog_return\ndialog_name|vending_buy\ntilex|8\ntiley|2\nbuttonClicked|Buy\nbuycount|2'));await visitor.waitVariant('OnDialogRequest',mark,v=>v[1].includes('vending_purchase'));
  mark=visitor.received.length;visitor.send(TextPacket.from(2,'action|dialog_return\ndialog_name|vending_purchase\ntilex|8\ntiley|2\nbuttonClicked|OK\nbuycount|2\nexpectitem|6\nexpectprice|2'));await visitor.waitInventory(mark);
  assert.equal(extra().entries.at(-1).event,'purchase');assert.equal(extra().entries.at(-1).count,2);assert.equal(extra().entries.at(-1).cost,4);assert.equal(visitorStore().loadPlayerState().inventory.get(242),16);
  await open(owner);const beforeCancel=extra();submit(owner,fields({buttonClicked:'Cancel',camera_clear:'1'}));await fence(owner);assert.deepEqual(extra(),beforeCancel);mark=owner.received.length;submit(owner,fields({camera_clear:'1'}));await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('expired'));
  await open(owner);move(owner,35,10);mark=owner.received.length;submit(owner,fields({camera_clear:'1'}));await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('out of reach'));assert.deepEqual(extra(),beforeCancel);
  // Settings save failure leaves private history and settings unchanged.
  await open(owner);const blocked=fresh().worldPath('HEADLESS')+'.tmp';mkdirSync(blocked);mark=owner.received.length;submit(owner,fields({camera_clear:'1'}));await until(()=>child?.exitCode!==null,'camera settings save failure');assert.equal(child.exitCode,1);assert.deepEqual(extra(),beforeCancel);
  assert.equal(owner.received.slice(mark).some(p=>variantValues(p)[0]==='OnDialogRequest'),false);await stopServer();rmSync(blocked,{recursive:true});
  const shared=fresh().loadWorld('HEADLESS');shared.tileAt(30,0).extra.accessIDs=[visitorID];fresh().saveWorld(shared);
  owner=await connect();await owner.waitInventory(0);visitor=await connect({serverPorts:owner.ports,localName:'camera-visitor'});await visitor.waitInventory(0);assert.equal(extra().entries.at(-1).role,'admin');assert.match(await open(visitor),/camera_edit/);
  await save({camera_hideAdmins:'1'},3,visitor);const beforeAdminDrop=extra().entries.length;await drop(visitor,4,1);assert.equal(extra().entries.length,beforeAdminDrop);assert.equal(extra(4).entries.at(-1).role,'admin');
  await open(owner);await save({camera_clear:'1'});assert.equal(extra().entries.length,0);assert.ok(extra(4).entries.length>0);
  // Creative drops are still activity; paging and refreshing never mutate settings.
  for(let i=0;i<22;i++){move(owner,6);mark=owner.received.length;owner.chat('/drop 22 1');await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('as local object'));}
  assert.match(await open(owner),/page 1\/2/);mark=owner.received.length;submit(owner,'buttonClicked|camera_older');await owner.waitVariant('OnDialogRequest',mark,v=>v[1].includes('page 2/2'));
  mark=owner.received.length;submit(owner,'buttonClicked|camera_newer');await owner.waitVariant('OnDialogRequest',mark,v=>v[1].includes('page 1/2'));
  mark=owner.received.length;submit(owner,'buttonClicked|camera_refresh');await owner.waitVariant('OnDialogRequest',mark,v=>v[1].includes('page 1/2'));await save({camera_clear:'1'});assert.equal(extra().entries.length,0);
  // Failed item publication rolls forward the item and its log once on restart.
  move(owner,6);mark=owner.received.length;owner.send(TextPacket.from(2,'action|drop\nitemID|6'));await owner.waitVariant('OnDialogRequest',mark,v=>v[1].includes('local_inventory_drop'));
  mkdirSync(blocked);const beforeFailure=JSON.parse(readFileSync(fresh().worldPath('HEADLESS')));mark=owner.received.length;owner.send(TextPacket.from(2,'action|dialog_return\ndialog_name|local_inventory_drop\nbuttonClicked|inventory_drop_confirm\ninventory_amount|3'));
  await until(()=>child?.exitCode!==null,'camera drop journal failure');assert.equal(child.exitCode,1);assert.deepEqual(JSON.parse(readFileSync(fresh().worldPath('HEADLESS'))),beforeFailure);
  assert.equal(owner.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&[9,14].includes(p[4])),false);await stopServer();rmSync(blocked,{recursive:true});
  for(let restart=0;restart<2;restart++){owner=await connect();await owner.waitInventory(0);assert.equal(extra().entries.filter(e=>e.event==='drop'&&e.userID===1&&e.itemID===6&&e.count===3).length,1);assert.equal(fresh().loadPlayerState().inventory.get(6),7);await stopServer();}
  owner=await connect();await owner.waitInventory(0);move(owner);for(let i=0;i<11;i++){mark=owner.received.length;owner.tile(18);const p=await waitPunchDamage(owner,mark,3,2);assert.equal(p.readInt32LE(24),6);}
  mark=owner.received.length;owner.tile(18);await owner.waitTile(mark);assert.equal(inventoryEntries(await owner.waitInventory(mark)).get(1436),5);assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).fg,0);
  await stopServer();fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('Security cameras: all three native placements/subtype8/facing and shared eight limit, protected logs, entries/exits, conserved drop/partial pickup/rejection, vending quantity/cost, per-camera event/role filters, live editor activity, clear/cancel/replay/reach guards, admin access, restart and failed-save recovery without duplicate logs, twelve-hit automatic recovery');
}

async function runVIPEntranceChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}), original=fresh().loadPlayerState();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(30,0),itemLookup.byID.get(242),{world,playerUserID:1});
  // Two objects inside the entrance let us test private/list/public pickup separately.
  for(const itemID of [4,6]){const drop=stageCreativeDroppedObject(world,itemLookup.byID.get(itemID),1,{x:104,y:72});world.droppedObjects=drop.droppedObjects;world.lastDroppedObjectUID=drop.lastDroppedObjectUID;}
  fresh().saveWorld(world);
  fresh().savePlayerState(new Map([[18,1],[32,1],[3798,2]]),{},{instantBreak:false},null,{level:3},0);
  let owner=await connect();await owner.waitInventory(0);
  const move=(c,x=2,y=2)=>c.send(TankPacket.from({type:0,state:0,xPos:x*32,yPos:y*32}));
  const fence=async c=>{const m=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));};
  const open=async(c,editable=true)=>{move(c);const m=c.received.length;c.tile(32,3,2);await c.waitVariant('OnDialogRequest',m,v=>v[1].includes(editable?'vip_edit':'vip_view'));};
  const submit=(c,fields)=>c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|vip_edit\ntilex|3\ntiley|2\n${fields}`));
  const save=async fields=>{const m=owner.received.length;submit(owner,fields);await owner.waitTile(m);await owner.waitVariant('OnDialogRequest',m,v=>v[1].includes('vip_edit'));};
  const extra=()=>fresh().loadWorld('HEADLESS').tileAt(3,2).extra;
  move(owner);let mark=owner.received.length;owner.send(TankPacket.from({type:3,state:16,info:3798,xPunch:3,yPunch:2}));
  assert.equal(inventoryEntries(await owner.waitInventory(mark)).get(3798),1);
  const placed=await owner.waitTile(mark);assert.equal(placed.subarray(60).toString('hex'),'d60e0000000021002c000100000000000000');
  let visitor=await connect({serverPorts:owner.ports,localName:'vip-visitor'});await visitor.waitInventory(0);
  const visitorID=new LocalIdentityRegistry(dataDirectory).resolve('vip-visitor').identity.userID;
  const spawn=variantValues(visitor.received.find(p=>variantValues(p)[0]==='OnSpawn'&&variantValues(p)[1].includes('type|local')))[1];
  const visitorNetID=Number(/netID\|(\d+)/.exec(spawn)[1]);
  const collect=async(itemID,accepted)=>{move(visitor);const object=fresh().loadWorld('HEADLESS').droppedObjects.find(o=>o.itemID===itemID);assert.ok(object);
    const m=visitor.received.length;visitor.send(TankPacket.from({type:11,state:0,info:object.uid,xPos:64,yPos:64,xPunch:droppedObjectPickupToken(64,64)}));await fence(visitor);
    assert.equal(fresh().loadWorld('HEADLESS').droppedObjects.some(o=>o.uid===object.uid),!accepted);if(accepted)await visitor.waitInventory(m);};
  await collect(4,false);await open(visitor,false);
  mark=visitor.received.length;submit(visitor,'buttonClicked|Save\ncheckbox_public|1');await visitor.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('expired'));assert.deepEqual(extra().accessIDs,[]);
  move(visitor);mark=visitor.received.length;visitor.tile(18);await visitor.waitTile(mark);assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).fg,3798);
  await open(owner);const broadcastMark=visitor.received.length;await save(`playerNetID|${visitorNetID}`);
  const updated=await visitor.waitTile(broadcastMark);assert.equal(updated.readUInt32LE(74),1);assert.equal(updated.readUInt32LE(78),visitorID);
  assert.deepEqual(extra().accessIDs,[visitorID]);await collect(4,true);
  // Being listed does not permit editing or building in the world.
  await open(visitor,false);move(visitor);mark=visitor.received.length;visitor.tile(2,2,2);await visitor.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('permission'));assert.equal(fresh().loadWorld('HEADLESS').tileAt(2,2).fg,0);
  await open(owner);await save(`buttonClicked|Save\ncheckbox_public|0\nplayerNetID|-1\nvip_${visitorID}|0`);await collect(6,false);
  // Unknown names cannot silently create new local accounts.
  const identitiesBefore=new LocalIdentityRegistry(dataDirectory).load();mark=owner.received.length;submit(owner,'buttonClicked|vip_add\nvip_name|missing-vip-account');await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('existing local account'));assert.deepEqual(new LocalIdentityRegistry(dataDirectory).load(),identitiesBefore);
  await open(owner);await save('buttonClicked|vip_add\nvip_name|VIP-VISITOR');assert.deepEqual(extra().accessIDs,[visitorID]);
  await save(`buttonClicked|Save\ncheckbox_public|1\nvip_${visitorID}|0`);assert.deepEqual(extra().accessIDs,[]);await collect(6,true);
  // Cancel consumes the editor; a replay cannot change public state.
  mark=owner.received.length;submit(owner,'buttonClicked|Cancel\ncheckbox_public|0');await fence(owner);submit(owner,'buttonClicked|Save\ncheckbox_public|0');await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('expired'));assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).flags&128,128);
  await open(owner);move(owner,35,10);mark=owner.received.length;submit(owner,'buttonClicked|Save\ncheckbox_public|0');await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('out of reach'));assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).flags&128,128);
  await open(owner);await save('buttonClicked|vip_add\nvip_name|vip-visitor');await save(`buttonClicked|Save\ncheckbox_public|0\nvip_${visitorID}|1`);
  const saved=fresh().loadWorld('HEADLESS').toJSON();await stopServer();owner=await connect();await owner.waitInventory(0);assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),saved);
  visitor=await connect({serverPorts:owner.ports,localName:'vip-visitor'});await visitor.waitInventory(0);
  const map=visitor.received.find(p=>p.readUInt32LE(0)===4&&p[4]===4);assert.ok(map.includes(fresh().loadWorld('HEADLESS').serializeTile(3,2)));
  // Saving is published only after disk persistence succeeds.
  await open(owner);const blocked=fresh().worldPath('HEADLESS')+'.tmp';mkdirSync(blocked);mark=owner.received.length;submit(owner,`buttonClicked|Save\ncheckbox_public|1\nvip_${visitorID}|0`);
  await until(()=>child?.exitCode!==null,'VIP save failure');assert.equal(child.exitCode,1);assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),saved);
  assert.equal(owner.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===5),false);
  await stopServer();rmSync(blocked,{recursive:true});owner=await connect();await owner.waitInventory(0);assert.deepEqual(extra().accessIDs,[visitorID]);
  // Six ordinary hits, native damage levels, then automatic recovery.
  move(owner);for(let i=0;i<5;i++){mark=owner.received.length;owner.tile(18);const p=await waitPunchDamage(owner,mark,3,2);assert.equal(p.readInt32LE(24),6);assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).fg,3798);}
  mark=owner.received.length;owner.tile(18);await owner.waitTile(mark);assert.equal(inventoryEntries(await owner.waitInventory(mark)).get(3798),2);assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).fg,0);
  await stopServer();fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('VIP Entrance: native owned placement/facing/extra44, owner-only editing/removal, immediate player picker and existing-name access, removal/public passage and pickup, no building rights, unknown account/replay/reach rejection, shared packets, late join/restart persistence, failed-save atomicity, six-hit automatic item recovery');
}

async function runCombiningChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}), original=fresh().loadPlayerState();
  const originalEvents=fresh().loadLocalEvents();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(30,0),itemLookup.byID.get(242),{world,playerUserID:1});
  const setupRecipe=(w,name,id,x,y=2)=>{
    const r=COMBINING_RECIPES.find(r=>r.name===name);
    applyBasicTileAction(w.tileAt(x,y),itemLookup.byID.get(id),{world:w});w.tileAt(x,y).flags|=64;
    for(const [itemID,count] of r.ingredients){const drop=stageCreativeDroppedObject(w,itemLookup.byID.get(itemID),count,{x:x*32+8,y:y*32+8});assert.equal(drop.accepted,true);w.droppedObjects=drop.droppedObjects;w.lastDroppedObjectUID=drop.lastDroppedObjectUID;}
    return r;
  };
  for(const [name,id,x] of [['Bread',952,5],['Block Glue',1472,8],['Bread',1664,11],['The Runaway',12148,14],['Lemon Jelly Block',912,17],["S'mores Block",952,20],['Chocolate Sprinkles Block',1472,23],["Growch's Nose",912,26]])setupRecipe(world,name,id,x);
  world.tileAt(5,2).bg=334;fresh().saveWorld(world);
  fresh().savePlayerState(new Map([[18,1],[32,1],[912,2],[952,1],[1472,1],[1664,1],[12148,1],[868,1],[874,1],[956,4],[822,1],[1048,1],[2564,1]]),{},{instantBreak:false},null,{level:3},0);
  let owner=await connect();await owner.waitInventory(0);
  const move=(c,x,y=2)=>c.send(TankPacket.from({type:0,state:0,xPos:x*32+10,yPos:y*32}));
  const fence=async c=>{const m=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));};
  const hitPacket=(p,x,y=2)=>p.readUInt32LE(0)===4&&p[4]===8&&p.readInt32LE(48)===x&&p.readInt32LE(52)===y;
  const punch=async(c,x,{y=2,damage=6}={})=>{move(c,x-1,y);const mark=c.received.length;c.tile(18,x,y);const p=await c.waitPacket(p=>hitPacket(p,x,y),'combiner toggle/damage',mark);assert.equal(p.readInt32LE(24),damage);return mark;};
  const combine=async(c,x,expected,{damage=6}={})=>{const mark=await punch(c,x,{damage});await c.waitVariant('OnTalkBubble',mark,v=>v[2]==='SCIENCE!');
    const drops=fresh().loadWorld('HEADLESS').droppedObjects.filter(o=>Math.floor((o.x+8)/32)===x&&Math.floor((o.y+8)/32)===2);assert.equal(drops.length,1);assert.equal(drops[0].itemID,expected.itemID);assert.equal(drops[0].count,expected.count);assert.equal(fresh().loadWorld('HEADLESS').tileAt(x,2).flags&64,0);
    assert.equal(c.received.slice(mark).filter(p=>p.readUInt32LE(0)===4&&p[4]===14&&p.readInt32LE(8)===0).length,3);return drops[0];};
  const recipe=name=>COMBINING_RECIPES.find(r=>r.name===name);
  // Actual owned placement for each machine, including native facing.
  for(const [i,id] of [912,952,1472,1664,12148].entries()){
    const x=2+i*3;move(owner,x-1,6);let mark=owner.received.length;owner.send(TankPacket.from({type:3,state:16,info:id,xPunch:x,yPunch:6}));await owner.waitInventory(mark);const tile=await owner.waitTile(mark,x,6);
    assert.equal(tile.length,68);assert.equal(tile.readUInt16LE(60),id);assert.equal(tile.readUInt16LE(66),itemLookup.byID.get(id).flags&1?32:0);await punch(owner,x,{y:6});
  }
  move(owner,1);let mark=owner.received.length;owner.tile(912,2,2);await owner.waitInventory(mark);await owner.waitTile(mark,2,2);await punch(owner,2);
  // Three real inventory-menu drops, debit, combine, closed-pickup denial, open collection.
  for(const [id,count] of [[868,1],[874,1],[956,4]]){
    move(owner,1);mark=owner.received.length;owner.send(TextPacket.from(2,`action|drop\nitemID|${id}`));await owner.waitVariant('OnDialogRequest',mark,v=>v[1].includes('local_inventory_drop'));
    mark=owner.received.length;owner.send(TextPacket.from(2,`action|dialog_return\ndialog_name|local_inventory_drop\nbuttonClicked|inventory_drop_confirm\ninventory_amount|${count}`));await owner.waitInventory(mark);
    await owner.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===14&&p.readInt32LE(8)===-1&&p.readInt32LE(24)===id,'dropped ingredient',mark);
  }
  for(const id of [868,874,956])assert.equal(fresh().loadPlayerState().inventory.has(id),false);
  const bread=await combine(owner,2,recipe('Bread'));
  const collect=async(accepted)=>{move(owner,1);const m=owner.received.length;owner.send(TankPacket.from({type:11,state:0,info:bread.uid,xPos:42,yPos:64,xPunch:droppedObjectPickupToken(42,64)}));await fence(owner);
    assert.equal(fresh().loadWorld('HEADLESS').droppedObjects.some(o=>o.uid===bread.uid),!accepted);if(accepted)await owner.waitInventory(m);};
  await collect(false);await punch(owner,2);await collect(true);assert.equal(fresh().loadPlayerState().inventory.get(950),1);
  let visitor=await connect({serverPorts:owner.ports,localName:'combining-visitor'});await visitor.waitInventory(0);
  const before=fresh().loadWorld('HEADLESS').toJSON();move(visitor,7);mark=visitor.received.length;visitor.tile(18,8,2);await visitor.waitTile(mark,8,2);assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),before);
  // Public Art Wall is usable but cannot damage the locked oven.
  const ownerMark=owner.received.length;await combine(visitor,5,recipe('Bread'),{damage:0});await fence(owner);assert.ok(owner.received.slice(ownerMark).some(p=>hitPacket(p,5)&&p.readInt32LE(24)===0));
  for(let i=0;i<12;i++)await punch(visitor,5,{damage:0});assert.equal(fresh().loadWorld('HEADLESS').tileAt(5,2).fg,952);
  move(owner,35,8);mark=owner.received.length;owner.tile(18,8,2);await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('out of reach'));
  for(const [name,x] of [['Block Glue',8],['Bread',11],['The Runaway',14]])await combine(owner,x,recipe(name));
  // Environmental failures retain every ingredient; adding the required tile/water enables crafting.
  for(const [name,x,id,tx,ty,needle] of [['Lemon Jelly Block',17,822,17,2,'water on'],["S'mores Block",20,1048,20,1,'Campfire'],['Chocolate Sprinkles Block',23,2564,23,3,'Chocolate Block']]){
    const drops=fresh().loadWorld('HEADLESS').droppedObjects;mark=await punch(owner,x);await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes(needle));assert.deepEqual(fresh().loadWorld('HEADLESS').droppedObjects,drops);
    move(owner,tx-1,ty);mark=owner.received.length;owner.tile(id,tx,ty);await owner.waitInventory(mark);await owner.waitTile(mark,tx,ty);await punch(owner,x);await combine(owner,x,recipe(name));
  }
  // Force the local event off before checking the season-specific recipe.
  mark=owner.received.length;owner.chat('/event winterfest stop');await owner.waitVariant('OnConsoleMessage',mark,v=>/WinterFest/.test(v[1]));
  const eventDrops=fresh().loadWorld('HEADLESS').droppedObjects;mark=await punch(owner,26);await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('seasonal event'));assert.deepEqual(fresh().loadWorld('HEADLESS').droppedObjects,eventDrops);
  mark=owner.received.length;owner.chat('/event winterfest start');await owner.waitVariant('OnConsoleMessage',mark,v=>/WinterFest/.test(v[1]));await punch(owner,26);await combine(owner,26,recipe("Growch's Nose"));
  const saved=fresh().loadWorld('HEADLESS').toJSON(),player=fresh().loadPlayerState();await stopServer();owner=await connect();await owner.waitInventory(0);assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),saved);assert.deepEqual(fresh().loadPlayerState().inventory,player.inventory);
  // A failed disk write must publish neither toggles nor item deletion/spawn.
  await stopServer();const failure=fresh().loadWorld('HEADLESS');setupRecipe(failure,'Bread',912,29);fresh().saveWorld(failure);owner=await connect();await owner.waitInventory(0);
  const failureBefore=fresh().loadWorld('HEADLESS').toJSON(),blocked=fresh().worldPath('HEADLESS')+'.tmp';mkdirSync(blocked);move(owner,28);mark=owner.received.length;owner.tile(18,29,2);await until(()=>child?.exitCode!==null,'combining save failure');assert.equal(child.exitCode,1);
  assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),failureBefore);assert.equal(owner.received.slice(mark).some(p=>hitPacket(p,29)||p.readUInt32LE(0)===4&&p[4]===14),false);
  await stopServer();rmSync(blocked,{recursive:true});owner=await connect();await owner.waitInventory(0);await combine(owner,29,recipe('Bread'));
  await stopServer();fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  fresh().saveLocalEvents(originalEvents);
  checks.push('Chemical combiners: all five owned placements/native framing, actual inventory drops to recipe output, exact ingredient debit, closed/open pickup, public Art Wall without damage, private/reach rejection, all machine/environment conditions, seasonal gate, shared packets, restart and failed-save atomicity');
}

async function runSungateChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}), original=fresh().loadPlayerState();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(30,0),itemLookup.byID.get(242),{world,playerUserID:1});
  for(let x=2;x<9;x++)applyBasicTileAction(world.tileAt(x,3),itemLookup.byID.get(974),{world});
  applyBasicTileAction(world.tileAt(12,2),itemLookup.byID.get(12),{world});world.tileAt(12,2).extra.id='TARGET';fresh().saveWorld(world);
  fresh().savePlayerState(new Map([[18,1],[32,1],[976,1],[974,1]]),{},{instantBreak:false},null,{level:3},0);
  let owner=await connect();await owner.waitInventory(0);
  const move=(c,x,y)=>c.send(TankPacket.from({type:0,state:0,xPos:x*32,yPos:y*32}));
  const fence=async c=>{const m=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));};
  const edit=async(c,open)=>{move(c,9,2);let m=c.received.length;c.tile(32,10,2);await c.waitVariant('OnDialogRequest',m,v=>v[1].includes('door_edit'));m=c.received.length;c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|door_edit\ntilex|10\ntiley|2\nbuttonClicked|OK\ndoor_name|Sun\ndoor_target|:TARGET\ndoor_id|SUN\ncheckbox_locked|${open}`));await c.waitTile(m,10,2);};
  const activate=c=>c.send(TankPacket.from({type:7,xPunch:10,yPunch:2}));
  const damage=(p,x,amount)=>p.readUInt32LE(0)===4&&p[4]===8&&p.readInt32LE(48)===x&&p.readInt32LE(52)===3&&p.readInt32LE(24)===amount;
  move(owner,9,2);let mark=owner.received.length;owner.tile(976,10,2);await owner.waitInventory(mark);let tile=await owner.waitTile(mark,10,2);assert.equal(tile.subarray(60).toString('hex'),'d00300000000010001000000');
  await edit(owner,1);const gate=fresh().loadWorld('HEADLESS').tileAt(10,2).extra;assert.equal(gate.destination,':TARGET');
  let visitor=await connect({serverPorts:owner.ports,localName:'sungate-visitor'});await visitor.waitInventory(0);
  // A normal visitor may activate the puzzle without damaging locked Obelisks.
  const before=fresh().loadWorld('HEADLESS').toJSON();let firstHitAt;
  for(let x=2;x<8;x++){move(visitor,x,2);mark=visitor.received.length;visitor.tile(18,x,3);const hit=await visitor.waitPacket(p=>damage(p,x,0),'visitor Obelisk activation',mark);firstHitAt??=Date.now();await fence(owner);assert.ok(owner.received.some(p=>p.equals(hit)));}
  assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),before);
  move(visitor,10,2);mark=visitor.received.length;activate(visitor);await visitor.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('seven Obelisks'));await visitor.waitVariant('OnSetFreezeState',mark,v=>v[1]===0);
  // Repeated hits on one stone cannot count as a seventh stone.
  move(visitor,2,2);mark=visitor.received.length;visitor.tile(18,2,3);await visitor.waitPacket(p=>damage(p,2,0),'repeat hit',mark);
  move(visitor,10,2);mark=visitor.received.length;activate(visitor);await visitor.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('seven Obelisks'));
  // A remote hit cannot supply the missing Obelisk.
  move(visitor,25,8);mark=visitor.received.length;visitor.tile(18,8,3);await visitor.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('out of reach'));
  move(visitor,8,2);mark=visitor.received.length;visitor.tile(18,8,3);await visitor.waitPacket(p=>damage(p,8,0),'seventh activation',mark);
  mark=visitor.received.length;activate(visitor);await visitor.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Touch the Sungate'));
  move(visitor,10,2);mark=visitor.received.length;activate(visitor);await visitor.waitVariant('OnSetPos',mark,v=>v[1][0]===384&&v[1][1]===64);
  await edit(owner,0);move(visitor,10,2);mark=visitor.received.length;activate(visitor);await visitor.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('door is locked'));
  move(owner,10,2);mark=owner.received.length;activate(owner);await owner.waitVariant('OnSetPos',mark,v=>v[1][0]===384&&v[1][1]===64);await edit(owner,1);
  const late=await connect({serverPorts:owner.ports,localName:'sungate-late'});await late.waitInventory(0);await fence(late);
  for(let x=2;x<9;x++)assert.ok(late.received.some(p=>damage(p,x,0)&&p.readInt32LE(8)===-1));
  move(late,10,2);mark=late.received.length;activate(late);await late.waitVariant('OnSetPos',mark,v=>v[1][0]===384&&v[1][1]===64);
  // Refreshing a single stone before expiry does not extend the original timer.
  await delay(Math.max(0,firstHitAt+10000-Date.now()));move(visitor,2,2);mark=visitor.received.length;visitor.tile(18,2,3);await visitor.waitPacket(p=>damage(p,2,0),'hit during timer',mark);
  mark=late.received.length;await late.waitTile(mark,2,3);assert.ok(Date.now()-firstHitAt<19000);
  move(late,10,2);mark=late.received.length;activate(late);await late.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('seven Obelisks'));
  // No activation is persisted across restart, while the portal links are.
  await stopServer();owner=await connect();await owner.waitInventory(0);assert.deepEqual(fresh().loadWorld('HEADLESS').tileAt(10,2).extra,gate);
  move(owner,10,2);mark=owner.received.length;activate(owner);await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('seven Obelisks'));assert.equal(owner.received.some(p=>p.readUInt32LE(0)===4&&p[4]===8),false);
  // Authorized hits still produce native damage and destroy on the catalogue hit count.
  move(owner,2,2);for(let i=1;i<=10;i++){mark=owner.received.length;owner.tile(18,2,3);if(i===10)await owner.waitTile(mark,2,3);else await owner.waitPacket(p=>damage(p,2,6),'owner damage',mark);}assert.equal(fresh().loadWorld('HEADLESS').tileAt(2,3).fg,0);
  move(owner,9,2);for(let i=1;i<=20;i++){mark=owner.received.length;owner.tile(18,10,2);if(i===20)await owner.waitTile(mark,10,2);else await waitPunchDamage(owner,mark,10,2);}assert.equal(fresh().loadWorld('HEADLESS').tileAt(10,2).fg,0);
  await stopServer();fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('Sungates: native placement/extra1, protected persistent links, public zero-damage Obelisk activation, six/seven threshold, duplicate/remote rejection, source contact, private/public portal permissions, late-join animation replay with shared original expiry, no timer extension, restart reset, ten/twenty-hit destruction');
}

async function runPortraitChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}),original=fresh().loadPlayerState();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(30,0),itemLookup.byID.get(242),{world,playerUserID:1});fresh().saveWorld(world);
  const colors=[3478,3480,3482,3484,3486,3488,3490];
  fresh().savePlayerState(new Map([[18,1],[32,1],[3818,2],[11196,1],[34,1],[44,1],[46,1],[3492,8],...colors.map(id=>[id,4])]),{hat:46,face:34,hair:44},{instantBreak:false},null,{level:3,skinColor:0x123456ff,displayName:'Portrait Owner'},0);
  let owner=await connect();await owner.waitInventory(0);
  const move=(c,x,y)=>c.send(TankPacket.from({type:0,state:0,xPos:x*32,yPos:y*32}));
  const fence=async c=>{const m=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));};
  const open=async(c,x=3,y=2)=>{move(c,x-1,y);const m=c.received.length;c.tile(32,x,y);await c.waitVariant('OnDialogRequest',m,v=>v[1].includes('end_dialog|portrait_edit'));};
  const submit=(c,button,extra='',dialog='portrait_edit',x=3,y=2)=>c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|${dialog}\ntilex|${x}\ntiley|${y}\nbuttonClicked|${button}\n${extra}`));
  move(owner,2,2);let mark=owner.received.length;owner.send(TankPacket.from({type:3,state:16,info:3818,xPunch:3,yPunch:2}));await owner.waitInventory(mark);
  const placed=(await owner.waitTile(mark,3,2)).subarray(60);assert.equal(placed.readUInt16LE(6),0x21);assert.equal(placed[8],48);assert.equal(placed.length,37);
  let visitor=await connect({serverPorts:owner.ports,localName:'portrait-visitor'});await visitor.waitInventory(0);
  // Neither forged submissions nor a visitor's read-only dialog may paint.
  await open(visitor);let saved=fresh().loadWorld('HEADLESS').toJSON();submit(visitor,'paint_self');await fence(visitor);assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),saved);
  await open(owner);submit(owner,'Cancel','playerNetID|1');await fence(owner);assert.equal(fresh().loadPlayerState().inventory.get(3478),4);
  await open(owner);mark=owner.received.length;submit(owner,'paint_self');await owner.waitInventory(mark);let update=await owner.waitTile(mark,3,2);
  let extra=fresh().loadWorld('HEADLESS').tileAt(3,2).extra;assert.equal(extra.expression,1);assert.equal(extra.hat,46);assert.equal(extra.face,34);assert.equal(extra.hair,44);assert.equal(extra.skinColor,0x123456ff);
  assert.ok(visitor.received.some(p=>p.equals(update)));for(const id of colors)assert.equal(fresh().loadPlayerState().inventory.get(id),2);assert.equal(fresh().loadPlayerState().inventory.get(46),1);
  // Replay cannot consume a second set of paint.
  submit(owner,'paint_self');await fence(owner);assert.equal(fresh().loadPlayerState().inventory.get(3478),2);
  await open(owner);mark=owner.received.length;submit(owner,'Save','portrait_title|Remember me');await owner.waitTile(mark,3,2);
  await open(owner);mark=owner.received.length;submit(owner,'expressions','portrait_title|Pending title');await owner.waitVariant('OnDialogRequest',mark,v=>v[1].includes('end_dialog|portrait_expression')&&v[1].includes('Pending title'));
  mark=owner.received.length;submit(owner,'emotion_15','portrait_title|Pending title','portrait_expression');await owner.waitTile(mark,3,2);assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).extra.expression,16);assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).extra.label,'Pending title');
  // Reach is rechecked on submit, after opening the editor near the tile.
  await open(owner);move(owner,25,10);submit(owner,'erase');await fence(owner);assert.equal(fresh().loadPlayerState().inventory.get(3492),8);
  const late=await connect({serverPorts:owner.ports,localName:'portrait-late'});await late.waitInventory(0);const snapshot=fresh().loadWorld('HEADLESS').serializeTile(3,2);
  const map=await late.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===4,'painted portrait late map');assert.ok(map.includes(snapshot));
  await stopServer();owner=await connect();await owner.waitInventory(0);assert.deepEqual(fresh().loadWorld('HEADLESS').serializeTile(3,2),snapshot);
  await open(owner);mark=owner.received.length;submit(owner,'erase');await owner.waitInventory(mark);await owner.waitTile(mark,3,2);assert.equal(fresh().loadPlayerState().inventory.get(3492),4);assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).extra.expression,0);
  // Painting Posh Portrait copies a second live player, then survives their departure.
  visitor=await connect({serverPorts:owner.ports,localName:'portrait-visitor'});await visitor.waitInventory(0);
  const spawn=variantValues(await visitor.waitVariant('OnSpawn',0,v=>v[1].includes('type|local')));const netID=Number(/netID\|(\d+)/.exec(spawn[1])[1]);
  move(owner,4,2);mark=owner.received.length;owner.tile(11196,5,2);await owner.waitInventory(mark);await owner.waitTile(mark,5,2);
  await open(owner,5,2);mark=visitor.received.length;visitor.send(TextPacket.from(3,'action|quit_to_exit'));await visitor.waitVariant('OnRequestWorldSelectMenu',mark);
  submit(owner,'Paint',`playerNetID|${netID}`,'portrait_edit',5,2);await fence(owner);assert.equal(fresh().loadPlayerState().inventory.get(3478),2);assert.equal(fresh().loadWorld('HEADLESS').tileAt(5,2).extra.expression,0);
  mark=visitor.received.length;visitor.send(TextPacket.from(3,'action|join_request\nname|HEADLESS'));await visitor.waitInventory(mark);
  await open(owner,5,2);mark=owner.received.length;submit(owner,'Paint',`playerNetID|${netID}`,'portrait_edit',5,2);await owner.waitInventory(mark);await owner.waitTile(mark,5,2);
  extra=fresh().loadWorld('HEADLESS').tileAt(5,2).extra;assert.equal(extra.expression,1);assert.equal(extra.hat,0);for(const id of colors)assert.equal(fresh().loadPlayerState().inventory.has(id),false);
  await stopServer();owner=await connect();await owner.waitInventory(0);assert.deepEqual(fresh().loadWorld('HEADLESS').tileAt(5,2).extra,extra);
  // Insufficient paint cannot partially debit or publish a painted face.
  await open(owner);saved=fresh().loadWorld('HEADLESS').toJSON();submit(owner,'paint_self');await fence(owner);assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),saved);
  // Fail the world part of the atomic erase; no inventory/tile success is published.
  await open(owner,5,2);
  const blocked=fresh().worldPath('HEADLESS')+'.tmp';mkdirSync(blocked);mark=owner.received.length;submit(owner,'erase','','portrait_edit',5,2);
  await until(()=>child?.exitCode!==null,'portrait atomic save failure');assert.equal(child.exitCode,1);assert.equal(owner.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&[5,9].includes(p[4])),false);
  // The durable journal recovers both world and inventory together on restart.
  await stopServer();rmSync(blocked,{recursive:true});owner=await connect();await owner.waitInventory(0);
  const recovered=fresh().loadWorld('HEADLESS').tileAt(5,2).extra;const balance=fresh().loadPlayerState().inventory.get(3492)??0;
  assert.equal(recovered.expression,0);assert.equal(balance,0);
  // Seedless portraits still need six Fist hits, with the final tile event.
  move(owner,2,2);for(let hit=1;hit<=6;hit++){mark=owner.received.length;owner.tile(18,3,2);if(hit===6)await owner.waitTile(mark,3,2);else await waitPunchDamage(owner,mark,3,2);}assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).fg,0);
  await stopServer();fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('Portrait/Posh Portrait: native extra/facing, paid self and other-player snapshots, inventory conservation, captions/expressions, varnish erasing, visitor/replay/reach/cancel protection, late join/restart, insufficient paint, atomic failure recovery and six-hit breaking');
}

async function runSteamChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}),original=fresh().loadPlayerState();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  for(const [id,x,y] of [[242,30,0],[3270,3,2],[3592,3,4],[3286,3,5],[3768,6,3],[3496,10,5],[3260,10,4],[3286,10,3]])applyBasicTileAction(world.tileAt(x,y),itemLookup.byID.get(id),{world,playerUserID:1});fresh().saveWorld(world);
  fresh().savePlayerState(new Map([[18,1],[32,1],[3258,2],[98,1]]),{},{instantBreak:false},null,{level:3},0);
  let owner=await connect();await owner.waitInventory(0);
  const move=(c,x,y)=>c.send(TankPacket.from({type:0,state:0,xPos:x*32,yPos:y*32}));
  const fence=async c=>{const m=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));};
  const activate=(c,x=3,y=2)=>c.send(TankPacket.from({type:7,state:0,xPunch:x,yPunch:y}));
  const steam=(p,action,x,y)=>p.readUInt32LE(0)===4&&p[4]===32&&p[7]===action&&p.readInt32LE(48)===x&&p.readInt32LE(52)===y;
  move(owner,3,2);let mark=owner.received.length;owner.send(TankPacket.from({type:3,state:16,info:3258,xPunch:3,yPunch:3}));await owner.waitInventory(mark);
  assert.equal((await owner.waitTile(mark,3,3)).subarray(60).toString('hex'),'ba0c000000002000');
  let visitor=await connect({serverPorts:owner.ports,localName:'steam-visitor'});await visitor.waitInventory(0);
  move(visitor,3,4);mark=visitor.received.length;visitor.tile(18,3,5);await fence(visitor);assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,5).flags&64,0);
  move(visitor,0,0);mark=visitor.received.length;activate(visitor);await fence(visitor);assert.equal(visitor.received.slice(mark).some(p=>steam(p,0,3,2)),false);
  move(visitor,3,2);mark=visitor.received.length;const ownerMark=owner.received.length;activate(visitor);activate(visitor);
  await visitor.waitPacket(p=>steam(p,0,3,2),'Stomper native source',mark);await visitor.waitPacket(p=>steam(p,4,3,5),'steam opens private door',mark);
  assert.equal(visitor.received.slice(mark).filter(p=>steam(p,0,3,2)).length,1);assert.ok(owner.received.slice(ownerMark).some(p=>steam(p,0,3,2)));
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,5).flags&64,64);
  const late=await connect({serverPorts:owner.ports,localName:'steam-late'});await late.waitInventory(0);
  const map=await late.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===4,'late join open door');assert.ok(map.includes(fresh().loadWorld('HEADLESS').serializeTile(3,5)));
  move(owner,3,5);await delay(2100);mark=owner.received.length;activate(visitor);await owner.waitPacket(p=>steam(p,5,3,5),'steam closes door',mark);await owner.waitVariant('OnKilled',mark);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,5).flags&64,0);
  // A second native source shoots upward through Tubes to its door.
  move(visitor,10,5);mark=visitor.received.length;activate(visitor,10,5);await visitor.waitPacket(p=>steam(p,16,10,5),'Revolver native source',mark);await visitor.waitPacket(p=>steam(p,4,10,3),'Revolver opens upper door',mark);
  // Crank uses the standard native punch/authorized public editor, with damage.
  move(visitor,5,3);mark=visitor.received.length;visitor.tile(18,6,3);await fence(visitor);assert.equal(fresh().loadWorld('HEADLESS').tileAt(6,3).flags&64,0);
  move(owner,5,3);mark=owner.received.length;owner.tile(18,6,3);await waitPunchDamage(owner,mark,6,3);assert.equal(fresh().loadWorld('HEADLESS').tileAt(6,3).flags&64,64);
  mark=owner.received.length;owner.tile(32,6,3);await owner.waitVariant('OnDialogRequest',mark,v=>v[1].includes('switcheroo_edit'));
  mark=owner.received.length;owner.send(TextPacket.from(2,'action|dialog_return\ndialog_name|switcheroo_edit\ntilex|6\ntiley|3\nbuttonClicked|OK\ncheckbox_public|1'));await owner.waitTile(mark,6,3);
  mark=visitor.received.length;visitor.tile(18,6,3);await visitor.waitTile(mark,6,3);assert.equal(fresh().loadWorld('HEADLESS').tileAt(6,3).flags&64,0);
  await stopServer();owner=await connect();await owner.waitInventory(0);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(10,3).flags&64,64);assert.equal(fresh().loadWorld('HEADLESS').tileAt(6,3).flags&128,128);assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,3).flags&32,32);
  // Gear still follows its catalogue seven-hit break behavior.
  move(owner,3,2);for(let hit=1;hit<=7;hit++){mark=owner.received.length;owner.tile(18,3,3);if(hit===7)await owner.waitTile(mark,3,3);else await waitPunchDamage(owner,mark,3,3);}assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,3).fg,0);
  mark=owner.received.length;activate(owner);await owner.waitPacket(p=>steam(p,0,3,2),'source after conductor removed',mark);await delay(700);assert.equal(owner.received.slice(mark).some(p=>steam(p,4,3,5)),false);
  mark=owner.received.length;owner.tile(3258,3,3);await owner.waitInventory(mark);await owner.waitTile(mark,3,3);
  await delay(2100);const before=fresh().loadWorld('HEADLESS').toJSON(),blocked=fresh().worldPath('HEADLESS')+'.tmp';mkdirSync(blocked);mark=owner.received.length;activate(owner);
  await owner.waitPacket(p=>steam(p,0,3,2),'source before failed device save',mark);await until(()=>child?.exitCode!==null,'steam door save failure');assert.equal(child.exitCode,1);
  assert.equal(owner.received.slice(mark).some(p=>steam(p,4,3,5)),false);assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),before);
  await stopServer();rmSync(blocked,{recursive:true});owner=await connect();await owner.waitInventory(0);await delay(700);assert.equal(owner.received.some(p=>p.readUInt32LE(0)===4&&p[4]===32),false);
  await stopServer();fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('Steam: owned Gear facing and seven-hit break, native Stomper/Revolver source packets, remote/replay rejection, gear/pipe/tube routing, shared private-door activation and crushing, late join/restart state, crank private/public punch and editor, broken-path interruption, failed-save publication guard and transient pulse reset');
}

async function runHeartMonitorChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}), original=fresh().loadPlayerState();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(30,0),itemLookup.byID.get(242),{world,playerUserID:1});fresh().saveWorld(world);
  fresh().savePlayerState(new Map([[18,1],[32,1],[1240,2],[98,1]]),{},{instantBreak:false},null,{level:3,displayName:'Monitor Owner'},0);
  let owner=await connect();await owner.waitInventory(0);
  const move=(c,x,y)=>c.send(TankPacket.from({type:0,state:0,xPos:x*32,yPos:y*32}));
  const fence=async c=>{const m=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));};
  const status=(p,online,x=6,y=2)=>p.readUInt32LE(0)===4&&p[4]===5&&p.readInt32LE(48)===x&&p.readInt32LE(52)===y&&p.readUInt16LE(60)===1240&&Boolean(p.readUInt16LE(66)&0x40)===online;
  move(owner,5,2);let mark=owner.received.length;owner.send(TankPacket.from({type:3,state:16,info:1240,xPunch:6,yPunch:2}));await owner.waitInventory(mark);
  let p=await owner.waitPacket(p=>status(p,true),'placed online monitor',mark);
  assert.equal(p.readUInt16LE(66),0x61);assert.equal(p[68],11);assert.equal(p.readUInt32LE(69),1);assert.equal(p.subarray(75).toString(),'Monitor Owner');
  const saved=fresh().loadWorld('HEADLESS').toJSON();assert.equal(saved.tiles[86].flags&0x40,0);assert.equal(saved.tiles[86].extra.ownerUserID,1);
  let visitor=await connect({serverPorts:owner.ports,localName:'monitor-visitor'});await visitor.waitInventory(0);
  let map=await visitor.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===4,'visitor map');assert.ok(map.includes(p.subarray(60)));
  move(visitor,5,2);mark=visitor.received.length;visitor.tile(18,6,2);await fence(visitor);assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),saved);
  // Native client displays the stored name/status on contact; the server supplies no invented editor.
  mark=owner.received.length;owner.chat('/profile');await owner.waitVariant('OnDialogRequest',mark,v=>v[1].includes('sandbox_profile'));
  mark=visitor.received.length;owner.send(TextPacket.from(2,'action|dialog_return\ndialog_name|sandbox_profile\nbuttonClicked|Save\nprofile_name|Monitor Renamed\nprofile_level|3\nprofile_skin|0xff224466'));
  await visitor.waitPacket(p=>status(p,true)&&p.subarray(75).toString()==='Monitor Renamed','renamed monitor',mark);
  // Leaving a world is still online, including when the owner is in another world.
  mark=owner.received.length;owner.send(TextPacket.from(3,'action|quit_to_exit'));await owner.waitVariant('OnRequestWorldSelectMenu',mark);
  await delay(1100);mark=visitor.received.length;visitor.tile(32,6,2);await visitor.waitPacket(p=>status(p,true),'lobby owner remains online',mark);
  mark=owner.received.length;owner.send(TextPacket.from(3,'action|join_request\nname|MONITOROTHER'));await owner.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===4,'owner other world',mark);
  mark=visitor.received.length;owner.disconnect();p=await visitor.waitPacket(p=>status(p,false),'disconnected owner becomes offline',mark);owner.close();
  assert.equal(p.subarray(75).toString(),'Monitor Renamed');assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),saved);
  mark=visitor.received.length;owner=await connect({serverPorts:visitor.ports});await owner.waitInventory(0);await visitor.waitPacket(p=>status(p,true),'reconnected owner becomes online',mark);
  await stopServer();
  // Restart with only the visitor cannot inherit the owner's old online state.
  visitor=await connect({localName:'monitor-visitor'});await visitor.waitInventory(0);
  map=await visitor.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===4,'offline monitor after restart');
  const offline=fresh().loadWorld('HEADLESS').serializeTile(6,2,{heartMonitorPresence:new Map([[1,{online:false,displayName:'Monitor Renamed'}]])});assert.ok(map.includes(offline));
  owner=await connect({serverPorts:visitor.ports});await owner.waitInventory(0);move(owner,5,2);
  for(let hit=1;hit<=8;hit++){mark=owner.received.length;owner.tile(18,6,2);if(hit===8){await owner.waitInventory(mark);await owner.waitTile(mark,6,2);}else await waitPunchDamage(owner,mark,6,2);}
  assert.equal(fresh().loadPlayerState().inventory.get(1240),2);assert.deepEqual(fresh().loadWorld('HEADLESS').droppedObjects,[]);
  mark=owner.received.length;owner.tile(1240,6,2);await owner.waitInventory(mark);await owner.waitTile(mark,6,2);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(6,2).extra.displayName,'Monitor Renamed');
  mark=owner.received.length;owner.send(TankPacket.from({type:10,info:98}));await owner.waitInventory(mark);
  for(let hit=1;hit<=6;hit++){mark=owner.received.length;owner.tile(18,6,2);if(hit===6){await owner.waitInventory(mark);await owner.waitTile(mark,6,2);}else await waitPunchDamage(owner,mark,6,2);}
  assert.equal(fresh().loadPlayerState().inventory.get(1240),2);
  await stopServer();
  const crowded=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  for(let x=1;x<=32;x++)applyBasicTileAction(crowded.tileAt(x,4),itemLookup.byID.get(1240),{world:crowded,playerUserID:2});fresh().saveWorld(crowded);
  owner=await connect();await owner.waitInventory(0);move(owner,5,2);mark=owner.received.length;owner.tile(1240,6,2);
  await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('wiring concerns'));await fence(owner);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(6,2).fg,0);assert.equal(fresh().loadPlayerState().inventory.get(1240),2);
  await stopServer();
  const empty=LocalWorld.create('HEADLESS',40,24,{itemLookup});fresh().saveWorld(empty);
  owner=await connect();await owner.waitInventory(0);move(owner,5,2);await fence(owner);
  const blocked=fresh().worldPath('HEADLESS')+'.tmp';mkdirSync(blocked);mark=owner.received.length;owner.tile(1240,6,2);
  await until(()=>child?.exitCode!==null,'Heart Monitor placement save failure');assert.equal(child.exitCode,1);
  assert.equal(owner.received.slice(mark).some(p=>status(p,true)),false);
  await stopServer();rmSync(blocked,{recursive:true});
  owner=await connect();await owner.waitInventory(0);
  // The owned-placement journal recovers the complete world+inventory pair.
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(6,2).fg,1240);assert.equal(fresh().loadPlayerState().inventory.get(1240),1);
  await stopServer();fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('Heart Monitor: native owner/name/facing, shared online and renamed status, lobby/cross-world presence, disconnect/reconnect/restart, no saved online flags, private visitor protection, eight/six-hit permanent return, 32-monitor cap without debit, failed-save publication ordering and atomic recovery');
}

async function runHowlerChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}),original=fresh().loadPlayerState();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(30,0),itemLookup.byID.get(242),{world,playerUserID:1});fresh().saveWorld(world);
  fresh().savePlayerState(new Map([[18,1],[32,1],[4344,2],[98,1]]),{},{instantBreak:false},null,{level:3},0);
  let owner=await connect();await owner.waitInventory(0);
  const move=(c,x,y)=>c.send(TankPacket.from({type:0,state:0,xPos:x*32,yPos:y*32}));
  const fence=async c=>{const m=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));};
  const wrench=async()=>{move(owner,5,3);const m=owner.received.length;owner.tile(32,6,2);await owner.waitVariant('OnDialogRequest',m,v=>v[1].includes('howler_edit'));};
  const submit=(c,fields={})=>c.send(TextPacket.from(2,Object.entries({action:'dialog_return',dialog_name:'howler_edit',tilex:'6',tiley:'2',buttonClicked:'OK',interval:'2',speed:'100',...fields}).map(([k,v])=>`${k}|${v}`).join('\n')));
  const npc=(p,action)=>p.readUInt32LE(0)===4&&p[4]===34&&p[5]===8&&p[7]===action;
  move(owner,5,2);let mark=owner.received.length;owner.send(TankPacket.from({type:3,state:16,info:4344,xPunch:6,yPunch:2}));await owner.waitInventory(mark);
  const placed=await owner.waitTile(mark,6,2);assert.equal(placed.subarray(60).toString('hex'),'f81000000000210034');
  await wrench();mark=owner.received.length;submit(owner,{buttonClicked:'Cancel',speed:'255'});await fence(owner);assert.equal(fresh().loadWorld('HEADLESS').tileAt(6,2).extra.speed,100);
  await wrench();mark=owner.received.length;submit(owner,{speed:'256'});await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('invalid-howler-settings'));
  await wrench();mark=owner.received.length;submit(owner);await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Howler settings saved'));
  mark=owner.received.length;submit(owner,{speed:'255'});await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('expired'));
  move(owner,5,4);
  let visitor=await connect({serverPorts:owner.ports,localName:'howler-visitor'});await visitor.waitInventory(0);
  move(visitor,5,3);mark=visitor.received.length;visitor.tile(32,6,2);await visitor.waitVariant('OnDialogRequest',mark,v=>v[1].includes('howler_view')&&!v[1].includes('add_text_input'));
  mark=visitor.received.length;submit(visitor,{speed:'255'});await visitor.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('expired'));
  move(visitor,4,2);mark=visitor.received.length;
  const blast=await visitor.waitPacket(p=>npc(p,2),'native Howler blast',mark);
  assert.equal(blast.readFloatLE(28),208);assert.equal(blast.readFloatLE(32),80);assert.equal(blast.readFloatLE(44),180);assert.equal(blast.readInt32LE(52),100);
  const killed=await visitor.waitVariant('OnKilled',mark);assert.ok(killed);await fence(visitor);
  assert.ok(owner.received.some(p=>npc(p,2)&&p[6]===blast[6]));
  // A joining player gets existing world NPCs at their current position.
  const late=await connect({serverPorts:owner.ports,localName:'howler-late'});await late.waitInventory(0);
  const sync=await late.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===34&&p[7]===0&&p.length>61,'existing blast snapshot on join');
  const at=Array.from({length:sync[60]},(_,i)=>61+i*30).find(at=>sync[at]===8&&sync[at+1]===blast[6]);assert.ok(at!==undefined);assert.ok(sync.readFloatLE(at+2)<208&&sync.readFloatLE(at+2)>0);
  await owner.waitPacket(p=>npc(p,1)&&p[6]===blast[6],'blast boundary removal');
  // Slower settings persist; pickup uses the existing ten-hit permanent-item path.
  await wrench();mark=owner.received.length;submit(owner,{interval:'20',speed:'10'});await owner.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Howler settings saved'));
  await stopServer();owner=await connect();await owner.waitInventory(0);
  assert.deepEqual(fresh().loadWorld('HEADLESS').tileAt(6,2).extra,{kind:'howler',intervalSeconds:20,speed:10});
  move(owner,5,2);
  for(let hit=1;hit<=10;hit++){mark=owner.received.length;owner.tile(18,6,2);if(hit===10){await owner.waitInventory(mark);await owner.waitTile(mark,6,2);}else await waitPunchDamage(owner,mark,6,2);}
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(6,2).fg,0);assert.equal(fresh().loadPlayerState().inventory.get(4344),2);
  assert.equal(fresh().loadWorld('HEADLESS').droppedObjects.length,0);
  // Default placement is right-facing; an equipped Pickaxe retrieves it in eight hits.
  mark=owner.received.length;owner.tile(4344,6,2);await owner.waitInventory(mark);await owner.waitTile(mark,6,2);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(6,2).flags&0x20,0);
  mark=owner.received.length;owner.send(TankPacket.from({type:10,info:98}));await owner.waitInventory(mark);
  for(let hit=1;hit<=8;hit++){mark=owner.received.length;owner.tile(18,6,2);if(hit===8){await owner.waitInventory(mark);await owner.waitTile(mark,6,2);}else await waitPunchDamage(owner,mark,6,2);}
  assert.equal(fresh().loadPlayerState().inventory.get(4344),2);
  mark=owner.received.length;owner.tile(4344,6,2);await owner.waitInventory(mark);await owner.waitTile(mark,6,2);
  await wrench();const beforeFailure=fresh().loadWorld('HEADLESS').toJSON();
  const blocked=fresh().worldPath('HEADLESS')+'.tmp';mkdirSync(blocked);mark=owner.received.length;submit(owner,{interval:'2',speed:'255'});
  await until(()=>child?.exitCode!==null,'Howler settings save failure');assert.equal(child.exitCode,1);
  assert.equal(owner.received.slice(mark).some(p=>variantValues(p)[1]==='Howler settings saved.'),false);
  assert.deepEqual(fresh().loadWorld('HEADLESS').toJSON(),beforeFailure);
  await stopServer();rmSync(blocked,{recursive:true});
  const crowded=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  for(let y=2;y<13;y++){applyBasicTileAction(crowded.tileAt(3,y),itemLookup.byID.get(4344),{world:crowded});crowded.tileAt(3,y).extra={kind:'howler',intervalSeconds:2,speed:10};}
  fresh().saveWorld(crowded);owner=await connect();await owner.waitInventory(0);
  await until(()=>owner.received.filter(p=>npc(p,2)).length===10,'ten world-wide Howler blasts');
  await delay(2200);await fence(owner);
  assert.equal(owner.received.filter(p=>npc(p,2)).length,10);
  assert.equal(new Set(owner.received.filter(p=>npc(p,2)).map(p=>p[6])).size,10);
  await stopServer();fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('Howler: native one-byte extra and owned facing, bounded Wrench settings, private visitor/cancel/replay rejection, native blast/sound-trigger packet, shared NPCs and late join, stationary death, boundary removal, restart settings, ten/eight-hit permanent pickup without drops, failed-save publication guard and ten-blast world cap');
}

async function runAdventureChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}), original=fresh().loadPlayerState();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(30,0),itemLookup.byID.get(242),{world,playerUserID:1});
  world.tileAt(3,2).fg=1700;world.tileAt(3,3).fg=4738;
  world.lastDroppedObjectUID=1;world.droppedObjects=[{uid:1,itemID:112,count:5,x:5*32+8,y:2*32+8,flags:0}];
  fresh().saveWorld(world);
  fresh().savePlayerState(new Map([[18,1],[32,1],[14,1],[4712,1],[1700,20]]),{},{instantBreak:false},null,{level:3},0);
  let owner=await connect();await owner.waitInventory(0);
  const move=(c,x,y)=>c.send(TankPacket.from({type:0,state:0,xPos:x*32,yPos:y*32}));
  const fence=async c=>{const m=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));};
  const adventure=(p,slot,x)=>p.readUInt32LE(0)===4&&p[4]===35&&p[7]===0&&p.readInt32LE(8)===slot&&p.readInt32LE(48)===x;
  const feed=c=>c.send(TankPacket.from({type:7,state:0,xPunch:5,yPunch:2}));
  move(owner,4,2);let mark=owner.received.length;owner.tile(4712,5,2);await owner.waitInventory(mark);
  let packet=await owner.waitTile(mark,5,2);assert.equal(packet.subarray(60).toString('hex'),'6812000000004000');
  // Backpack bananas are not carried adventure bananas.
  mark=owner.received.length;feed(owner);await fence(owner);
  assert.equal(owner.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===35),false);
  let visitor=await connect({serverPorts:owner.ports,localName:'adventure-visitor'});await visitor.waitInventory(0);
  move(visitor,2,2);mark=visitor.received.length;visitor.tile(18,3,2);
  await visitor.waitPacket(p=>adventure(p,0,3),'visitor adventure pickup',mark);
  mark=visitor.received.length;visitor.tile(18,3,3);await visitor.waitPacket(p=>adventure(p,1,3),'goblet pickup',mark);
  await fence(visitor);assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).flags&0x40,0);
  const backpack=fresh().loadPlayerState().inventory.get(1700);assert.equal(backpack,20);
  move(owner,2,2);mark=visitor.received.length;owner.tile(14,3,2);
  packet=await visitor.waitTile(mark,3,2);assert.equal(packet.readUInt16LE(62),14);assert.equal(packet.readUInt16LE(66)&0x40,0x40);
  // Goblet breaks on death; the banana stays in its original slot.
  mark=visitor.received.length;move(visitor,5,2);await visitor.waitVariant('OnKilled',mark);
  await visitor.waitPacket(p=>adventure(p,1,-1),'goblet broken on death',mark);
  assert.equal(visitor.received.slice(mark).some(p=>adventure(p,0,-1)),false);
  move(visitor,1,2);mark=visitor.received.length;feed(visitor);await fence(visitor);
  assert.equal(visitor.received.slice(mark).some(p=>adventure(p,0,-1)),false);
  move(visitor,4,2);mark=visitor.received.length;const ownerMark=owner.received.length;feed(visitor);
  await visitor.waitPacket(p=>adventure(p,0,-1),'consumed carried banana',mark);
  packet=await visitor.waitTile(mark,5,2);assert.equal(packet.readUInt16LE(66)&0x40,0);
  const fedAt=Date.now();await fence(visitor);await fence(owner);
  assert.equal(owner.received.slice(ownerMark).some(p=>p.readUInt32LE(0)===4&&p[4]===5&&p.readInt32LE(48)===5),false);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(5,2).flags&0x40,0x40);
  mark=owner.received.length;move(owner,5,2);await owner.waitVariant('OnKilled',mark);
  // A fed Gorilla is also passable for the collector's gem pickup geometry.
  move(visitor,5,2);const object=fresh().loadWorld('HEADLESS').droppedObjects[0];mark=visitor.received.length;
  visitor.send(TankPacket.from({type:11,state:0,info:object.uid,xPos:object.x,yPos:object.y,xPunch:droppedObjectPickupToken(object.x,object.y)}));
  await visitor.waitVariant('OnSetBux',mark);assert.equal(fresh().loadWorld('HEADLESS').droppedObjects.length,0);
  const expireMark=visitor.received.length;
  await until(()=>visitor.received.slice(expireMark).find(p=>p.readUInt32LE(0)===4&&p[4]===5&&p.readInt32LE(48)===5&&(p.readUInt16LE(66)&0x40)),'ten-second Gorilla rearming',12000);
  assert.ok(Date.now()-fedAt>=9800);await visitor.waitVariant('OnKilled',expireMark);
  // Global tile updates preserve private source flags; a removed source clears its slot.
  move(visitor,2,2);mark=visitor.received.length;visitor.tile(18,3,2);await visitor.waitPacket(p=>adventure(p,0,3),'banana replenished',mark);
  move(owner,2,2);const removalMark=visitor.received.length;
  for(let hit=1;hit<=5;hit++){mark=owner.received.length;owner.tile(18,3,2);if(hit===5)await owner.waitTile(mark,3,2);else await waitPunchDamage(owner,mark,3,2);}
  await visitor.waitPacket(p=>adventure(p,0,-1),'removed source invalidation',removalMark);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).fg,0);
  // Gorilla takes five real Fist hits and is never a generic on/off switch.
  move(owner,4,2);
  for(let hit=1;hit<=5;hit++){mark=owner.received.length;owner.tile(18,5,2);if(hit===5)await owner.waitTile(mark,5,2);else await waitPunchDamage(owner,mark,5,2);}
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(5,2).fg,0);
  await stopServer();
  const again=fresh().loadWorld('HEADLESS');again.tileAt(3,2).fg=1700;applyBasicTileAction(again.tileAt(5,2),itemLookup.byID.get(4712),{world:again});fresh().saveWorld(again);
  owner=await connect();visitor=await connect({serverPorts:owner.ports,localName:'adventure-visitor'});
  move(visitor,2,2);mark=visitor.received.length;visitor.tile(18,3,2);await visitor.waitPacket(p=>adventure(p,0,3),'pre-exit banana',mark);
  visitor.send(TextPacket.from(3,'action|quit_to_exit'));await visitor.waitVariant('OnRequestWorldSelectMenu',mark);
  mark=visitor.received.length;visitor.send(TextPacket.from(3,'action|join_request\nname|HEADLESS'));await visitor.waitVariant('OnSetClothing',mark);
  move(visitor,4,2);mark=visitor.received.length;feed(visitor);await fence(visitor);
  assert.equal(visitor.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===35),false);
  move(visitor,2,2);mark=visitor.received.length;visitor.tile(18,3,2);await visitor.waitPacket(p=>adventure(p,0,3),'pre-restart banana',mark);
  await stopServer();owner=await connect();visitor=await connect({serverPorts:owner.ports,localName:'adventure-visitor'});
  move(visitor,4,2);mark=visitor.received.length;feed(visitor);await fence(visitor);
  assert.equal(visitor.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===35),false);
  await stopServer();fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('Adventure: native owned Gorilla placement, private visitor collection, separate carried/backpack bananas, goblet death, reach rejection, per-player ten-second feeding/expiry, stationary expiry death, gem passage, source removal, five-hit destruction and exit/restart clearing');
}

async function runTreasureChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}),original=fresh().loadPlayerState(),originalEffects=fresh().loadTemporaryEffects();
  const high=join(root,'treasure-high.mjs'),low=join(root,'treasure-low.mjs');writeFileSync(high,'Math.random = () => 0.999999;\n');writeFileSync(low,'Math.random = () => 0;\n');
  fresh().saveWorld(LocalWorld.create('HEADLESS',40,24,{itemLookup}));fresh().saveTemporaryEffects(new Map());
  fresh().savePlayerState(new Map([[18,1],[32,1],[542,4],[120,1],[98,1],[528,1]]),{},{instantBreak:false,feedbackSounds:false},null,{level:3},0,0,{level:3,xp:0});
  let c=await connect({randomModule:high});await c.waitInventory(0);
  const fence=async()=>{const m=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));};
  const move=()=>c.send(TankPacket.from({type:0,xPos:64,yPos:64}));
  const place=async id=>{move();const m=c.received.length;c.send(TankPacket.from({type:3,state:16,info:id,xPunch:3,yPunch:2}));await c.waitInventory(m);const p=await c.waitTile(m,3,2);assert.equal(p.subarray(60).toString('hex'),id===542?'1e02000000002000':'7800000000000000');};
  const punch=async(final=false)=>{move();const m=c.received.length;c.tile(18,3,2);if(final){await c.waitTile(m,3,2);await c.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===3&&p.readInt32LE(24)===18,'treasure destruction',m);await fence();}else await waitPunchDamage(c,m,3,2);};
  const use=async id=>{const m=c.received.length;c.send(TankPacket.from({type:10,info:id}));await c.waitInventory(m);await fence();};
  const objects=()=>fresh().loadWorld('HEADLESS').droppedObjects;
  await place(542);for(let n=1;n<=10;n++)await punch(n===10);
  assert.equal(objects().reduce((sum,o)=>sum+o.count,0),200);assert.ok(objects().every(o=>o.itemID===112));
  for(const o of objects()) {c.send(TankPacket.from({type:0,xPos:o.x,yPos:o.y}));const m=c.received.length;c.send(TankPacket.from({type:11,state:0,info:o.uid,xPos:o.x,yPos:o.y,xPunch:droppedObjectPickupToken(o.x,o.y)}));await c.waitVariant('OnSetBux',m);}
  assert.equal(fresh().loadPlayerState().gems,200);
  await use(98);await place(542);for(let n=1;n<=8;n++)await punch(n===8);
  await place(120);for(let n=1;n<=3;n++)await punch(n===3);
  assert.equal(objects().reduce((sum,o)=>sum+o.count,0),250);
  await stopServer();c=await connect({randomModule:low});await c.waitInventory(0);assert.equal(fresh().loadPlayerState().gems,200);
  await use(528);await place(542);for(let n=1;n<=8;n++)await punch(n===8);
  assert.deepEqual(objects().filter(o=>o.itemID!==112).map(o=>o.itemID).sort((a,b)=>a-b),[2574,15232]);
  for(const o of objects().filter(o=>o.itemID!==112)) {c.send(TankPacket.from({type:0,xPos:o.x,yPos:o.y}));const m=c.received.length;c.send(TankPacket.from({type:11,state:0,info:o.uid,xPos:o.x,yPos:o.y,xPunch:droppedObjectPickupToken(o.x,o.y)}));await c.waitInventory(m);}
  let m=c.received.length;await use(15232);await c.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===20&&(p.readUInt32LE(24)&2)!==0,'scarf double jump',m);
  assert.equal(fresh().loadPlayerState().clothing.chest,15232);
  await use(2574);assert.equal(fresh().loadPlayerState().clothing.shoes,2574);
  await place(542);for(let n=1;n<8;n++)await punch();await fence();
  const blocked=fresh().playerPath('player.json')+'.tmp';mkdirSync(blocked);m=c.received.length;c.tile(18,3,2);
  await until(()=>child?.exitCode!==null,'treasure paired save failure');assert.equal(child.exitCode,1);
  assert.equal(c.received.slice(m).some(p=>p.readUInt32LE(0)===4&&[3,5,14].includes(p[4])),false);
  await stopServer();rmSync(blocked,{recursive:true});c=await connect({randomModule:low});await c.waitInventory(0);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).fg,0);assert.deepEqual(objects().filter(o=>o.itemID!==112).map(o=>o.itemID).sort((a,b)=>a-b),[2574,15232]);
  const persisted=structuredClone(objects());move();m=c.received.length;c.tile(18,3,2);await c.waitTile(m,3,2);await fence();assert.deepEqual(objects(),persisted);
  await stopServer();fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);fresh().saveTemporaryEffects(originalEffects);
  checks.push('Treasures: owned native no-extra placement/facing, ten/eight-hit Pot and three-hit Mystery Block, destruction event, 200/50-gem drops and pickup balance, Clover rare drops, reward pickup/equip, restart and interrupted reward-save recovery without replay');
}

async function runLuckyCloverChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}), original=fresh().loadPlayerState(), originalEffects=fresh().loadTemporaryEffects();
  const entropy=join(root,'clover-entropy.mjs');writeFileSync(entropy,'Math.random = () => 0;\n');
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  for(let x=3;x<=7;x++)world.tileAt(x,2).fg=340;
  fresh().saveWorld(world);fresh().saveTemporaryEffects(new Map());
  fresh().savePlayerState(new Map([[18,1],[32,1],[528,2],[4348,1]]),{},{instantBreak:true,feedbackSounds:false},null,{level:3},0,0,{level:3,xp:0});
  let c=await connect({randomModule:entropy});await c.waitInventory(0);
  const use=async id=>{const mark=c.received.length;c.send(TankPacket.from({type:10,info:id}));await c.waitInventory(mark);};
  const totals=()=>{const totals=new Map();for(const o of fresh().loadWorld('HEADLESS').droppedObjects)totals.set(o.itemID,(totals.get(o.itemID)??0)+o.count);return totals;};
  const breakAt=async x=>{c.send(TankPacket.from({type:0,xPos:(x-1)*32,yPos:64}));const m=c.received.length;c.tile(18,x,2);await c.waitTile(m,x,2);c.chat('/events');await c.waitVariant('OnConsoleMessage',m,v=>v[1].includes('Use /event'));return m;};
  await use(528);let effects=fresh().loadTemporaryEffects();const expiresAt=effects.get('lucky').expiresAt;
  assert.ok(expiresAt>Date.now()+1790000);assert.equal(fresh().loadPlayerState().inventory.get(528),1);
  await breakAt(3);assert.deepEqual([...totals()].sort(),[[112,5],[340,1],[341,1]]);
  await stopServer();c=await connect({randomModule:entropy});await c.waitInventory(0);assert.equal(fresh().loadTemporaryEffects().get('lucky').expiresAt,expiresAt);
  await use(4348);await breakAt(4);assert.deepEqual([...totals()].sort(),[[112,15],[340,2],[341,2]]);
  // Fail after journal publication: all three rewards and farming XP recover once.
  c.send(TankPacket.from({type:0,xPos:128,yPos:64}));const blocked=fresh().playerPath('player.json')+'.tmp';mkdirSync(blocked);
  let mark=c.received.length;c.tile(18,5,2);await until(()=>child?.exitCode!==null,'lucky reward interrupted save');assert.equal(child.exitCode,1);
  assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&[3,5,14].includes(p[4])),false);
  await stopServer();rmSync(blocked,{recursive:true});c=await connect({randomModule:entropy});await c.waitInventory(0);
  assert.deepEqual([...totals()].sort(),[[112,25],[340,3],[341,3]]);assert.equal(fresh().loadWorld('HEADLESS').tileAt(5,2).fg,0);assert.equal(fresh().loadPlayerState().progression.xp,56);
  await breakAt(5);assert.deepEqual([...totals()].sort(),[[112,25],[340,3],[341,3]]);
  // Expired luck cannot affect a break even if a persisted effect record exists.
  await stopServer();effects=fresh().loadTemporaryEffects();effects.get('lucky').expiresAt=Date.now()-1;fresh().saveTemporaryEffects(effects);
  c=await connect({randomModule:entropy});await c.waitInventory(0);assert.equal(fresh().loadTemporaryEffects().has('lucky'),false);
  await breakAt(6);assert.deepEqual([...totals()].sort(),[[112,25],[340,4],[341,3]]);
  // World temporary-power restrictions suppress existing luck and prevent new use.
  await use(528);await stopServer();const restricted=fresh().loadWorld('HEADLESS');
  applyBasicTileAction(restricted.tileAt(20,0),itemLookup.byID.get(2072),{world:restricted});
  restricted.tileAt(20,0).extra.flags2|=16;fresh().saveWorld(restricted);
  c=await connect({randomModule:entropy});await c.waitInventory(0);await breakAt(7);
  assert.deepEqual([...totals()].sort(),[[112,25],[340,5],[341,3]]);
  mark=c.received.length;c.chat('/item 528 1');await c.waitInventory(mark);
  mark=c.received.length;c.send(TankPacket.from({type:10,info:528}));await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('blocks temporary powerups'));
  assert.equal(fresh().loadPlayerState().inventory.get(528),1);
  await stopServer();fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);fresh().saveTemporaryEffects(originalEffects);
  checks.push('Lucky Clover: owned activation and exact restart deadline, simultaneous block/seed/gem rewards, Gemmin Juice stacking, interrupted reward/XP save recovery without replay, expiry and Xenonite suppression');
}

async function runSilkwormChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}), original=fresh().loadPlayerState();
  const potion=items.find(i=>i.name==='Experience Potion').id;
  fresh().saveWorld(LocalWorld.create('HEADLESS',40,24,{itemLookup}));
  fresh().savePlayerState(new Map([[18,1],[32,1],[3316,2],[196,5],[822,5],[potion,2],[3628,1]]),{},
    {instantBreak:false,feedbackSounds:false},null,{level:3},0,0,{level:3,xp:0});
  let c=await connect();await c.waitInventory(0);
  const move=client=>client.send(TankPacket.from({type:0,xPos:64,yPos:64}));
  const pet=()=>fresh().loadWorld('HEADLESS').tileAt(3,2);
  const use=async id=>{move(c);const mark=c.received.length;c.tile(id,3,2);await c.waitInventory(mark);await c.waitTile(mark,3,2);return mark;};
  await use(3316);assert.equal(pet().fg,3316);assert.equal(fresh().loadPlayerState().inventory.get(3316),1);
  const observer=await connect({serverPorts:c.ports,localName:'PetObserver'});await observer.waitInventory(0);move(observer);
  let mark=observer.received.length;await use(196);await observer.waitTile(mark,3,2);
  assert.ok(pet().extra.foodSeconds>40000);assert.equal(fresh().loadPlayerState().progression.xp,10);
  await use(822);assert.ok(pet().extra.waterSeconds>40000);assert.equal(fresh().loadPlayerState().progression.xp,20);
  await use(potion);assert.equal(pet().extra.supercharged,true);assert.equal(fresh().loadPlayerState().progression.xp,30);
  const open=async client=>{move(client);const m=client.received.length;client.tile(32,3,2);return client.waitVariant('OnDialogRequest',m,v=>v[1].includes('silkworm_edit'));};
  const reply=name=>TextPacket.from(2,`action|dialog_return\ndialog_name|silkworm_edit\ntilex|3\ntiley|2\npet_name|${name}\nbuttonClicked|OK`);
  await open(c);mark=c.received.length;c.send(reply('Mochi'));await c.waitTile(mark,3,2);assert.equal(pet().extra.name,'Mochi');
  mark=c.received.length;c.send(reply('Replay'));await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('editor expired'));assert.equal(pet().extra.name,'Mochi');
  await open(c);await open(observer);mark=observer.received.length;observer.send(reply('Shared'));await observer.waitTile(mark,3,2);
  mark=c.received.length;c.send(reply('Stale'));await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('pet changed'));assert.equal(pet().extra.name,'Shared');
  await stopServer();
  let world=fresh().loadWorld('HEADLESS');Object.assign(world.tileAt(3,2).extra,{ageSeconds:172800,silkSeconds:86400,foodSeconds:86400,waterSeconds:86400,color:0x808080ff,updatedAtMs:Date.now()});fresh().saveWorld(world);
  c=await connect();await c.waitInventory(0);await use(18);assert.equal(fresh().loadPlayerState().inventory.get(3328),10);assert.equal(pet().extra.supercharged,false);
  // A repeated punch after harvest may damage the pet, but cannot issue more silk.
  move(c);mark=c.received.length;c.tile(18,3,2);await waitPunchDamage(c,mark,3,2);assert.equal(fresh().loadPlayerState().inventory.get(3328),10);
  // Interrupt after journal publication: reward and production reset recover once.
  await stopServer();world=fresh().loadWorld('HEADLESS');Object.assign(world.tileAt(3,2).extra,{silkSeconds:86400,supercharged:true,updatedAtMs:Date.now()});fresh().saveWorld(world);
  c=await connect();await c.waitInventory(0);move(c);
  const blocked=fresh().playerPath('player.json')+'.tmp';mkdirSync(blocked);
  mark=c.received.length;c.tile(18,3,2);await until(()=>child?.exitCode!==null,'Silkworm harvest save failure');assert.equal(child.exitCode,1);
  assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&[5,9].includes(p[4])),false);
  await stopServer();rmSync(blocked,{recursive:true});c=await connect();await c.waitInventory(0);
  assert.equal(fresh().loadPlayerState().inventory.get(3328),20);assert.equal(pet().extra.supercharged,false);assert.ok(pet().extra.silkSeconds<10);
  await stopServer();c=await connect();await c.waitInventory(0);assert.equal(fresh().loadPlayerState().inventory.get(3328),20);
  await use(3628);assert.equal(pet().fg,0);assert.equal(fresh().loadPlayerState().inventory.get(items.find(i=>i.name==='Leashed Silkworm - Grey').id),1);
  // Public lock visitors cannot feed, harvest or rename a pet.
  await stopServer();world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(30,0),itemLookup.byID.get(242),{world,playerUserID:2});world.tileAt(30,0).flags|=0x80;
  Object.assign(world.tileAt(3,2),{fg:3316,extra:sanitizeSilkwormExtra({ageSeconds:172800,silkSeconds:86400,foodSeconds:86400,waterSeconds:86400})});fresh().saveWorld(world);
  c=await connect();await c.waitInventory(0);move(c);const before=fresh().loadPlayerState();
  for(const id of [196,822,18]){mark=c.received.length;c.tile(id,3,2);await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('lock access'));}
  const dialog=variantValues(await open(c))[1];assert.equal(dialog.includes('add_text_input'),false);
  mark=c.received.length;c.send(reply('Forbidden'));await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('lock access'));assert.equal(pet().extra.name,'Silkworm');
  assert.deepEqual(fresh().loadPlayerState(),before);
  await stopServer();
  fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('Silkworm: owned placement, shared feed/water updates and XP, potion pet routing, rename/replay/stale guards, mature charged harvest, no duplicate rewards, interrupted paired-save recovery, wearable conversion, public visitor care denial and restart');
}

async function runEvilEyeChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}), original=fresh().loadPlayerState();
  fresh().saveWorld(LocalWorld.create('HEADLESS',40,24,{itemLookup}));
  fresh().savePlayerState(new Map([[18,1],[32,1],[1226,3],[98,1]]),{},
    {instantBreak:false,feedbackSounds:false},null,{level:125},0,0,null);
  let c=await connect();await c.waitInventory(0);
  const place=async()=>{c.send(TankPacket.from({type:0,xPos:64,yPos:64}));const mark=c.received.length;c.tile(1226,3,2);await c.waitInventory(mark);
    const packet=await c.waitTile(mark,3,2);assert.equal(packet.subarray(60).toString('hex'),'ca04000000000000');};
  await place();
  let observer=await connect({serverPorts:c.ports,localName:'EyeObserver'});await observer.waitInventory(0);
  // A forwarded movement acknowledges processing and proves closed contact is safe.
  let mark=c.received.length, otherMark=observer.received.length;
  c.send(TankPacket.from({type:0,xPos:96,yPos:64}));
  await observer.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===0&&p.readFloatLE(28)===96,'closed Eye movement',otherMark);
  assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==='OnKilled'),false);
  c.send(TankPacket.from({type:0,xPos:64,yPos:64}));
  mark=c.received.length;otherMark=observer.received.length;c.tile(18,3,2);
  await waitPunchDamage(c,mark,3,2);await waitPunchDamage(observer,otherMark,3,2);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).flags,0x40);
  assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===5),false,'damage retains native cracks');
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).flags,0x40);
  observer=await connect({serverPorts:c.ports,localName:'EyeObserver'});await observer.waitInventory(0);
  mark=c.received.length;otherMark=observer.received.length;c.send(TankPacket.from({type:0,xPos:96,yPos:64}));
  await c.waitVariant('OnKilled',mark);await c.waitVariant('OnSetPos',mark);await observer.waitVariant('OnKilled',otherMark);
  c.send(TankPacket.from({type:0,xPos:64,yPos:64}));
  // Restart clears transient cracks, so all six new hits are required.
  for(const [tool,hits] of [[0,6],[98,5]]) {
    if(tool){mark=c.received.length;c.send(TankPacket.from({type:10,info:tool}));await c.waitInventory(mark);await place();}
    for(let n=1;n<=hits;n++) {
      mark=c.received.length;c.tile(18,3,2);
      if(n<hits){await waitPunchDamage(c,mark,3,2);const tile=fresh().loadWorld('HEADLESS').tileAt(3,2);assert.equal(tile.fg,1226);assert.equal(Boolean(tile.flags&0x40),Boolean((tool?0:1)^(n%2)));}
      else {await c.waitTile(mark,3,2);await c.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===3&&p.readInt32LE(24)===18,'Evil Eye destruction',mark);}
    }
  }
  // Private visitors cannot toggle a protected eye.
  await stopServer();const locked=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  applyBasicTileAction(locked.tileAt(30,0),itemLookup.byID.get(242),{world:locked,playerUserID:2});
  applyBasicTileAction(locked.tileAt(3,2),itemLookup.byID.get(1226),{world:locked});
  fresh().saveWorld(locked);c=await connect();await c.waitInventory(0);c.send(TankPacket.from({type:0,xPos:64,yPos:64}));
  mark=c.received.length;c.tile(18,3,2);await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('permission'));
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).flags,0);
  assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===8),false);
  await stopServer();
  fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('Evil Eye: owned no-extra placement, safe closed contact, shared native punch/crack toggles, active-state restart, contact death/respawn and observer broadcast, six fist/five Pickaxe destruction and private visitor rejection');
}

async function runAcidChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}), original=fresh().loadPlayerState();
  fresh().saveWorld(LocalWorld.create('HEADLESS',40,24,{itemLookup}));
  fresh().savePlayerState(new Map([[18,1],[32,1],[726,3],[98,1],[250,1]]),{},
    {instantBreak:false,feedbackSounds:false},null,{level:125},0,0,null);
  let c=await connect();await c.waitInventory(0);
  const place=async()=>{c.send(TankPacket.from({type:0,xPos:64,yPos:64}));const mark=c.received.length;c.tile(726,3,2);await c.waitInventory(mark);
    const packet=await c.waitTile(mark,3,2);assert.equal(packet.subarray(60).toString('hex'),'d602000000000000');};
  await place();
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).fg,726);
  c.send(TankPacket.from({type:0,xPos:64,yPos:64}));
  for(const [tool,hits] of [[0,4],[98,3]]) {
    if(tool) {const mark=c.received.length;c.send(TankPacket.from({type:10,info:tool}));await c.waitInventory(mark);await place();}
    for(let n=1;n<=hits;n++) {
      const mark=c.received.length;c.tile(18,3,2);
      if(n<hits) {await waitPunchDamage(c,mark,3,2);assert.equal(fresh().loadWorld('HEADLESS').tileAt(3,2).fg,726);}
      else {await c.waitTile(mark,3,2);await c.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===3&&p.readInt32LE(24)===18,'Acid destruction event',mark);}
    }
  }
  await place();
  for(const shoes of [0,250]) {
    if(shoes) {const mark=c.received.length;c.send(TankPacket.from({type:10,info:shoes}));await c.waitInventory(mark);}
    const start=c.received.length;
    for(let hit=1;hit<=5;hit++) {
      const mark=c.received.length;c.send(TankPacket.from({type:0,state:0x10000000,xPos:80,yPos:64}));
      if(hit<5) await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes(`acid contact: ${10-hit*2}/10`));
      else await c.waitVariant('OnKilled',mark);
    }
    assert.equal(c.received.slice(start).filter(p=>variantValues(p)[0]==='OnKilled').length,1);
  }
  await stopServer();
  fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push('Acid: owned placement uses literal no-extra wire format, restart retains item 726, four fist/three Pickaxe hits and native destruction event, separate acid contact bit causes fifth-hit death with or without fireproof boots');
}

async function runFarmingXPChecks() {
  const fresh = () => new LocalSandboxStore(dataDirectory, {itemLookup});
  const original = fresh().loadPlayerState();
  const originalEffects = fresh().loadTemporaryEffects();
  const world = LocalWorld.create('HEADLESS', 40, 24, {itemLookup});
  for (let x=3;x<=14;x++) Object.assign(world.tileAt(x,2), {fg:0,bg:0,parent:0,flags:0,extra:null});
  Object.assign(world.tileAt(3,2), {fg:2,bg:14});
  world.tileAt(4,2).fg=626;
  for (const x of [5,6,12,13]) Object.assign(world.tileAt(x,2), {fg:627,
    extra:{kind:'seed',placedAtMs:x===6?Date.now():0,fruitCount:3,willSpawnSeed:false}});
  Object.assign(world.tileAt(7,2), {fg:202,extra:createWorldLockExtra({ownerUserID:1})});
  Object.assign(world.tileAt(8,0), {fg:202,extra:createWorldLockExtra({ownerUserID:2})});
  Object.assign(world.tileAt(8,2), {fg:2,parent:8});
  world.tileAt(11,2).fg=2;
  fresh().saveWorld(world);
  fresh().savePlayerState(new Map([[18,1],[32,1],[2,2],[8908,1]]), {},
    {instantBreak:false,feedbackSounds:false}, null, {level:2}, 0, 0, {level:2,xp:299});
  fresh().saveTemporaryEffects(new Map());
  let c=await connect(); await c.waitInventory(0);
  const observer=await connect({serverPorts:c.ports,localName:'FarmObserver'});await observer.waitInventory(0);
  const elsewhere=await connect({serverPorts:c.ports,localName:'FarmElsewhere',worldName:'FARMELSE'});await elsewhere.waitInventory(0);
  const observerMark=observer.received.length, elsewhereMark=elsewhere.received.length;
  const move = x => c.send(TankPacket.from({type:0,xPos:x*32,yPos:64}));
  const status = async xp => {
    const mark=c.received.length;c.chat('/status');
    await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes(`XP: ${xp} / 550`));
    assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp});
  };
  const punch = async (x, breaks=false) => {
    move(x);const mark=c.received.length;c.tile(18,x,2);
    if (breaks) await c.waitTile(mark,x,2);else await waitPunchDamage(c,mark,x,2);
    return mark;
  };
  await punch(3);await punch(3);
  assert.deepEqual(fresh().loadPlayerState().progression,{level:2,xp:299});
  const levelMark=await punch(3,true);
  await c.waitVariant('OnTalkBubble',levelMark,v=>v[2].includes('is now level 3!'));
  await observer.waitVariant('OnTalkBubble',observerMark,v=>v[2].includes('is now level 3!'));
  await status(0);
  assert.equal(elsewhere.received.slice(elsewhereMark).some(p=>variantValues(p)[0]==='OnTalkBubble'),false);
  await punch(3);await punch(3);await punch(3,true);await status(1);
  await punch(3,true);await status(1); // Replayed empty punch.
  for(let n=1;n<=7;n++) await punch(4,n===7);
  await status(5); // Rarity 15: four XP, not ceil(15/5).
  await punch(5,true);await status(9);
  assert.ok(fresh().loadWorld('HEADLESS').droppedObjects.some(o=>o.itemID===626&&o.count===3));
  await punch(5,true);await status(9);
  for(let n=1;n<=20;n++) await punch(6,n===20);
  await status(9); // Destroying an immature tree is not harvesting.
  for(let n=1;n<=10;n++) await punch(7,n===10);
  await status(9); // Permanent/special auto-pickup lock.
  const denied=await punch(8,true);await c.waitVariant('OnConsoleMessage',denied,v=>v[1].includes('permission'));await status(9);
  move(10);let mark=c.received.length;c.tile(2,10,2);await c.waitInventory(mark);await status(9);
  // Recovery must roll XP forward with the removed block, never separately.
  await punch(11);await punch(11);
  const blockedPlayer=fresh().playerPath('player.json')+'.tmp';mkdirSync(blockedPlayer);
  mark=c.received.length;c.tile(18,11,2);await until(()=>child?.exitCode!==null,'farming XP player-save failure');assert.equal(child.exitCode,1);
  assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&[5,14].includes(p[4])),false);
  await stopServer();rmSync(blockedPlayer,{recursive:true});c=await connect();await c.waitInventory(0);await status(10);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(11,2).fg,0);
  await punch(11,true);await status(10);
  // The ordinary ground-loot harvest now uses the same durable XP transaction.
  const blockedWorld=fresh().worldPath('HEADLESS')+'.tmp';mkdirSync(blockedWorld);
  move(12);mark=c.received.length;c.tile(18,12,2);await until(()=>child?.exitCode!==null,'farming XP world-save failure');assert.equal(child.exitCode,1);
  assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&[5,14].includes(p[4])),false);
  await stopServer();rmSync(blockedWorld,{recursive:true});c=await connect();await c.waitInventory(0);await status(14);
  assert.equal(fresh().loadWorld('HEADLESS').tileAt(12,2).fg,0);
  await punch(12,true);await status(14);
  mark=c.received.length;c.send(TankPacket.from({type:10,info:8908}));await c.waitInventory(mark);
  await punch(13,true);await status(18);
  assert.equal(fresh().loadPlayerState().inventory.get(626),3);
  await stopServer();c=await connect();await c.waitInventory(0);await status(18);
  await stopServer();
  fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  fresh().saveTemporaryEffects(originalEffects);
  checks.push('base farming XP: finishing foreground/background punches, rarity formula, mature ground/Basket harvest, no partial/replayed/denied/immature/special/placement credit, same-world level-up, failed world/player writes recover rewards and XP once, restart');
}

async function runProviderXPChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup}),original=fresh().loadPlayerState();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  for(const x of [3,4,5,8])Object.assign(world.tileAt(x,2),{fg:866,bg:0,flags:0,parent:x===5?6:0,extra:{kind:'provider',placedAtMs:x===4?Date.now():1000}});
  Object.assign(world.tileAt(6,0),{fg:202,bg:0,flags:0,parent:0,extra:createWorldLockExtra({ownerUserID:2})});
  fresh().saveWorld(world);fresh().savePlayerState(new Map([[18,1],[32,1]]),{},{feedbackSounds:false},null,{level:2},0,0,{level:2,xp:299});
  let c=await connect();await c.waitInventory(0);
  const move=x=>c.send(TankPacket.from({type:0,state:0,xPos:x*32,yPos:64}));
  move(3);let mark=c.received.length;c.tile(18,3,2);await c.waitVariant('OnTalkBubble',mark,v=>v[2].includes('is now level 3!'));await c.waitTile(mark,3,2);
  const rewarded=fresh().loadWorld('HEADLESS');assert.equal(rewarded.droppedObjects.length,1);assert.equal(rewarded.droppedObjects[0].itemID,868);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:0});
  for(const x of [3,4,5]){move(x);mark=c.received.length;c.tile(18,x,2);await c.waitVariant('OnConsoleMessage',mark,v=>/charge time|permission/.test(v[1]));assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:0});assert.equal(fresh().loadWorld('HEADLESS').droppedObjects.length,1);}
  await stopServer();c=await connect();await c.waitInventory(0);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:0});
  const blocked=fresh().playerPath('player.json')+'.tmp';mkdirSync(blocked);move(8);mark=c.received.length;c.tile(18,8,2);await until(()=>child?.exitCode!==null,'provider XP save failure');assert.equal(child.exitCode,1);
  assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===14),false);
  await stopServer();rmSync(blocked,{recursive:true});c=await connect();await c.waitInventory(0);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:1});assert.equal(fresh().loadWorld('HEADLESS').droppedObjects.length,2);
  move(8);mark=c.received.length;c.tile(18,8,2);await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('charge time'));assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:1});await stopServer();
  fresh().savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  assert.deepEqual(fresh().loadPlayerState(),original);
  checks.push('provider XP: successful reward/cooldown/level commit together; charging, repeated and unauthorized punches grant no XP; failed save publishes no loot and restart recovers reward and XP once');
}

async function runFireXPChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const originalPlayer=fresh().loadPlayerState();
  const world=LocalWorld.create('HEADLESS',40,24,{itemLookup});
  for(const x of [3,4,5,6,8])Object.assign(world.tileAt(x,2),{fg:2,bg:0,flags:0x1000});
  fresh().saveWorld(world);fresh().savePlayerState(new Map([[18,1],[32,1],[3066,1]]),{hand:3066},{feedbackSounds:false},null,{level:2},0,0,{level:2,xp:299});
  let c=await connect();await c.waitInventory(0);
  const b=await connect({serverPorts:c.ports,localName:'XPObserver'});await b.waitInventory(0);
  const other=await connect({serverPorts:c.ports,localName:'XPElsewhere',worldName:'XPELSE'});await other.waitInventory(0);
  const move=x=>c.send(TankPacket.from({type:0,state:0,xPos:x*32,yPos:64}));
  const clients=[c,b,other],marks=clients.map(client=>client.received.length);
  move(3);
  c.tile(18,3,2);await c.waitTile(marks[0],3,2);
  for(const [i,client] of [c,b].entries()){
    await client.waitVariant('OnTalkBubble',marks[i],v=>v[2].includes('is now level 3!'));
    await client.waitVariant('OnConsoleMessage',marks[i],v=>v[1].includes('is now level 3!'));
    await client.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===17&&p.readFloatLE(40)===46,'level-up particle',marks[i]);
  }
  let mark=other.received.length;other.chat('/events');await other.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Use /event'));
  assert.equal(other.received.slice(marks[2]).some(p=>variantValues(p)[0]==='OnTalkBubble'||p.readUInt32LE(0)===4&&p[4]===17&&p.readFloatLE(40)===46),false);
  assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:0});
  move(3);mark=c.received.length;c.tile(18,3,2);c.chat('/status');await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('XP: 0 / 550'));assert.equal(fresh().loadPlayerState().firesExtinguished,1);
  move(4);mark=c.received.length;c.tile(18,4,2);await c.waitTile(mark,4,2);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:1});
  await stopServer();c=await connect();await c.waitInventory(0);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:1});
  const blocked=fresh().playerPath('player.json')+'.tmp';mkdirSync(blocked);move(5);mark=c.received.length;c.tile(18,5,2);await until(()=>child?.exitCode!==null,'failed fire XP save stops server');assert.equal(child.exitCode,1);
  assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==='OnConsoleMessage'&&variantValues(p)[1].includes('Fire extinguished.')),false);
  await stopServer();rmSync(blocked,{recursive:true});c=await connect();await c.waitInventory(0);assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:2});assert.equal(fresh().loadPlayerState().firesExtinguished,3);assert.equal(fresh().loadWorld('HEADLESS').tileAt(5,2).flags&0x1000,0);
  const status=async expected=>{const start=c.received.length;c.chat('/status');await c.waitVariant('OnConsoleMessage',start,v=>v[1].includes(expected));};
  // Missing buckets cannot earn credit, and filling ordinary air is not a fire.
  move(6);c.tile(822,6,2);await status('XP: 2 / 550');assert.equal(fresh().loadWorld('HEADLESS').tileAt(6,2).flags&0x1000,0x1000);
  mark=c.received.length;c.chat('/item 822 1');await c.waitInventory(mark);
  move(6);mark=c.received.length;c.tile(822,6,2);await c.waitInventory(mark);await status('XP: 3 / 550');assert.equal(fresh().loadPlayerState().inventory.has(822),false);assert.equal(fresh().loadPlayerState().firesExtinguished,4);
  move(6);c.tile(822,6,2);await status('XP: 3 / 550');assert.equal(fresh().loadPlayerState().firesExtinguished,4);
  mark=c.received.length;c.chat('/item 822 1');await c.waitInventory(mark);move(7);mark=c.received.length;c.tile(822,7,2);await c.waitInventory(mark);await status('XP: 3 / 550');
  mark=c.received.length;c.chat('/item 822 1');await c.waitInventory(mark);
  mkdirSync(blocked);move(8);mark=c.received.length;c.tile(822,8,2);await until(()=>child?.exitCode!==null,'failed bucket XP save stops server');assert.equal(child.exitCode,1);
  assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===9),false);
  await stopServer();rmSync(blocked,{recursive:true});c=await connect();await c.waitInventory(0);await status('XP: 4 / 550');assert.equal(fresh().loadPlayerState().inventory.has(822),false);assert.equal(fresh().loadPlayerState().firesExtinguished,5);assert.equal(fresh().loadWorld('HEADLESS').tileAt(8,2).flags&0x1000,0);await stopServer();
  checks.push('fire XP: hose and owned bucket base awards, level boundary, same-world feedback, missing-item/dry-tile/replay rejection, bucket debit and XP recovery together, restart and interrupted world/player recovery');
  // Later scenarios can seed creative profiles independently of this tracked
  // level fixture. Restore the complete original after-image explicitly.
  fresh().savePlayerState(originalPlayer.inventory,originalPlayer.clothing,originalPlayer.controls,originalPlayer.respawn,originalPlayer.profile,originalPlayer.gems,originalPlayer.firesExtinguished,originalPlayer.progression);
  assert.deepEqual(fresh().loadPlayerState(),originalPlayer);
}

async function runWideInventoryChecks() {
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const safe=items.filter(item=>isClientInventorySafeItem(item)&&![18,32,2,98].includes(item.id));
  const inventory=new Map([[18,1],[32,1],[2,1],...safe.slice(0,496).map(item=>[item.id,1]),[98,1]]);
  assert.equal(inventory.size,500);const extra=safe[496].id;
  fresh().savePlayerState(inventory,{hand:98},{feedbackSounds:false},null,{level:2},0,0,{level:2,xp:299});
  fresh().saveWorld(LocalWorld.create('HEADLESS',40,24,{itemLookup}));
  // Exercise both partial-write entry points before checking native equipment
  // flags and XP. Omitted fields must not reset this prepared player.
  fresh().savePlayerState(inventory);
  fresh().saveWorldAndPlayerState(fresh().loadWorld('HEADLESS'),{inventory});
  let c=await connect();let packet=await c.waitInventory(0);
  assert.equal(packet.readUInt32LE(61),500);assert.equal(packet.readUInt16LE(65),500);assert.equal(packet[67+499*4+3],1);
  assert.deepEqual(inventoryEntries(packet),inventory);
  const checkXPDisplay=async expected=>{
    let start=c.received.length;c.chat('/status');const status=await c.waitVariant('OnConsoleMessage',start,v=>v[1].includes("'s Status:"));assert.ok(variantValues(status)[1].includes(expected));
    start=c.received.length;c.chat('/profile');await c.waitVariant('OnDialogRequest',start,v=>v[1].includes('sandbox_profile'));
    start=c.received.length;c.send(TextPacket.from(2,'action|dialog_return\ndialog_name|sandbox_profile\nbuttonClicked|profile_info'));const info=await c.waitVariant('OnDialogRequest',start,v=>v[1].includes('sandbox_player_info'));assert.ok(variantValues(info)[1].includes(`add_smalltext|${expected}|left|`));
  };
  await checkXPDisplay('XP: 299 / 300 (1 to level 3)');
  let mark=c.received.length;c.chat(`/item ${extra} 1`);await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('inventory is full'));assert.deepEqual(fresh().loadPlayerState().inventory,inventory);
  // Spawn is on the Main Door; scatter can legally hit it on either dialog
  // open or confirmation. Exercise capacity from clear air, away from that edge.
  c.send(TankPacket.from({type:0,state:0,xPos:320,yPos:64}));
  mark=c.received.length;c.send(TextPacket.from(2,'action|drop\nitemID|2'));await c.waitVariant('OnDialogRequest',mark,v=>v[1].includes('local_inventory_drop'));
  c.send(TextPacket.from(2,'action|dialog_return\ndialog_name|local_inventory_drop\nbuttonClicked|inventory_drop_confirm\ninventory_amount|1'));
  const droppedInventory=inventoryEntries(await c.waitInventory(mark));assert.equal(droppedInventory.size,499);assert.equal(droppedInventory.has(2),false);
  const object=fresh().loadWorld('HEADLESS').droppedObjects.find(o=>o.itemID===2);assert.ok(object);
  mark=c.received.length;c.chat(`/item ${extra} 1`);assert.equal(inventoryEntries(await c.waitInventory(mark)).size,500);
  const collect=()=>c.send(TankPacket.from({type:11,state:0,info:object.uid,xPos:object.x,yPos:object.y,xPunch:droppedObjectPickupToken(object.x,object.y)}));
  mark=c.received.length;collect();await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('inventory is full'));assert.ok(fresh().loadWorld('HEADLESS').droppedObjects.some(o=>o.uid===object.uid));
  mark=c.received.length;c.chat(`/take ${extra}`);await c.waitInventory(mark);
  mark=c.received.length;collect();assert.deepEqual(inventoryEntries(await c.waitInventory(mark)),new Map([...inventory].filter(([id])=>id!==2).concat([[2,1]])));assert.equal(fresh().loadWorld('HEADLESS').droppedObjects.some(o=>o.uid===object.uid),false);
  const saved=fresh().loadPlayerState();assert.deepEqual(saved.progression,{level:2,xp:299});await stopServer();c=await connect();packet=await c.waitInventory(0);assert.equal(inventoryEntries(packet).size,500);assert.deepEqual(inventoryEntries(packet),saved.inventory);assert.equal(fresh().loadPlayerState().clothing.hand,98);assert.deepEqual(fresh().loadPlayerState().progression,saved.progression);await stopServer();
  for (const candidate of [new Map([...saved.inventory,[extra,1]]), new Map([...saved.inventory].filter(([id])=>id!==18).concat([[extra,1]]))]) {
    fresh().savePlayerState(candidate,saved.clothing,saved.controls,saved.respawn,saved.profile,saved.gems,saved.firesExtinguished);
    const bytes=readFileSync(fresh().playerPath("player.json"),"utf8");
    c=await connect({autoLogin:false});c.send(TextPacket.from(2,"protocol|225\ngame_version|5.55\ntankIDName|offline-headless"));
    await c.waitVariant("OnConsoleMessage",0,v=>v[1].includes("could not be loaded"));
    assert.equal(readFileSync(fresh().playerPath("player.json"),"utf8"),bytes);
    assert.equal(c.received.some(p=>p.readUInt32LE(0)===4&&p[4]===9),false);await stopServer();
  }
  fresh().savePlayerState(saved.inventory,saved.clothing,saved.controls,saved.respawn,saved.profile,saved.gems,saved.firesExtinguished);
  c=await connect();assert.deepEqual(inventoryEntries(await c.waitInventory(0)),saved.inventory);
  for(const level of [2,3]){
    mark=c.received.length;c.chat('/profile');await c.waitVariant('OnDialogRequest',mark,v=>v[1].includes('sandbox_profile'));
    mark=c.received.length;c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|sandbox_profile\nbuttonClicked|Save\nprofile_name|XP Keeper\nprofile_level|${level}\nprofile_skin|0xff224466`));await c.waitVariant('OnSetClothing',mark);
    assert.deepEqual(fresh().loadPlayerState().progression,level===2?{level:2,xp:299}:null);
    assert.equal(fresh().loadPlayerState().profile.level,level);
    await checkXPDisplay(level===2?'XP: 299 / 300 (1 to level 3)':'XP: Unknown');
  }
  await stopServer();c=await connect();await c.waitInventory(0);assert.equal(fresh().loadPlayerState().progression,null);await checkXPDisplay('XP: Unknown');await stopServer();
  checks.push('500-slot inventory: v1 16-bit count and equipped flags past 255, complete login/restart, full grant rejection, drop frees final slot, refill blocks collection without loss, freed slot restores collection, oversized or tool-overflow login preserves saved bytes and succeeds after repair');
}

async function runProfileSharingChecks() {
  const registry=new LocalIdentityRegistry(dataDirectory),names=['offline-headless','SharingOther'],ids=names.map(n=>registry.resolve(n).identity.userID);
  const stores=ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}));
  const paths=stores.map(s=>s.playerPath('profile-sharing.json'));
  for(const [i,path] of paths.entries()){mkdirSync(stores[i].playerDirectory(),{recursive:true});writeFileSync(path,JSON.stringify({schema:1,showAge:false,showHome:false}));writeFileSync(stores[i].playerPath('home-world.json'),JSON.stringify({schema:1,world:'SHAREHOME'}));}
  let a=await connect();await a.waitInventory(0);let b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);
  const avatar=c=>Number(/netID\|(\d+)/.exec(variantValues(c.received.find(p=>{const v=variantValues(p);return v[0]==='OnSpawn'&&v[1].includes('type|local');}))[1])[1]);
  const page=async(c,send,predicate)=>{const mark=c.received.length;send();return variantValues(await c.waitVariant('OnDialogRequest',mark,v=>predicate(v[1])))[1];};
  const inspect=()=>page(b,()=>b.send(TextPacket.from(2,`action|wrench\nnetid|${avatar(a)}`)),s=>s.includes('end_dialog|popup|'));
  const open=()=>page(a,()=>a.send(TextPacket.from(2,'action|dialog_return\ndialog_name|sandbox_player_dashboard\nbuttonClicked|open_personlize_profile')),s=>s.includes('end_dialog|personalize_profile|'));
  const submit=(dialog,button,age='1',home='1',name='personalize_profile')=>a.send(TextPacket.from(2,`action|dialog_return\ndialog_name|${name}\npersonalize_token|${/personalize_token\|([^\n]+)/.exec(dialog)[1]}\nbuttonClicked|${button}\ncheckbox_show_account_age|${age}\ncheckbox_show_homeworld|${home}`));
  assert.doesNotMatch(await inspect(),/Local account age|Home world/);
  let dialog=await open();const before=readFileSync(paths[0],'utf8');
  dialog=await page(a,()=>submit(dialog,'preview'),s=>s.includes('end_dialog|personalize_preview|'));
  assert.match(dialog,/Local account age:/);assert.match(dialog,/Home world: SHAREHOME/);assert.equal(readFileSync(paths[0],'utf8'),before);assert.doesNotMatch(await inspect(),/Home world/);
  dialog=await page(a,()=>submit(dialog,'back','1','1','personalize_preview'),s=>s.includes('end_dialog|personalize_profile|'));
  await page(a,()=>submit(dialog,'save'),s=>s.includes('end_dialog|sandbox_player_dashboard|'));
  assert.equal(JSON.parse(readFileSync(paths[0])).showHome,true);assert.equal(JSON.parse(readFileSync(paths[1])).showHome,false);
  assert.match(await inspect(),/Home world: SHAREHOME/);
  dialog=await open();await page(a,()=>submit(dialog,'discard','0','0'),s=>s.includes('end_dialog|sandbox_player_dashboard|'));assert.equal(JSON.parse(readFileSync(paths[0])).showHome,true);
  // A previously issued home button cannot reveal a home after sharing is disabled.
  await inspect();dialog=await open();await page(a,()=>submit(dialog,'save','0','0'),s=>s.includes('end_dialog|sandbox_player_dashboard|'));
  let mark=b.received.length;b.send(TextPacket.from(2,`action|dialog_return\ndialog_name|popup\nnetID|${avatar(a)}\nbuttonClicked|visit_home_world`));b.chat('/who');await b.waitVariant('OnConsoleMessage',mark,v=>v[1].includes("Who's in"));assert.equal(b.received.slice(mark).some(p=>variantValues(p)[0]==='OnSpawn'),false);
  dialog=await open();await page(a,()=>submit(dialog,'save'),s=>s.includes('end_dialog|sandbox_player_dashboard|'));await inspect();
  mark=b.received.length;b.send(TextPacket.from(2,`action|dialog_return\ndialog_name|popup\nnetID|${avatar(a)}\nbuttonClicked|visit_home_world`));await b.waitInventory(mark);await b.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Welcome to SHAREHOME'));
  await stopServer();a=await connect();await a.waitInventory(0);b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);assert.match(await inspect(),/Home world: SHAREHOME/);
  dialog=await open();const committed=readFileSync(paths[0],'utf8');mkdirSync(paths[0]+'.tmp');submit(dialog,'save','0','0');await until(()=>child?.exitCode!==null,'failed sharing save terminates server');assert.equal(child.exitCode,1);assert.equal(readFileSync(paths[0],'utf8'),committed);await stopServer();rmSync(paths[0]+'.tmp',{recursive:true});
  writeFileSync(paths[0],'{}');a=await connect({autoLogin:false});a.send(TextPacket.from(2,`protocol|225\ngame_version|5.55\ntankIDName|${names[0]}`));await a.waitVariant('OnConsoleMessage',0,v=>v[1].includes('could not be loaded'));await stopServer();writeFileSync(paths[0],committed);
  checks.push('profile personalization: hidden defaults, unsaved preview, explicit save/discard, independent identities, current sharing guards home visits, restart persistence, failed-save preservation and corrupt-profile rejection');
}

async function runPlayerActivityChecks() {
  const registry=new LocalIdentityRegistry(dataDirectory),names=["offline-headless","ActivityOther"],ids=names.map(name=>registry.resolve(name).identity.userID);
  const stores=ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID})),paths=stores.map(store=>store.playerPath("player-activity.json"));
  for(const [i,path] of paths.entries()){mkdirSync(stores[i].playerDirectory(),{recursive:true});writeFileSync(path,JSON.stringify({schema:1,totalMs:(i+1)*3600000,trackingSince:Date.UTC(2026,0,1)}));}
  const info=async c=>{const mark=c.received.length;c.send(TextPacket.from(2,"action|dialog_return\ndialog_name|sandbox_player_dashboard\nbuttonClicked|dashboard_info"));return variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|sandbox_player_info|")))[1];};
  let a=await connect();await a.waitInventory(0);let b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);
  assert.match(await info(a),/Tracked playtime: 1\.00 hours/);assert.match(await info(b),/Tracked playtime: 2\.00 hours/);assert.match(await info(a),/Tracking since: 2026-01-01/);
  const creationDates=names.map(name=>registry.resolve(name).identity.createdAt);
  const checkAge=async(c,index)=>{const createdAt=creationDates[index];const label=createdAt===null?"Unknown (legacy profile)":`${Math.floor(Date.now()/86400000)-Math.floor(createdAt/86400000)} days`;assert.ok((await info(c)).includes(`Local account age: ${label}`));};
  await checkAge(a,0);await checkAge(b,1);
  let mark=b.received.length;a.disconnect();await b.waitVariant("OnRemove",mark);a.close();const saved=JSON.parse(readFileSync(paths[0]));assert.ok(saved.totalMs>3600000);assert.ok(saved.totalMs<3610000);assert.equal(JSON.parse(readFileSync(paths[1])).totalMs,7200000);
  a=await connect({serverPorts:b.ports});await a.waitInventory(0);assert.equal(JSON.parse(readFileSync(paths[0])).totalMs,saved.totalMs);assert.match(await info(a),/Tracked playtime: 1\.00 hours/);
  const before=readFileSync(paths[0],"utf8");mkdirSync(`${paths[0]}.tmp`);a.disconnect();await until(()=>child?.exitCode!==null,"failed activity close stops server");assert.equal(child.exitCode,1);assert.equal(readFileSync(paths[0],"utf8"),before);await stopServer();rmSync(`${paths[0]}.tmp`,{recursive:true});
  a=await connect();await a.waitInventory(0);assert.equal(JSON.parse(readFileSync(paths[0])).totalMs,saved.totalMs);await checkAge(a,0);assert.deepEqual(names.map(name=>registry.resolve(name).identity.createdAt),creationDates);await stopServer();
  writeFileSync(paths[0],"{}");a=await connect({autoLogin:false});a.send(TextPacket.from(2,`protocol|225\ngame_version|5.55\ntankIDName|${names[0]}`));await a.waitVariant("OnConsoleMessage",0,v=>v[1].includes("could not be loaded"));assert.equal(readFileSync(paths[0],"utf8"),"{}");await stopServer();writeFileSync(paths[0],before);
  checks.push("tracked playtime: independent persisted totals in Player Info, tracking date, disconnect save, reconnect without offline accrual, failed save preserves previous total, corrupt-profile login rejected");
}

async function runHomeWorldChecks() {
  const registry=new LocalIdentityRegistry(dataDirectory),names=["offline-headless","HomeOther"],ids=names.map(name=>registry.resolve(name).identity.userID);
  const paths=ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}).playerPath("home-world.json"));
  for(const path of paths){mkdirSync(join(path,".."),{recursive:true});writeFileSync(path,JSON.stringify({schema:1,world:null}));}
  let a=await connect();await a.waitInventory(0);let b=await connect({serverPorts:a.ports,localName:names[1],worldName:"HOMEOTHER"});await b.waitInventory(0);
  let selectorMark=a.received.length;a.send(TextPacket.from(2,"action|quit_to_exit"));await a.waitVariant("OnRequestWorldSelectMenu",selectorMark);
  selectorMark=a.received.length;a.send(TextPacket.from(2,"action|gohomeworld\nname|FORGED"));await a.waitVariant("OnDialogRequest",selectorMark,v=>v[1].includes("No Home World Set"));await a.waitVariant("OnFailedToEnterWorld",selectorMark);assert.equal(a.received.slice(selectorMark).some(p=>variantValues(p)[0]==="OnSpawn"),false);
  selectorMark=a.received.length;a.send(TextPacket.from(2,"action|join_request\nname|HEADLESS"));await a.waitInventory(selectorMark);
  let mark=a.received.length;a.chat("/home");await a.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("haven't set"));
  const set=async c=>{const mark=c.received.length;c.chat("/sethome");return variantValues(await c.waitVariant("OnTalkBubble",mark))[2];};
  assert.match(await set(a),/HEADLESS has been set/);assert.match(await set(b),/HOMEOTHER has been set/);
  const travel=async(c,name)=>{const mark=c.received.length;c.send(TextPacket.from(2,`action|join_request\nname|${name}`));await c.waitInventory(mark);};
  await travel(a,"HOMEAWAY");
  const openMyWorlds=async()=>{
    const avatar=Number(/netID\|(\d+)/.exec(variantValues(a.received.find(p=>{const v=variantValues(p);return v[0]==="OnSpawn"&&v[1].includes("type|local");}))[1])[1]);
    let mark=a.received.length;a.send(TextPacket.from(2,`action|wrench\nnetid|${avatar}`));await a.waitVariant("OnDialogRequest",mark,v=>v[1].includes("add_button|my_worlds|"));
    mark=a.received.length;a.send(TextPacket.from(2,"action|dialog_return\ndialog_name|sandbox_player_dashboard\nbuttonClicked|my_worlds"));return variantValues(await a.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|worlds_list|")))[1];
  };
  const selectHome=text=>a.send(TextPacket.from(2,`action|dialog_return\ndialog_name|worlds_list\nworlds_token|${/worlds_token\|([^\n]+)/.exec(text)[1]}\nbuttonClicked|world_HEADLESS`));
  let worldsPage=await openMyWorlds();assert.ok(worldsPage.includes("Your home world"));mark=a.received.length;selectHome(worldsPage);await a.waitInventory(mark);await a.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Welcome to HEADLESS"));
  worldsPage=await openMyWorlds();mark=a.received.length;selectHome(worldsPage);await a.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Cooldown active"));assert.equal(a.received.slice(mark).some(p=>variantValues(p)[0]==="OnSpawn"),false);
  selectorMark=a.received.length;a.send(TextPacket.from(2,"action|gohomeworld"));a.chat("/who");await a.waitVariant("OnConsoleMessage",selectorMark,v=>v[1].includes("Who's in"));assert.equal(a.received.slice(selectorMark).some(p=>variantValues(p)[0]==="OnSpawn"),false);
  selectorMark=a.received.length;a.send(TextPacket.from(2,"action|quit_to_exit"));await a.waitVariant("OnRequestWorldSelectMenu",selectorMark);
  selectorMark=a.received.length;a.send(TextPacket.from(2,"action|gohomeworld\nname|FORGED"));await a.waitInventory(selectorMark);await a.waitVariant("OnConsoleMessage",selectorMark,v=>v[1].includes("Welcome to HEADLESS"));
  mark=b.received.length;b.chat("/home");await b.waitInventory(mark);await b.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Welcome to HOMEOTHER"));
  await stopServer();a=await connect({worldName:"HOMEAWAY"});await a.waitInventory(0);assert.equal(JSON.parse(readFileSync(paths[0])).world,"HEADLESS");assert.equal(JSON.parse(readFileSync(paths[1])).world,"HOMEOTHER");
  selectorMark=a.received.length;a.send(TextPacket.from(2,"action|quit_to_exit"));await a.waitVariant("OnRequestWorldSelectMenu",selectorMark);mark=a.received.length;a.send(TextPacket.from(2,"action|gohomeworld"));await a.waitInventory(mark);assert.match(await set(a),/HEADLESS has been removed/);assert.equal(JSON.parse(readFileSync(paths[0])).world,null);
  await travel(a,"HOMEAWAY");assert.match(await set(a),/HOMEAWAY has been set/);
  const before=readFileSync(paths[0],"utf8");mkdirSync(`${paths[0]}.tmp`);mark=a.received.length;a.chat("/sethome");await until(()=>child?.exitCode!==null,"failed home save terminates server");assert.equal(child.exitCode,1);assert.equal(readFileSync(paths[0],"utf8"),before);assert.equal(a.received.slice(mark).some(p=>variantValues(p)[0]==="OnTalkBubble"),false);
  await stopServer();rmSync(`${paths[0]}.tmp`,{recursive:true});a=await connect();await a.waitInventory(0);mark=a.received.length;a.chat("/home");await a.waitInventory(mark);await a.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Welcome to HOMEAWAY"));
  mark=a.received.length;a.send(TextPacket.from(2,"action|quit_to_exit"));await a.waitVariant("OnRequestWorldSelectMenu",mark);mark=a.received.length;a.chat("/sethome");await a.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Enter a world"));assert.equal(JSON.parse(readFileSync(paths[0])).world,"HOMEAWAY");await stopServer();
  checks.push("personal home commands: self-Wrench My Worlds home entry with shared command cooldown, per-profile set/clear, lobby Home action with missing-home failure and authoritative target, command/selector cooldown distinction, active-world rejection, native bubbles, direct home travel, cooldown, restart, isolated saves and failure without success feedback");
}

async function runPersonalNavigationChecks() {
  const registry=new LocalIdentityRegistry(dataDirectory),names=["offline-headless","NavigationOther"],ids=names.map(name=>registry.resolve(name).identity.userID);
  const stores=ids.map(playerUserID=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID}));
  for(const store of stores)store.savePlayerState(new Map([[18,1],[32,1],[242,1]]),{},{instantBreak:true,feedbackSounds:false});
  // This fixture owns visit history; previous full-suite cases may have saved visits.
  for(const store of stores)writeFileSync(store.playerPath("world-history.json"),JSON.stringify({schema:1,recent:[]}));
  const history=id=>JSON.parse(readFileSync(stores[id].playerPath("world-history.json"),"utf8")).recent;
  for(const [index,name] of ["NAVOWN","NAVOTHER"].entries()) {
    const world=LocalWorld.create(name,40,24,{itemLookup});
    Object.assign(world.tileAt(30,0),{fg:242,extra:createWorldLockExtra({ownerUserID:ids[index]})});
    assert.equal(applyBasicTileAction(world.tileAt(2,2),itemLookup.byID.get(226),{world}).changed,true);world.tileAt(2,2).flags|=TILE_FLAG_IS_ON;stores[index].saveWorld(world);
  }
  let a=await connect();await a.waitInventory(0);let b=await connect({serverPorts:a.ports,localName:names[1],worldName:"NAVOTHER"});await b.waitInventory(0);
  const fields=(c,values)=>c.send(TextPacket.from(2,Object.entries(values).map(([k,v])=>`${k}|${v}`).join("\n")));
  const menu=async c=>{const mark=c.received.length;fields(c,{action:"enter_game"});return variantValues(await c.waitVariant("OnRequestWorldSelectMenu",mark))[1];};
  const travel=async(c,name)=>{const mark=c.received.length;fields(c,{action:"join_request",name});await c.waitInventory(mark);};
  const section=(text,label)=>text.split(`add_heading|${label}<CR>|`)[1]?.split("add_heading|")[0]??"";
  let text=await menu(a);assert.match(section(text,"My Worlds"),/floater\|NAVOWN\|/);assert.doesNotMatch(section(text,"My Worlds"),/NAVOTHER/);
  assert.doesNotMatch(text.split("add_heading|My Worlds")[0],/NAVOWN|NAVOTHER/);
  text=await menu(b);assert.match(section(text,"My Worlds"),/NAVOTHER/);assert.doesNotMatch(section(text,"My Worlds"),/NAVOWN/);assert.deepEqual(history(1),["NAVOTHER"]);
  let ownedMark=a.received.length;a.send(TextPacket.from(2,"action|wrench\nnetid|1"));await a.waitVariant("OnDialogRequest",ownedMark,v=>v[1].includes("add_button|my_worlds|"));
  ownedMark=a.received.length;a.send(TextPacket.from(2,"action|dialog_return\ndialog_name|sandbox_player_dashboard\nbuttonClicked|my_worlds"));
  const ownedDialog=variantValues(await a.waitVariant("OnDialogRequest",ownedMark,v=>v[1].includes("end_dialog|worlds_list|")))[1];assert.ok(ownedDialog.includes("world_NAVOWN"));assert.equal(ownedDialog.includes("world_NAVOTHER"),false);
  ownedMark=a.received.length;a.send(TextPacket.from(2,`action|dialog_return\ndialog_name|worlds_list\nworlds_token|${/worlds_token\|([^\n]+)/.exec(ownedDialog)[1]}\nbuttonClicked|world_NAVOWN`));await a.waitInventory(ownedMark);await a.waitVariant("OnConsoleMessage",ownedMark,v=>v[1].includes("Welcome to NAVOWN"));
  await travel(a,"NAVVISIT");await travel(a,"NAVOWN");assert.deepEqual(history(0),["HEADLESS","NAVVISIT","NAVOWN"]);
  text=await menu(a);const recent=section(text,"Recently Visited Worlds");assert.ok(recent.indexOf("NAVOWN")<recent.indexOf("NAVVISIT"));assert.match(recent,/NAVOWN/);
  a.send(TankPacket.from({type:0,xPos:30*32,yPos:0}));let reachMark=a.received.length;a.chat('/events');await a.waitVariant('OnConsoleMessage',reachMark,v=>v[1].includes('Use /event'));
  let ownershipMark=a.received.length;a.tile(18,30,0);await a.waitTile(ownershipMark,30,0);
  text=await menu(a);assert.doesNotMatch(section(text,"My Worlds"),/NAVOWN/);
  ownershipMark=a.received.length;a.tile(242,30,0);await a.waitTile(ownershipMark,30,0);
  text=await menu(a);assert.match(section(text,"My Worlds"),/NAVOWN/);
  const before=history(0);let mark=a.received.length;fields(a,{action:"join_request",name:"BAD/NAME"});await a.waitVariant("OnRequestWorldSelectMenu",mark);assert.deepEqual(history(0),before);
  await stopServer();a=await connect({worldName:"NAVOWN"});await a.waitInventory(0);assert.deepEqual(history(0),before);text=await menu(a);assert.match(section(text,"Recently Visited Worlds"),/NAVVISIT/);
  const path=stores[0].playerPath("world-history.json"),bytes=readFileSync(path,"utf8");mkdirSync(`${path}.tmp`);mark=a.received.length;fields(a,{action:"join_request",name:"NAVFAILED"});
  await until(()=>child?.exitCode!==null,"failed history write stops entry");assert.equal(child.exitCode,1);assert.equal(readFileSync(path,"utf8"),bytes);assert.equal(a.received.slice(mark).some(p=>variantValues(p)[0]==="OnSpawn"),false);
  await stopServer();rmSync(`${path}.tmp`,{recursive:true});a=await connect({worldName:"NAVOWN"});await a.waitInventory(0);assert.deepEqual(history(0),before);await stopServer();
  writeFileSync(path,'{"schema":1,"recent":["BAD/NAME"]}');a=await connect({autoLogin:false});fields(a,{protocol:225,game_version:"5.55",tankIDName:names[0]});await a.waitVariant("OnConsoleMessage",0,v=>v[1].includes("could not be loaded"));assert.equal(a.received.some(p=>variantValues(p)[0]==="OnSuperMainStartAcceptLogonHrdxs47254722215a"),false);assert.equal(readFileSync(path,"utf8"),'{"schema":1,"recent":["BAD/NAME"]}');await stopServer();writeFileSync(path,bytes);
  a=await connect({worldName:"NAVOWN"});await a.waitInventory(0);await stopServer();
  checks.push("personal world navigation: self-Wrench owned-world button entry, owned worlds isolated by current owner and refreshed after live lock removal/replacement, jammed personal worlds remain accessible, unique recent arrivals and order survive restart, invalid travel omitted, failed saves publish no arrival, corrupt login history preserved");
}

async function runWorldDiscoveryChecks() {
  const store=new LocalSandboxStore(dataDirectory,{itemLookup});
  for(const name of ["LAB","HIDDENWORLD","PUBLICWORLD"]){const world=store.loadWorld(name);const tile=world.tileAt(2,2);Object.assign(tile,{fg:0,bg:0,flags:0,parent:0});delete tile.extra;
    assert.equal(applyBasicTileAction(tile,itemLookup.byID.get(226),{world}).changed,true);if(name!=="PUBLICWORLD")tile.flags|=TILE_FLAG_IS_ON;store.saveWorld(world);}
  const id=new LocalIdentityRegistry(dataDirectory).resolve("offline-headless").identity.userID;
  new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID:id}).savePlayerState(new Map([[18,1],[32,1]]),{},{instantBreak:false,feedbackSounds:false});
  let c=await connect();await c.waitInventory(0);
  const menu=async()=>{const mark=c.received.length;c.send(TextPacket.from(2,"action|enter_game"));return variantValues(await c.waitVariant("OnRequestWorldSelectMenu",mark))[1].split("add_heading|My Worlds")[0].split("add_heading|Recently Visited Worlds")[0];};
  const travel=async name=>{const mark=c.received.length;c.send(TextPacket.from(2,`action|join_request\nname|${name}`));await c.waitInventory(mark);};
  const moveToJammer=async()=>{c.send(TankPacket.from({type:0,xPos:2*32,yPos:2*32}));const mark=c.received.length;c.chat('/events');await c.waitVariant('OnConsoleMessage',mark,v=>v[1].includes('Use /event'));};
  let text=await menu();assert.doesNotMatch(text,/floater\|(?:LAB|HIDDENWORLD)\|/);assert.match(text,/floater\|PUBLICWORLD\|/);
  await travel("HIDDENWORLD");await moveToJammer();let mark=c.received.length;c.tile(18,2,2);await waitPunchDamage(c,mark,2,2);
  text=await menu();assert.match(text,/floater\|HIDDENWORLD\|/);assert.doesNotMatch(text,/floater\|LAB\|/);
  mark=c.received.length;c.tile(18,2,2);await waitPunchDamage(c,mark,2,2);text=await menu();assert.doesNotMatch(text,/floater\|HIDDENWORLD\|/);
  await stopServer();c=await connect();await c.waitInventory(0);text=await menu();assert.doesNotMatch(text,/floater\|(?:LAB|HIDDENWORLD)\|/);assert.match(text,/floater\|PUBLICWORLD\|/);
  await travel("LAB");await moveToJammer();mark=c.received.length;c.tile(18,2,2);await waitPunchDamage(c,mark,2,2);text=await menu();assert.match(text,/floater\|LAB\|/);
  await stopServer();checks.push("Signal Jammer world discovery: active saved worlds and LAB hidden, inactive worlds visible, direct entry allowed, live punch toggles refresh listings and restart preserves hiding");
}

async function runFriendBatchChecks() {
  const names=["offline-headless","BatchOnline","BatchOffline","BatchUntouched"],registry=new LocalIdentityRegistry(dataDirectory),ids=names.map(n=>registry.resolve(n).identity.userID),social=new LocalFriendshipStore(dataDirectory);
  for(const id of ids)new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID:id}).savePlayerState(new Map([[18,1],[32,1]]),{},{feedbackSounds:false},null,{displayName:`Batch${id}`},100,undefined,null);
  for(const id of ids.slice(1))social.change(ids[0],id,"add");
  social.change(ids[0],ids[1],"settings",{mute:true,blockTrade:false});
  const settings=id=>friendshipSettings(social.load(),ids[0],id);
  let a=await connect();await a.waitInventory(0);let b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);
  const fields=values=>a.send(TextPacket.from(2,Object.entries(values).map(([k,v])=>`${k}|${v}`).join("\n")));
  const dialog=async(mark,name)=>variantValues(await a.waitVariant("OnDialogRequest",mark,v=>v[1].includes(`end_dialog|${name}|`)))[1];
  const reply=(text,buttonClicked,extras={})=>fields({action:"dialog_return",dialog_name:/end_dialog\|([^|]+)/.exec(text)[1],friend_token:/friend_token\|([^\n]+)/.exec(text)[1],buttonClicked,...extras});
  const open=async()=>{let mark=a.received.length;fields({action:"friends"});let text=await dialog(mark,"friends");assert.ok(text.includes("Edit Friends"));mark=a.received.length;reply(text,"all_friends");return dialog(mark,"all_friends");};
  const select=async operation=>{const text=await open(),mark=a.received.length;reply(text,operation,{[`cf_${ids[1]}`]:1,[`cf_${ids[2]}`]:1});return dialog(mark,"friend_batch_confirm");};
  const confirm=async operation=>{const text=await select(operation),mark=a.received.length;reply(text,"confirm");await dialog(mark,"all_friends");return text;};
  const fence=async()=>{const mark=a.received.length;a.chat("/who");await a.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Who's in"));};
  let text=await open();assert.ok(text.includes("BatchOffline"));let mark=a.received.length;reply(text,"remove");await dialog(mark,"friend_batch_confirm");assert.ok(settings(ids[1]));
  text=await open();reply(text,"remove",{cf_2147483647:1});await fence();assert.ok(settings(ids[1]));
  text=await select("remove");reply(text,"Close");await fence();assert.ok(settings(ids[1]));
  text=await select("remove");reply(text,"confirm",{friend_token:"forged"});await fence();assert.ok(settings(ids[1]));
  const replay=await confirm("mute");assert.equal(settings(ids[1]).mute,false);assert.equal(settings(ids[2]).mute,true);assert.equal(settings(ids[3]).mute,false);
  reply(replay,"confirm");await fence();assert.equal(settings(ids[1]).mute,false);assert.equal(settings(ids[2]).mute,true);
  await confirm("block_trade");for(const id of ids.slice(1,3)){assert.equal(settings(id).blockTrade,true);assert.equal(friendshipSettings(social.load(),id,ids[0]).blockTrade,false);}
  text=await select("remove");mark=a.received.length;fields({action:"join_request",name:"BATCHOTHER"});await a.waitInventory(mark);reply(text,"confirm");await fence();assert.ok(settings(ids[1]));
  await stopServer();a=await connect();await a.waitInventory(0);b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);
  assert.equal(settings(ids[1]).blockTrade,true);assert.equal(settings(ids[2]).mute,true);
  text=await select("remove");const before=readFileSync(social.path,"utf8");mkdirSync(`${social.path}.tmp`);mark=b.received.length;reply(text,"confirm");
  await until(()=>child?.exitCode!==null,"failed batch write terminates server");assert.equal(child.exitCode,1);assert.equal(readFileSync(social.path,"utf8"),before);assert.equal(b.received.slice(mark).some(p=>variantValues(p)[0]==="OnConsoleMessage"&&variantValues(p)[1].includes("removed you")),false);
  await stopServer();rmSync(`${social.path}.tmp`,{recursive:true});a=await connect();await a.waitInventory(0);b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);
  mark=b.received.length;await confirm("remove");await b.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("removed you"));
  for(const id of ids.slice(1,3)){assert.equal(settings(id),null);assert.equal(friendshipSettings(social.load(),id,ids[0]),null);}assert.ok(settings(ids[3]));
  await stopServer();a=await connect();await a.waitInventory(0);assert.equal(settings(ids[2]),null);assert.ok(settings(ids[3]));await stopServer();
  checks.push("native selected-friend batch controls: mixed mute toggles, directional trade blocks, offline selection, empty/forged/canceled/replayed/traveled confirmations, atomic failed saves, online/offline bilateral removal and restart");
}

async function runFriendNotificationChecks() {
  const names=["offline-headless","AlertFriend","AlertObserver"],registry=new LocalIdentityRegistry(dataDirectory),ids=names.map(n=>registry.resolve(n).identity.userID);
  const social=new LocalFriendshipStore(dataDirectory);
  for(const id of ids)new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID:id}).savePlayerState(new Map([[18,1],[32,1]]),{},{feedbackSounds:id===ids[0]},null,{displayName:`Alert${id}`},100,undefined,null);
  social.change(ids[0],ids[1],"add");social.change(ids[0],ids[1],"settings",{mute:true,blockTrade:false});
  social.changeOptions(ids[0],{showLocation:true,notifications:true});
  const initial=social.load();for(const pair of initial.pairs)pair.lastSeen=[10,20];social.write(social.path,initial);
  const seen=(observer,friend)=>{const pair=social.load().pairs.find(p=>p.users.includes(observer)&&p.users.includes(friend));return pair.lastSeen[pair.users.indexOf(observer)];};
  const fields=(c,text)=>c.send(TextPacket.from(2,text));
  const alerts=c=>c.received.filter(p=>{const v=variantValues(p);return v[0]==="OnConsoleMessage"&&v[1].includes("FRIEND ALERT:");});
  const sound=p=>p.readUInt32LE(0)===3&&/audio\/friend_log(?:on|off)\.wav/.test(p.subarray(4).toString());
  const fence=async c=>{const mark=c.received.length;c.chat("/who");await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Who's in"));};
  const offlineList=async client=>{
    let mark=client.received.length;fields(client,"action|friends");
    let text=variantValues(await client.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|friends|")))[1];
    mark=client.received.length;fields(client,`action|dialog_return\ndialog_name|friends\nfriend_token|${/friend_token\|([^\n]+)/.exec(text)[1]}\nbuttonClicked|friend_all`);
    return variantValues(await client.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|friends|")))[1];
  };
  let a=await connect();await a.waitInventory(0);
  let c=await connect({serverPorts:a.ports,localName:names[2]});await c.waitInventory(0);
  let b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);
  await a.waitVariant("OnConsoleMessage",0,v=>v[1].includes("FRIEND ALERT:")&&v[1].includes("logged on"));
  await a.waitPacket(sound,"friend login sound",0);assert.equal(alerts(a).length,1);assert.equal(alerts(c).length,0);
  fields(b,"action|enter_game");fields(b,"action|enter_game");let mark=b.received.length;fields(b,"action|join_request\nname|ALERTOTHER");await b.waitInventory(mark);
  await fence(a);assert.equal(alerts(a).length,1);
  const beforeLogout=Math.floor(Date.now()/1000);
  b.disconnect();await a.waitVariant("OnConsoleMessage",0,v=>v[1].includes("FRIEND ALERT:")&&v[1].includes("logged off"));b.close();
  await a.waitPacket(p=>sound(p)&&p.subarray(4).toString().includes("logoff"),"friend logout sound",0);assert.equal(alerts(a).length,2);
  assert.ok(seen(ids[0],ids[1])>=beforeLogout);assert.equal(seen(ids[1],ids[0]),20);
  assert.match(await offlineList(a),/\(\d+s\) AlertFriend \(offline\)/);
  mark=a.received.length;fields(a,"action|friends");
  let text=variantValues(await a.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|friends|")))[1];
  mark=a.received.length;fields(a,`action|dialog_return\ndialog_name|friends\nfriend_token|${/friend_token\|([^\n]+)/.exec(text)[1]}\nbuttonClicked|friends_options`);
  text=variantValues(await a.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|friends_options|")))[1];assert.ok(text.includes("checkbox_notifications|Show friend notifications|1"));
  mark=a.received.length;fields(a,`action|dialog_return\ndialog_name|friends_options\nfriend_token|${/friend_token\|([^\n]+)/.exec(text)[1]}\nbuttonClicked|save\ncheckbox_public|1\ncheckbox_notifications|0`);
  await a.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|friends|"));assert.equal(social.options(ids[0]).notifications,false);
  const savedSeen=seen(ids[0],ids[1]);
  await stopServer();a=await connect();await a.waitInventory(0);assert.equal(seen(ids[0],ids[1]),savedSeen);
  assert.match(await offlineList(a),/\(\d+s\) AlertFriend \(offline\)/);b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);await fence(a);
  assert.equal(alerts(a).length,0);assert.equal(a.received.some(sound),false);
  const quietLogout=Math.floor(Date.now()/1000);
  mark=a.received.length;b.disconnect();await a.waitVariant("OnRemove",mark);b.close();await fence(a);assert.equal(alerts(a).length,0);
  assert.ok(seen(ids[0],ids[1])>=quietLogout);
  await stopServer();social.changeOptions(ids[0],{showLocation:true,notifications:true});
  const store=new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID:ids[0]}),saved=store.loadPlayerState();store.savePlayerState(saved.inventory,saved.clothing,{...saved.controls,feedbackSounds:false},null,saved.profile,saved.gems);
  social.change(ids[2],ids[0],"add");social.change(ids[2],ids[1],"add");
  a=await connect();await a.waitInventory(0);b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);await fence(a);assert.equal(alerts(a).length,1);assert.equal(a.received.some(sound),false);
  c=await connect({serverPorts:a.ports,localName:names[2]});await c.waitInventory(0);
  a.disconnect();b.disconnect();await until(()=>alerts(c).length===2,"two simultaneous friend logouts");await fence(c);assert.equal(child.exitCode,null);
  a.close();b.close();await stopServer();
  const failureFixture=social.load();for(const pair of failureFixture.pairs)pair.lastSeen=[10,20];social.write(social.path,failureFixture);
  a=await connect();await a.waitInventory(0);b=await connect({serverPorts:a.ports,localName:names[1]});await b.waitInventory(0);
  const ledgerBefore=readFileSync(social.path,"utf8");mkdirSync(`${social.path}.tmp`);mark=a.received.length;b.disconnect();
  await until(()=>child?.exitCode!==null,"failed last-seen write terminates server");assert.equal(child.exitCode,1);
  assert.equal(readFileSync(social.path,"utf8"),ledgerBefore);assert.equal(a.received.slice(mark).some(p=>variantValues(p)[0]==="OnConsoleMessage"&&variantValues(p)[1].includes("logged off")),false);
  await stopServer();rmSync(`${social.path}.tmp`,{recursive:true});
  checks.push("friend login/logout notifications: once per connection, travel suppression, nonfriend exclusion, mute independence, native sound packets, saved notification checkbox, restart, silent feedback, simultaneous disconnect, directional last-seen persistence, offline elapsed labels, failed-save suppression");
}

async function runFriendMenuChecks() {
  const names=["offline-headless","MenuFriend","OfflineFriend"], registry=new LocalIdentityRegistry(dataDirectory),ids=names.map(name=>registry.resolve(name).identity.userID);
  const fresh=id=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID:id}),social=new LocalFriendshipStore(dataDirectory);
  for(const id of ids)fresh(id).savePlayerState(new Map([[18,1],[32,1],[2,10]]),{},{feedbackSounds:false},null,{displayName:`Menu${id}`},100,undefined,null);
  social.change(ids[0],ids[1],"add");social.change(ids[0],ids[2],"add");
  for(const [a,b] of [[ids[0],ids[1]],[ids[1],ids[0]]])social.change(a,b,"settings",{mute:false,blockTrade:false});
  const before=ids.map(id=>fresh(id).loadPlayerState());
  let a=await connect(),b=await connect({serverPorts:a.ports,localName:names[1]});await a.waitInventory(0);await b.waitInventory(0);
  const fields=(client,values)=>{const header=Buffer.alloc(4);header.writeUInt32LE(2);client.send(Buffer.concat([header,Buffer.from(`${Object.entries(values).map(([k,v])=>`${k}|${v}`).join("\n")}\0`,"utf8")]));};
  const fence=async client=>{const mark=client.received.length;client.tile(32,39,1);await client.waitTile(mark,39,1);};
  const dialog=async(mark,name)=>variantValues(await a.waitVariant("OnDialogRequest",mark,v=>v[1].includes(`end_dialog|${name}|`)))[1];
  const reply=(text,clicked,token=null)=>fields(a,{action:"dialog_return",dialog_name:/end_dialog\|([^|]+)/.exec(text)[1],friend_token:token??/friend_token\|([^\n]+)/.exec(text)[1],buttonClicked:clicked});
  const detail=async()=>{let mark=a.received.length;fields(a,{action:"friends",location:"pausemenu"});let text=await dialog(mark,"friends");mark=a.received.length;reply(text,"friend_all");text=await dialog(mark,"friends");assert.ok(text.includes(`friend_${ids[2]}`));mark=a.received.length;reply(text,`friend_${ids[1]}`);return dialog(mark,"friend_detail");};
  const confirmation=async operation=>{const text=await detail(),mark=a.received.length;reply(text,operation);return dialog(mark,"friend_confirm");};
  const change=async operation=>{const text=await confirmation(operation),mark=a.received.length;reply(text,"confirm");await dialog(mark,operation==="remove"?"friends":"friend_detail");return text;};
  const pm=p=>{const v=variantValues(p);return v[0]==="OnConsoleMessage"&&v[1].includes("_CT:[MSG]_");};
  const compose=async()=>{const text=await detail(),mark=a.received.length;reply(text,"msg");return dialog(mark,"friend_message");};
  const sendMessage=(text,message,clicked="send",token=null)=>fields(a,{action:"dialog_return",dialog_name:"friend_message",friend_token:token??/friend_token\|([^\n]+)/.exec(text)[1],buttonClicked:clicked,message,friendID:ids[2]});
  const travel=async(client,name)=>{const mark=client.received.length;fields(client,{action:"join_request",name});await client.waitInventory(mark);};
  await travel(b,"FRIENDOTHER");
  const openOptions=async client=>{
    let mark=client.received.length;fields(client,{action:"friends"});
    let text=variantValues(await client.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|friends|")))[1];
    mark=client.received.length;fields(client,{action:"dialog_return",dialog_name:"friends",friend_token:/friend_token\|([^\n]+)/.exec(text)[1],buttonClicked:"friends_options"});
    return variantValues(await client.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|friends_options|")))[1];
  };
  const saveOptions=(client,text,value,clicked="save",token=null)=>fields(client,{action:"dialog_return",dialog_name:"friends_options",friend_token:token??/friend_token\|([^\n]+)/.exec(text)[1],buttonClicked:clicked,checkbox_public:value});
  assert.ok((await detail()).includes("Online now in FRIENDOTHER"));
  let warpPage=await detail(),warpMark=a.received.length;
  reply(warpPage,"goto","forged");await fence(a);assert.equal(a.received.slice(warpMark).some(p=>variantValues(p)[0]==="OnSpawn"),false);
  await travel(b,"FRIENDLATEST");warpMark=a.received.length;reply(warpPage,"goto");await a.waitInventory(warpMark);
  await a.waitVariant("OnConsoleMessage",warpMark,v=>v[1].includes("Welcome to FRIENDLATEST"));
  warpPage=await detail();warpMark=a.received.length;reply(warpPage,"goto");await a.waitVariant("OnConsoleMessage",warpMark,v=>v[1].includes("already in"));
  assert.equal(a.received.slice(warpMark).some(p=>variantValues(p)[0]==="OnSpawn"),false);
  warpPage=await detail();warpMark=a.received.length;fields(b,{action:"quit_to_exit"});await a.waitVariant("OnRemove",warpMark);
  warpMark=a.received.length;reply(warpPage,"goto");await a.waitVariant("OnConsoleMessage",warpMark,v=>v[1].includes("not sharing a world"));
  assert.equal(a.received.slice(warpMark).some(p=>variantValues(p)[0]==="OnSpawn"),false);
  await travel(b,"FRIENDOTHER");await travel(a,"HEADLESS");warpMark=a.received.length;reply(warpPage,"goto");await fence(a);
  assert.equal(a.received.slice(warpMark).some(p=>variantValues(p)[0]==="OnSpawn"),false);
  let optionDialog=await openOptions(b);saveOptions(b,optionDialog,0,"Close");await fence(b);assert.equal(social.options(ids[1]).showLocation,true);
  optionDialog=await openOptions(b);saveOptions(b,optionDialog,0,"save","forged");await fence(b);assert.equal(social.options(ids[1]).showLocation,true);
  const visibleWarpPage=await detail();
  let optionsMark=b.received.length;saveOptions(b,optionDialog,0);await b.waitVariant("OnDialogRequest",optionsMark,v=>v[1].includes("end_dialog|friends|"));
  assert.equal(social.options(ids[1]).showLocation,false);assert.equal(social.options(ids[0]).showLocation,true);
  warpMark=a.received.length;reply(visibleWarpPage,"goto");await a.waitVariant("OnConsoleMessage",warpMark,v=>v[1].includes("not sharing a world"));
  assert.equal(a.received.slice(warpMark).some(p=>variantValues(p)[0]==="OnSpawn"),false);
  let hidden=await detail();assert.ok(hidden.includes("not shared"));assert.doesNotMatch(hidden,/FRIENDOTHER|add_button\|goto/);
  optionDialog=await openOptions(b);saveOptions(b,optionDialog,2);await fence(b);assert.equal(social.options(ids[1]).showLocation,false);
  optionDialog=await openOptions(b);optionsMark=b.received.length;saveOptions(b,optionDialog,1);await b.waitVariant("OnDialogRequest",optionsMark,v=>v[1].includes("end_dialog|friends|"));
  assert.ok((await detail()).includes("Online now in FRIENDOTHER"));
  optionDialog=await openOptions(b);optionsMark=b.received.length;saveOptions(b,optionDialog,0);await b.waitVariant("OnDialogRequest",optionsMark,v=>v[1].includes("end_dialog|friends|"));
  saveOptions(b,optionDialog,1);await fence(b);assert.equal(social.options(ids[1]).showLocation,false);
  let messageDialog=await compose(),messageMark=b.received.length;
  sendMessage(messageDialog,"friend_cancel_secret","Close");await fence(a);await fence(b);assert.equal(b.received.slice(messageMark).some(pm),false);
  messageDialog=await compose();messageMark=b.received.length;
  sendMessage(messageDialog,"friend_forged_secret","send","forged");await fence(a);await fence(b);assert.equal(b.received.slice(messageMark).some(pm),false);
  const body="friend_shortcut_"+"🌱".repeat(80);
  sendMessage(messageDialog,body);
  const delivered=variantValues(await b.waitVariant("OnConsoleMessage",messageMark,v=>v[1].includes("friend_shortcut_")))[1];
  assert.ok(delivered.includes([...body].slice(0,80).join("")));assert.equal([...delivered].filter(c=>c==="🌱").length,64);
  messageMark=b.received.length;sendMessage(messageDialog,"friend_replay_secret");await fence(a);await fence(b);assert.equal(b.received.slice(messageMark).some(pm),false);
  messageDialog=await compose();await travel(a,"FRIENDOTHER");await travel(a,"HEADLESS");messageMark=b.received.length;
  sendMessage(messageDialog,"friend_travel_secret");await fence(a);await fence(b);assert.equal(b.received.slice(messageMark).some(pm),false);
  assert.doesNotMatch(logs,/friend_cancel_secret|friend_forged_secret|friend_shortcut_|friend_replay_secret|friend_travel_secret/);
  await travel(b,"HEADLESS");
  let text=await confirmation("mute");reply(text,"Close");await fence(a);assert.equal(friendshipSettings(social.load(),ids[0],ids[1]).mute,false);
  text=await confirmation("mute");reply(text,"confirm","forged");await fence(a);assert.equal(friendshipSettings(social.load(),ids[0],ids[1]).mute,false);
  let mark=a.received.length;reply(text,"confirm");await dialog(mark,"friend_detail");assert.equal(friendshipSettings(social.load(),ids[0],ids[1]).mute,true);
  let marks=[a.received.length,b.received.length];b.chat("/msg offline-headless muted_in");await b.waitVariant("OnConsoleMessage",marks[1],v=>v[1].includes("_CT:[MSG]_"));await fence(a);assert.equal(a.received.slice(marks[0]).some(pm),false);
  marks=[a.received.length,b.received.length];a.chat("/msg MenuFriend muted_out");await a.waitVariant("OnConsoleMessage",marks[0],v=>v[1].includes("muted friend"));await fence(b);assert.equal(b.received.slice(marks[1]).some(pm),false);
  marks=[a.received.length,b.received.length];b.chat("/wave");await b.waitVariant("OnAction",marks[1]);await fence(a);assert.equal(a.received.slice(marks[0]).some(p=>variantValues(p)[0]==="OnAction"),false);
  await change("block_trade");marks=[a.received.length,b.received.length];b.chat("/trade offline-headless");await b.waitVariant("OnConsoleMessage",marks[1],v=>v[1].includes("not accepting trade"));await fence(a);assert.equal(a.received.slice(marks[0]).some(p=>variantValues(p)[0]==="OnStartTrade"),false);
  const aID=Number(/netID\|(\d+)/.exec(variantValues(a.received.find(p=>{const v=variantValues(p);return v[0]==="OnSpawn"&&v[1].includes("type|local");}))[1])[1]);
  mark=b.received.length;fields(b,{action:"wrench",netid:aID});
  await b.waitVariant("OnDialogRequest",mark,v=>v[1].includes("add_button|trade|"));
  fields(b,{action:"dialog_return",dialog_name:"popup",netID:aID,buttonClicked:"trade"});
  await b.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("not accepting trade"));
  fields(b,{action:"trade_started",netid:aID});await fence(b);
  assert.equal(b.received.slice(mark).some(p=>variantValues(p)[0]==="OnStartTrade"),false);
  // Replaying a consumed mutation cannot toggle the setting back.
  reply(text,"confirm");await fence(a);assert.equal(friendshipSettings(social.load(),ids[0],ids[1]).mute,true);
  await stopServer();a=await connect();b=await connect({serverPorts:a.ports,localName:names[1]});await a.waitInventory(0);await b.waitInventory(0);
  assert.deepEqual(friendshipSettings(social.load(),ids[0],ids[1]),{mute:true,blockTrade:true});
  assert.equal(social.options(ids[1]).showLocation,false);assert.ok((await detail()).includes("not shared"));
  mark=b.received.length;b.chat("/trade offline-headless");await b.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("not accepting trade"));
  await change("mute");marks=[a.received.length,b.received.length];b.chat("/msg offline-headless restored 🌱");await a.waitVariant("OnConsoleMessage",marks[0],v=>v[1].includes("restored 🌱"));
  mark=a.received.length;b.chat("/wave");await a.waitVariant("OnAction",mark);
  await change("block_trade");mark=b.received.length;b.chat("/trade offline-headless");await b.waitVariant("OnStartTrade",mark);fields(b,{action:"trade_cancel"});await fence(b);
  text=await confirmation("mute");const previousSocial=readFileSync(social.path,"utf8");
  mkdirSync(`${social.path}.tmp`);reply(text,"confirm");
  await until(()=>child?.exitCode!==null,"friend menu failed save shuts down");
  assert.equal(child.exitCode,1);assert.match(logs,/friend menu persistence failed/);
  assert.equal(readFileSync(social.path,"utf8"),previousSocial);
  await stopServer();rmSync(`${social.path}.tmp`,{recursive:true});
  a=await connect();b=await connect({serverPorts:a.ports,localName:names[1]});await a.waitInventory(0);await b.waitInventory(0);
  assert.deepEqual(friendshipSettings(social.load(),ids[0],ids[1]),{mute:false,blockTrade:false});
  // Target may be offline while both sides are removed from durable state.
  messageDialog=await compose();
  mark=a.received.length;b.disconnect();await a.waitVariant("OnRemove",mark);b.close();
  mark=a.received.length;sendMessage(messageDialog,"friend_offline_secret");await a.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("not online"));
  assert.doesNotMatch(logs,/friend_offline_secret/);
  text=await confirmation("remove");reply(text,"Close");await fence(a);assert.ok(friendshipSettings(social.load(),ids[0],ids[1]));
  await change("remove");assert.equal(friendshipSettings(social.load(),ids[0],ids[1]),null);assert.equal(friendshipSettings(social.load(),ids[1],ids[0]),null);assert.ok(friendshipSettings(social.load(),ids[0],ids[2]));
  assert.deepEqual(ids.map(id=>fresh(id).loadPlayerState()),before);
  await stopServer();
  const optionsPath=join(dataDirectory,"friend-options.json"),savedOptions=readFileSync(optionsPath,"utf8");
  writeFileSync(optionsPath,'{"schema":1,"players":[{"userID":1,"showLocation":0}]}');
  await assert.rejects(connect(),/Server exited/);assert.equal(child.exitCode,1);assert.doesNotMatch(logs,/ENet listening on/);
  assert.equal(readFileSync(optionsPath,"utf8"),'{"schema":1,"players":[{"userID":1,"showLocation":0}]}');
  await stopServer();writeFileSync(optionsPath,savedOptions);
  a=await connect();await a.waitInventory(0);assert.equal(social.options(ids[1]).showLocation,false);await stopServer();
  checks.push("native friend warp follows the current shared world and rejects forged/replayed/same-world/lobby/hidden targets; Friend Options save target-controlled location visibility across restart and reject canceled/forged/replayed/invalid edits; Friends menu composes bounded UTF-8 messages across worlds, redacts bodies, rejects Cancel/forged/replayed/traveled/offline sends and lists offline identities, confirms directional mute/trade settings, rejects cancellation/forged/replayed edits, enforces incoming/outgoing mute and trade blocking across restart, restores delivery/trading when enabled, and removes both sides while a friend is offline without changing player assets");
}

async function runFriendRequestChecks() {
  const names=["offline-headless","FriendPeer","FriendThird"];
  const registry=new LocalIdentityRegistry(dataDirectory), ids=names.map(name=>registry.resolve(name).identity.userID);
  const fresh=id=>new LocalSandboxStore(dataDirectory,{itemLookup,playerUserID:id});
  const social=new LocalFriendshipStore(dataDirectory);
  fresh(ids[0]).saveWorld(LocalWorld.create("HEADLESS",40,24,{itemLookup}));
  for(const [i,id] of ids.entries()) fresh(id).savePlayerState(new Map([[18,1],[32,1],[2,10]]),{},
    {feedbackSounds:i!==1},null,{displayName:`Friend${i}`},100+i,undefined,null);
  const before=ids.map(id=>fresh(id).loadPlayerState());
  let a=await connect(), b=await connect({serverPorts:a.ports,localName:names[1]}), c=await connect({serverPorts:a.ports,localName:names[2],worldName:"OTHER"});
  for(const client of [a,b,c]) await client.waitInventory(0);
  const fields=(client,values)=>client.send(TextPacket.from(2,Object.entries(values).map(([k,v])=>`${k}|${v}`).join("\n")));
  const avatar=client=>Number(/netID\|(\d+)/.exec(variantValues(client.received.find(p=>{const v=variantValues(p);return v[0]==="OnSpawn"&&v[1].includes("type|local");}))[1])[1]);
  const request=async(client,target)=>{
    const mark=client.received.length; fields(client,{action:"wrench",netid:avatar(target)});
    await client.waitVariant("OnDialogRequest",mark,v=>v[1].includes("add_button|friend_add|"));
    fields(client,{action:"dialog_return",dialog_name:"popup",netID:avatar(target),buttonClicked:"friend_add"});
  };
  const fence=async client=>{const mark=client.received.length;client.tile(32,39,1);await client.waitTile(mark,39,1);};
  const travel=async(client,name)=>{const mark=client.received.length;fields(client,{action:"join_request",name});await client.waitInventory(mark);};
  const added=p=>{const v=variantValues(p);return v[0]==="OnConsoleMessage"&&v[1].includes("FRIEND ADDED");};
  const sound=p=>p.readUInt32LE(0)===3&&/file\|audio\/(love_in|tip_start)\.wav/.test(p.subarray(4).toString());
  let marks=[a,b,c].map(client=>client.received.length);
  await request(a,b);await b.waitVariant("OnConsoleMessage",marks[1],v=>v[1].includes("FRIEND REQUEST"));
  assert.equal(social.load().pairs.length,0);
  await request(a,b);await fence(a);await fence(b);
  assert.equal(b.received.slice(marks[1]).filter(p=>variantValues(p)[0]==="OnConsoleMessage"&&variantValues(p)[1].includes("FRIEND REQUEST")).length,1);
  assert.equal(b.received.slice(marks[1]).some(sound),false);
  await travel(b,"OTHER");await travel(b,"HEADLESS");
  marks=[a,b,c].map(client=>client.received.length);
  await request(b,a);await a.waitVariant("OnConsoleMessage",marks[0],v=>v[1].includes("FRIEND REQUEST"));
  assert.equal(social.load().pairs.length,0,"travel discards old reciprocal consent");
  await a.waitPacket(p=>sound(p)&&p.subarray(4).toString().includes("tip_start"),"request sound",marks[0]);
  await request(a,b);await a.waitVariant("OnConsoleMessage",marks[0],v=>v[1].includes("FRIEND ADDED"));
  await b.waitVariant("OnConsoleMessage",marks[1],v=>v[1].includes("FRIEND ADDED"));
  assert.ok(friendshipSettings(social.load(),ids[0],ids[1]));
  assert.ok(friendshipSettings(social.load(),ids[1],ids[0]));
  await a.waitPacket(p=>sound(p)&&p.subarray(4).toString().includes("love_in"),"friend added sound",marks[0]);
  await fence(b);await fence(c);
  assert.equal(b.received.slice(marks[1]).some(sound),false);
  assert.equal(c.received.slice(marks[2]).some(p=>sound(p)||added(p)),false);
  await stopServer(); a=await connect();b=await connect({serverPorts:a.ports,localName:names[1]});c=await connect({serverPorts:a.ports,localName:names[2]});
  for(const client of [a,b,c]) await client.waitInventory(0);
  let mark=a.received.length;await request(a,b);await a.waitVariant("OnTalkBubble",mark,v=>v[2].includes("already my friend"));
  assert.equal(social.load().pairs.length,1);
  mark=c.received.length;await request(a,c);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("FRIEND REQUEST"));
  await c.waitPacket(p=>sound(p)&&p.subarray(4).toString().includes("tip_start"),"request sound before failed save",mark);
  for(const client of [a,b,c]) await fence(client);
  mkdirSync(`${social.path}.tmp`);marks=[a,b,c].map(client=>client.received.length);
  await request(c,a);await until(()=>child?.exitCode!==null,"friend save failure shuts down");
  assert.equal(child.exitCode,1);assert.match(logs,/friendship persistence failed/);
  for(const [i,client] of [a,b,c].entries()) assert.equal(client.received.slice(marks[i]).some(p=>added(p)||sound(p)),false);
  assert.equal(social.load().pairs.length,1);assert.equal(friendshipSettings(social.load(),ids[0],ids[2]),null);
  await stopServer();rmSync(`${social.path}.tmp`,{recursive:true});
  a=await connect();c=await connect({serverPorts:a.ports,localName:names[2]});
  await a.waitInventory(0);await c.waitInventory(0);
  mark=a.received.length;await request(c,a);await a.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("FRIEND REQUEST"));
  assert.equal(social.load().pairs.length,1,"restart cannot revive incomplete consent");
  assert.deepEqual(ids.map(id=>fresh(id).loadPlayerState()),before);
  await stopServer();
  const savedSocial=readFileSync(social.path,"utf8");
  writeFileSync(social.path,'{"schema":1,"pairs":[{}]}');
  await assert.rejects(connect(),/Server exited/);
  assert.equal(child.exitCode,1); assert.doesNotMatch(logs,/ENet listening on/);
  assert.equal(readFileSync(social.path,"utf8"),'{"schema":1,"pairs":[{}]}');
  await stopServer(); writeFileSync(social.path,savedSocial);
  a=await connect(); await a.waitInventory(0);
  assert.equal(social.load().pairs.length,1); await stopServer();
  checks.push("native reciprocal Wrench friend requests preserve player assets, suppress duplicate requests, expire on travel, save both IDs before success, scope sounds to enabled participants, survive restart and fail closed on interrupted writes without reviving old consent");
}

async function runPrivateMessageChecks() {
  const names = ["offline-headless", "MessageTarget", "MessageTwin"];
  const registry = new LocalIdentityRegistry(dataDirectory), ids = names.map(n => registry.resolve(n).identity.userID);
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
  assert.equal(applyBasicTileAction(world.tileAt(2, 2), itemLookup.byID.get(226), { world }).changed, true); world.tileAt(2, 2).flags |= TILE_FLAG_IS_ON;
  fresh(ids[0]).saveWorld(world);
  for (const [i, id] of ids.entries()) fresh(id).savePlayerState(new Map([[18, 1], [32, 1], [2, 10]]), {},
    { feedbackSounds: i === 1, instantBreak: false }, null, { displayName: `PrivatePlayer${i}` }, 100 + i, undefined, null);
  const before = ids.map(id => fresh(id).loadPlayerState());
  let a = await connect();
  const b = await connect({ serverPorts: a.ports, localName: names[1], worldName: "MSGWORLD" });
  const c = await connect({ serverPorts: a.ports, localName: names[2] });
  for (const client of [a, b, c]) await client.waitInventory(0);
  const sendFields = (client, values) => {
    const header = Buffer.alloc(4); header.writeUInt32LE(2);
    client.send(Buffer.concat([header, Buffer.from(`${Object.entries(values).map(([k, v]) => `${k}|${v}`).join("\n")}\0`, "utf8")]));
  };
  const avatar = client => Number(/netID\|(\d+)/.exec(variantValues(client.received.find(p => {
    const v = variantValues(p); return v[0] === "OnSpawn" && v[1].includes("type|local");
  }))[1])[1]);
  const fence = async client => { const mark = client.received.length; client.tile(32, 39, 1); await client.waitTile(mark, 39, 1); };
  const pm = p => { const v = variantValues(p); return v[0] === "OnConsoleMessage" && v[1].includes("_CT:[MSG]_"); };
  const receive = (client, mark, text) => client.waitVariant("OnConsoleMessage", mark, v => v[1].includes("_CT:[MSG]_") && v[1].includes(text));
  const sound = p => p.readUInt32LE(0) === 3 && p.subarray(4).toString().includes("file|audio/pay_time.wav");
  let marks = [a, b, c].map(client => client.received.length);
  a.chat("/msg mEsSaGeTaRgEt whisper_unique héllo | 🌱");
  const incoming = variantValues(await receive(b, marks[1], "whisper_unique héllo | 🌱"))[1];
  assert.match(incoming, /JAMMED!/); assert.doesNotMatch(incoming, /HEADLESS/);
  await receive(a, marks[0], "Sent to"); await b.waitPacket(sound, "private message sound", marks[1]);
  await fence(c);
  assert.equal(c.received.slice(marks[2]).some(pm), false);
  assert.equal(a.received.slice(marks[0]).some(sound), false);
  marks = [a, b, c].map(client => client.received.length);
  b.chat("/r reply_unique"); await receive(a, marks[0], "reply_unique"); await receive(b, marks[1], "Sent to");
  await fence(a); await fence(c);
  assert.equal(a.received.slice(marks[0]).some(sound), false); assert.equal(c.received.slice(marks[2]).some(pm), false);
  marks = [a, b, c].map(client => client.received.length);
  a.chat("/msg Messa ambiguous_unique");
  await a.waitVariant("OnConsoleMessage", marks[0], v => v[1].includes("More than one"));
  await fence(b); await fence(c);
  assert.equal(b.received.slice(marks[1]).some(pm), false); assert.equal(c.received.slice(marks[2]).some(pm), false);
  marks = [a, b, c].map(client => client.received.length);
  a.chat("/msg MessageTar"); await a.waitVariant("OnConsoleMessage", marks[0], v => v[1].includes("is online now"));
  await fence(b); assert.equal(b.received.slice(marks[1]).some(pm), false);
  // An outgoing message to C does not change A's last incoming sender, B.
  let mark = c.received.length; a.chat("/msg MessageTwin other_unique"); await receive(c, mark, "other_unique");
  mark = b.received.length; a.chat("/r still_b_unique"); await receive(b, mark, "still_b_unique");
  a.send(TankPacket.from({ type: 0, xPos: 2 * 32, yPos: 32 }));
  mark = a.received.length; a.tile(18, 2, 2); await waitPunchDamage(a, mark, 2, 2);
  assert.equal(fresh(ids[0]).loadWorld("HEADLESS").tileAt(2, 2).flags & TILE_FLAG_IS_ON, 0);
  mark = b.received.length; a.chat("/msg MessageTarget visible_world_unique");
  assert.match(variantValues(await receive(b, mark, "visible_world_unique"))[1], /HEADLESS/);
  const departed = avatar(a); mark = c.received.length; a.disconnect();
  await c.waitVariant("OnRemove", mark, v => v[1].includes(`netID|${departed}\n`)); a.close();
  a = await connect({ serverPorts: b.ports }); await a.waitInventory(0);
  mark = a.received.length; b.chat("/r reconnect_unique"); await receive(a, mark, "reconnect_unique");
  const travel = async (client, name) => { const mark = client.received.length; sendFields(client, { action: "join_request", name }); await client.waitInventory(mark); };
  await travel(b, "HEADLESS");
  const compose = async () => {
    const mark = a.received.length; sendFields(a, { action: "wrench", netid: avatar(b) });
    await a.waitVariant("OnDialogRequest", mark, v => v[1].includes("add_button|sendpm|"));
    sendFields(a, { action: "dialog_return", dialog_name: "popup", netID: avatar(b), buttonClicked: "sendpm" });
    const text = variantValues(await a.waitVariant("OnDialogRequest", mark, v => v[1].includes("end_dialog|private_message|")))[1];
    return /embed_data\|message_token\|([^\n]+)/.exec(text)[1];
  };
  const submit = (token, message, buttonClicked = "Send") => sendFields(a, { action: "dialog_return", dialog_name: "private_message", netID: avatar(b), message_token: token, message, buttonClicked });
  let token = await compose(); mark = b.received.length;
  submit(token, "cancel_unique", "Cancel"); await fence(a); await fence(b);
  assert.equal(b.received.slice(mark).some(pm), false);
  token = await compose(); mark = b.received.length;
  submit("forged", "forged_unique"); await fence(a); await fence(b);
  assert.equal(b.received.slice(mark).some(pm), false);
  submit(token, "compose_unique 🌈"); await receive(b, mark, "compose_unique 🌈");
  mark = b.received.length; submit(token, "replay_unique"); await fence(a); await fence(b);
  assert.equal(b.received.slice(mark).some(pm), false);
  token = await compose(); await travel(b, "MSGWORLD"); mark = b.received.length;
  submit(token, "travel_stale_unique"); await fence(a); await fence(b);
  assert.equal(b.received.slice(mark).some(pm), false);
  assert.deepEqual(ids.map(id => fresh(id).loadPlayerState()), before);
  assert.doesNotMatch(logs, /whisper_unique|reply_unique|ambiguous_unique|other_unique|still_b_unique|visible_world_unique|reconnect_unique|cancel_unique|forged_unique|compose_unique|replay_unique|travel_stale_unique/);
  await stopServer();
  checks.push("private /msg and /r route only to exact/unique local handles across worlds, preserve UTF-8, reject ambiguous prefixes, support presence queries and stable-user replies after reconnect; Signal Jammer hides the sender world, sound packets honor recipient settings, Wrench Send Message rejects Cancel/forged/replayed/traveled dialogs, private bodies are redacted from logs and player saves stay unchanged");
}

async function runPlayerTradingChecks() {
  const registry = new LocalIdentityRegistry(dataDirectory), names = ["offline-headless", "TradePartner"];
  const ids = names.map(name => registry.resolve(name).identity.userID);
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  fresh(ids[0]).saveWorld(LocalWorld.create("HEADLESS", 40, 24, { itemLookup }));
  for (const [index, id] of ids.entries()) {
    fresh(id).savePlayerState(new Map([[18, 1], [32, 1], [2, 100], [242, 10], [156, 1]]),
      { back: 156 }, { feedbackSounds: id === ids[0] }, null,
      { displayName: `Trader${id}`, level: 20 + index }, 3000 + id, undefined,
      { level: 20 + index, xp: 499 + index });
    fresh(id).saveTemporaryEffects(new Map());
  }
  let a = await connect(), b = await connect({ serverPorts: a.ports, localName: names[1] });
  await a.waitInventory(0); await b.waitInventory(0);
  const observer = await connect({ serverPorts: a.ports, localName: "TradeObserver" });
  const elsewhere = await connect({ serverPorts: a.ports, localName: "TradeElsewhere", worldName: "TRADEELSEWHERE" });
  await observer.waitInventory(0); await elsewhere.waitInventory(0);
  const isTransfer = p => p.readUInt32LE(0) === 4 && p[4] === 19 && p[7] === 3;
  const isTradeSound = p => { const v = variantValues(p); return v[0] === "OnPlayPositioned" && ["audio/change_clothes.wav", "audio/keypad_hit.wav"].includes(v[1]); };
  const feedbackMarks = [a, b, observer, elsewhere].map(c => c.received.length);
  const fields = (c, values) => c.send(TextPacket.from(2, Object.entries(values).map(([k, v]) => `${k}|${v}`).join("\n")));
  const avatar = c => Number(/netID\|(\d+)/.exec(variantValues(c.received.find(p => {
    const v = variantValues(p); return v[0] === "OnSpawn" && v[1].includes("type|local");
  }))[1])[1]);
  const token = dialog => /embed_data\|trade_token\|([^\n]+)/.exec(dialog)[1];
  const wrenchTrade = async (c, target) => {
    const id = avatar(target), mark = c.received.length;
    fields(c, { action: "wrench", netid: id });
    await c.waitVariant("OnDialogRequest", mark, v => v[1].includes("add_button|trade|"));
    fields(c, { action: "dialog_return", dialog_name: "popup", netID: id, buttonClicked: "trade" });
    const start = variantValues(await c.waitVariant("OnStartTrade", mark));
    assert.equal(start[2], id);
    fields(c, { action: "trade_started", netid: id });
    await c.waitVariant("OnTradeStatus", mark);
  };
  const begin = async () => { await wrenchTrade(a, b); await wrenchTrade(b, a); };
  const offer = async (c, id, count = 1) => {
    let mark = c.received.length;
    c.send(TankPacket.from({ type: 10, info: id }));
    if ((fresh(c === a ? ids[0] : ids[1]).loadPlayerState().inventory.get(id) ?? 0) > 1) {
      const dialog = variantValues(await c.waitVariant("OnDialogRequest", mark, v => v[1].includes("end_dialog|trade_item|")))[1];
      fields(c, { action: "dialog_return", dialog_name: "trade_item", itemID: id, count, trade_token: token(dialog), buttonClicked: "OK" });
    }
    await c.waitVariant("OnTradeStatus", mark, v => v[1] === avatar(c) && v[4].includes(`add_slot|${id}|${count}`));
  };
  const accept = async () => {
    await delay(2050);
    const marks = [a.received.length, b.received.length];
    for (const c of [a, b]) fields(c, { action: "trade_accept", status: 1 });
    return Promise.all([a, b].map(async (c, i) => token(variantValues(await c.waitVariant("OnDialogRequest", marks[i], v => v[1].includes("end_dialog|trade_confirm|")))[1])));
  };
  const confirm = (c, tradeToken, buttonClicked = "accept") => fields(c, { action: "dialog_return", dialog_name: "trade_confirm", trade_token: tradeToken, buttonClicked });
  const before = ids.map(id => fresh(id).loadPlayerState());
  const commandMarks = [a, b, observer, elsewhere].map(c => c.received.length);
  for (const [text, expected] of [["/trade", "Usage:"], ["/trade offline-headless", "yourself"],
    ["/trade Trade", "More than one"], ["/trade TradeElsewhere", "not in this world"]]) {
    const start = a.received.length; a.chat(text);
    await a.waitVariant("OnConsoleMessage", start, v => v[1].includes(expected));
  }
  for (const [i, client] of [a, b, observer, elsewhere].entries()) {
    const start = client.received.length; client.tile(32, 39, 1); await client.waitTile(start, 39, 1);
    assert.equal(client.received.slice(commandMarks[i]).some(p => variantValues(p)[0] === "OnStartTrade"), false);
  }
  const commandTrade = async (client, handle, partner) => {
    const start = client.received.length; client.chat(`/trade ${handle}`);
    assert.equal(variantValues(await client.waitVariant("OnStartTrade", start))[2], avatar(partner));
    fields(client, { action: "trade_started", netid: avatar(partner) });
    await client.waitVariant("OnTradeStatus", start);
  };
  await commandTrade(a, "tRaDePaRtNeR", b);
  const busyMark = observer.received.length; observer.chat("/trade offline-headless");
  await observer.waitVariant("OnConsoleMessage", busyMark, v => v[1].includes("busy trading"));
  await commandTrade(b, "off", a);
  await offer(a, 156); await offer(b, 242, 3);
  assert.deepEqual(ids.map(id => fresh(id).loadPlayerState()), before, "offers do not remove owned items");
  let tokens = await accept(), mark = a.received.length;
  confirm(a, "forged"); confirm(b, tokens[1]);
  await b.waitVariant("OnConsoleMessage", 0, v => v[1].includes("Waiting for the other player's confirmation"));
  assert.deepEqual(ids.map(id => fresh(id).loadPlayerState()), before);
  for (const [i, c] of [a, b, observer, elsewhere].entries()) assert.equal(c.received.slice(feedbackMarks[i]).some(isTransfer), false);
  confirm(a, tokens[0]);
  const first = inventoryEntries(await a.waitInventory(mark));
  assert.equal(first.has(156), false); assert.equal(first.get(242), 13);
  await a.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Trade completed"));
  await b.waitVariant("OnConsoleMessage", 0, v => v[1].includes("Trade completed"));
  for (const [i, c] of [a, b, observer].entries()) {
    await c.waitPacket(p => isTransfer(p) && p.readInt32LE(48) === 242, "trade transfer feedback", feedbackMarks[i]);
    const effects = c.received.slice(feedbackMarks[i]).filter(isTransfer);
    assert.equal(effects.length, 2);
    assert.deepEqual(effects.map(p => [p.readInt32LE(48), p.readInt32LE(12), p.readInt32LE(8), p.readInt32LE(24), p.readInt32LE(52)]),
      [[156, avatar(a), avatar(b), 450, 156], [242, avatar(b), avatar(a), 900, 242]]);
  }
  await a.waitVariant("OnPlayPositioned", feedbackMarks[0], v => v[1] === "audio/keypad_hit.wav");
  assert.deepEqual(a.received.slice(feedbackMarks[0]).filter(isTradeSound).map(p => [variantValues(p)[1], p.readInt32LE(8), p.readInt32LE(24)]),
    [["audio/change_clothes.wav", avatar(a), 450], ["audio/change_clothes.wav", avatar(a), 900], ["audio/keypad_hit.wav", avatar(b), 1250]]);
  let fenceMark = elsewhere.received.length; elsewhere.tile(32, 39, 1); await elsewhere.waitTile(fenceMark, 39, 1);
  assert.equal(elsewhere.received.slice(feedbackMarks[3]).some(isTransfer), false);
  for (const [i, c] of [b, observer, elsewhere].entries()) assert.equal(c.received.slice(feedbackMarks[i + 1]).some(isTradeSound), false);
  assert.equal(fresh(ids[0]).loadPlayerState().clothing.back, 0);
  assert.equal(fresh(ids[1]).loadPlayerState().inventory.get(156), 2);
  const completed = ids.map(id => fresh(id).loadPlayerState());
  for (const [index, state] of completed.entries()) {
    assert.deepEqual(state.progression, before[index].progression);
    assert.deepEqual(state.profile, before[index].profile);
  }
  const completedFeedbackCount = a.received.filter(isTransfer).length;
  const completedSoundCount = a.received.filter(isTradeSound).length;
  confirm(a, tokens[0]); confirm(b, tokens[1]);
  mark = a.received.length; a.tile(32, 39, 1); await a.waitTile(mark, 39, 1);
  assert.deepEqual(ids.map(id => fresh(id).loadPlayerState()), completed);
  assert.equal(a.received.filter(isTransfer).length, completedFeedbackCount);
  assert.equal(a.received.filter(isTradeSound).length, completedSoundCount);
  // Removal clears both acceptances and leaves no item transferred on Cancel.
  await begin(); await offer(a, 2, 10);
  mark = a.received.length; fields(a, { action: "rem_trade", itemID: 2 });
  await a.waitVariant("OnTradeStatus", mark, v => v[1] === avatar(a) && v[4].includes("reset_locks|1") && !v[4].includes("add_slot|2|"));
  fields(b, { action: "trade_cancel" }); await a.waitVariant("OnForceTradeEnd", mark);
  assert.deepEqual(ids.map(id => fresh(id).loadPlayerState()), completed);
  assert.equal(a.received.filter(isTransfer).length, completedFeedbackCount);
  assert.equal(a.received.filter(isTradeSound).length, completedSoundCount);
  // Inventory changes during final confirmation invalidate the agreement.
  await begin(); await offer(a, 2, 10); tokens = await accept();
  mark = a.received.length; a.chat("/item Dirt 77");
  await a.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Inventory changed. Trade canceled"));
  const changed = ids.map(id => fresh(id).loadPlayerState());
  confirm(a, tokens[0]); confirm(b, tokens[1]);
  mark = a.received.length; a.tile(32, 39, 1); await a.waitTile(mark, 39, 1);
  assert.deepEqual(ids.map(id => fresh(id).loadPlayerState()), changed);
  await begin(); mark = a.received.length;
  fields(b, { action: "join_request", name: "TRADEELSEWHERE" });
  await a.waitVariant("OnForceTradeEnd", mark);
  await b.waitInventory(0);
  await stopServer();
  a = await connect(); b = await connect({ serverPorts: a.ports, localName: names[1] });
  assert.deepEqual(inventoryEntries(await a.waitInventory(0)), changed[0].inventory);
  assert.deepEqual(inventoryEntries(await b.waitInventory(0)), changed[1].inventory);
  await begin(); await offer(a, 2, 5); tokens = await accept();
  mark = a.received.length; b.disconnect();
  await a.waitVariant("OnForceTradeEnd", mark);
  confirm(a, tokens[0]); b.close();
  b = await connect({ serverPorts: a.ports, localName: names[1] }); await b.waitInventory(0);
  assert.deepEqual(ids.map(id => fresh(id).loadPlayerState()), changed);
  // A real commit failure shuts down before either inventory is published.
  await begin(); await offer(a, 2, 5); tokens = await accept();
  const blocked = `${fresh(ids[1]).playerPath("player.json")}.tmp`; mkdirSync(blocked);
  const failedMarks = [a.received.length, b.received.length];
  confirm(a, tokens[0]); confirm(b, tokens[1]);
  await until(() => child?.exitCode === 1, "fatal trade persistence failure");
  for (const [i, c] of [a, b].entries()) assert.equal(c.received.slice(failedMarks[i]).some(p => isTransfer(p) || isTradeSound(p)), false);
  assert.equal(existsSync(fresh(ids[0]).transactionJournalPath()), true);
  assert.deepEqual(fresh(ids[1]).loadPlayerState(), changed[1]);
  await stopServer(); rmSync(blocked, { recursive: true });
  a = await connect(); b = await connect({ serverPorts: a.ports, localName: names[1] });
  assert.equal(inventoryEntries(await a.waitInventory(0)).get(2), changed[0].inventory.get(2) - 5);
  assert.equal(inventoryEntries(await b.waitInventory(0)).get(2), changed[1].inventory.get(2) + 5);
  assert.equal(existsSync(fresh(ids[0]).transactionJournalPath()), false);
  for (const [i, id] of ids.entries()) {
    const recovered = fresh(id).loadPlayerState();
    assert.equal(recovered.gems, before[i].gems);
    assert.deepEqual(recovered.profile, before[i].profile);
    assert.deepEqual(recovered.progression, before[i].progression);
    const client = [a,b][i], start = client.received.length;
    client.chat('/status');
    await client.waitVariant('OnConsoleMessage',start,v=>v[1].includes(`XP: ${499+i} /`));
  }
  const survivor = await connect({ serverPorts: a.ports, localName: "TradeSurvivor" }); await survivor.waitInventory(0);
  const disconnectedState = ids.map(id => fresh(id).loadPlayerState());
  await begin(); await offer(a, 2, 5); tokens = await accept();
  mark = a.received.length; confirm(a, tokens[0]);
  await a.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Waiting for the other player's confirmation"));
  const departed = [avatar(a), avatar(b)], departureMark = survivor.received.length;
  a.disconnect(); b.disconnect();
  for (const id of departed) await survivor.waitVariant("OnRemove", departureMark, v => v[1].includes(`netID|${id}\n`));
  a.close(); b.close();
  a = await connect({ serverPorts: survivor.ports }); b = await connect({ serverPorts: survivor.ports, localName: names[1] });
  await a.waitInventory(0); await b.waitInventory(0);
  assert.deepEqual(ids.map(id => fresh(id).loadPlayerState()), disconnectedState);
  confirm(a, tokens[0]); confirm(b, tokens[1]);
  mark = a.received.length; a.tile(32, 39, 1); await a.waitTile(mark, 39, 1);
  assert.deepEqual(ids.map(id => fresh(id).loadPlayerState()), disconnectedState);
  await begin(); fields(a, { action: "trade_cancel" });
  await stopServer();
  checks.push("native Wrench and /trade commands join both players; command targeting rejects self, ambiguous, absent and busy peers, inventory activation offers instead of consumes/wears, four-slot status and quantity dialogs lead to bilateral final confirmation; forged/replayed confirmations, Cancel, inventory changes, travel and disconnect/reconnect cannot transfer stale offers; completed swaps and last-copy clothing persist, and interrupted final saves shut down and recover both inventories before login; transfer effects reach only same-world participants/observers after success, reference sound packets honor individual settings, and replay/cancel/failed saves emit no transfer feedback");
}

async function runTradeRecoveryChecks() {
  const registry = new LocalIdentityRegistry(dataDirectory);
  const names = ["offline-headless", "TradeRecovery"];
  const ids = names.map(name => registry.resolve(name).identity.userID);
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  const store = fresh(ids[0]), world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
  store.saveWorld(world);
  for (const [index, id] of ids.entries()) fresh(id).savePlayerState(new Map([[18, 1], [32, 1], [2, 20 + index], [242, 10 + index]]),
    {}, { feedbackSounds: false }, null, { displayName: `TradeRecovery${id}`, level: 30 + index }, 4000 + id, 40 + id, { level: 30 + index, xp: 17 + index });
  const before = ids.map(id => fresh(id).loadPlayerState());
  const plan = planTradeExchange({ ...before[0], userID: ids[0], offer: new Map([[2, 10]]) },
    { ...before[1], userID: ids[1], offer: new Map([[242, 3]]) }, { itemLookup });
  assert.equal(plan.accepted, true);
  const after = [plan.left, plan.right].map((p, index) => ({ ...before[index], inventory: p.inventory, clothing: p.clothing }));
  const worldBlock = `${store.worldPath("HEADLESS")}.tmp`; mkdirSync(worldBlock);
  assert.throws(() => store.saveWorldAndPlayersState(world, [plan.left, plan.right]), /EISDIR/);
  rmSync(worldBlock, { recursive: true });
  const playerBlock = `${fresh(ids[1]).playerPath("player.json")}.tmp`; mkdirSync(playerBlock);
  await assert.rejects(connect(), /Server exited|Timed out waiting for isolated server startup/);
  assert.doesNotMatch(logs, /ENet listening on/);
  assert.equal(existsSync(store.transactionJournalPath()), true);
  assert.deepEqual(fresh(ids[0]).loadPlayerState(), after[0]);
  assert.deepEqual(fresh(ids[1]).loadPlayerState(), before[1]);
  await stopServer(); rmSync(playerBlock, { recursive: true });
  for (let restart = 0; restart < 2; restart++) {
    const a = await connect(), b = await connect({ serverPorts: a.ports, localName: names[1] });
    for (const [index, client] of [a, b].entries()) {
      assert.deepEqual(inventoryEntries(await client.waitInventory(0)), after[index].inventory);
      assert.deepEqual(fresh(ids[index]).loadPlayerState(), after[index]);
      const start = client.received.length; client.chat('/status');
      await client.waitVariant('OnConsoleMessage',start,v=>v[1].includes(`XP: ${17+index} /`));
    }
    assert.equal(existsSync(store.transactionJournalPath()), false);
    await stopServer();
  }
  checks.push("two-player exchange recovery blocks admission on an unwritable second profile, completes both inventories before native login, preserves profile/gems/settings/nonzero XP with native status after both restarts and replays no transfer on a second restart; trade UI remains separate");
}

async function runGameRecoveryChecks() {
  const fresh = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  const store = fresh(), world = LocalWorld.create("GAMERECOVERY", 40, 24, { itemLookup });
  for (const [x, fg] of [[3, 1618], [4, 1622]]) Object.assign(world.tileAt(x, 2), { fg, bg: 14, flags: 1024, extra: sanitizeGameTileExtra({ team: 1 }) });
  const original = world.toJSON();
  const rules = { teams: 2, lives: 3, timeSeconds: 60, goalScore: 0, minTeamSize: 1, maxTeamSize: 0, playerHits: 3, blockHits: 1,
    points: { kill: 5, lastStanding: 50, goal: 2, flag: 10, smash: 1, die: -2 }, respawnOnScore: false, resetOnScore: false,
    ownerPlays: true, lateJoins: false, smashEnemyBlocks: true, smashOwnBlocks: false };
  let transition = startGameWorld(world, rules, [{ userID: 1, staged: false }, { userID: 2, staged: false }], 1, 1000);
  transition = punchGameBlock(transition.world, transition.state, 1, 3, 2, 1001);
  transition = takeGameFlag(transition.world, transition.state, 1, 84, 4, 2, 1002);
  store.saveGameTransition(transition);
  const path = store.worldPath("GAMERECOVERY"), before = readFileSync(path), blocked = path + '.tmp';
  mkdirSync(blocked);
  await assert.rejects(connect({ autoLogin: false }), /Server exited|Timed out waiting for isolated server startup/);
  assert.doesNotMatch(logs, /ENet listening on/);
  assert.deepEqual(readFileSync(path), before);
  await stopServer(); rmSync(blocked, { recursive: true });
  await connect({ autoLogin: false });
  assert.match(logs, /recovered 1 interrupted game/);
  assert.deepEqual(JSON.parse(readFileSync(path)), original);
  await stopServer();
  const clean = readFileSync(path);
  await connect({ autoLogin: false });
  assert.doesNotMatch(logs, /interrupted game/);
  assert.deepEqual(readFileSync(path), clean);
  await stopServer();
  checks.push("startup restores interrupted Game Blocks and flags before admission; unwritable recovery blocks readiness, retry restores only game foregrounds, repeated startup is idempotent (no live match or GUI claim)");
}

async function runGameLiveChecks() {
  const registry = new LocalIdentityRegistry(dataDirectory);
  const ownerID = registry.resolve('offline-headless').identity.userID;
  const guestID = registry.resolve('GameGuest').identity.userID;
  const ownerStore = new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: ownerID });
  const guestStore = new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: guestID });
  const world = LocalWorld.create('HEADLESS', 40, 24, { itemLookup });
  Object.assign(world.tileAt(30, 0), { fg: 242, extra: createWorldLockExtra({ ownerUserID: ownerID }) });
  Object.assign(world.tileAt(3, 10), { fg: 1660, extra: createGameGeneratorExtra() });
  Object.assign(world.tileAt(4, 10), { fg: 1618, extra: sanitizeGameTileExtra({ team: 1 }) });
  Object.assign(world.tileAt(5, 10), { fg: 1622, extra: sanitizeGameTileExtra({ team: 1 }) });
  Object.assign(world.tileAt(6, 10), { fg: 1658, extra: sanitizeGameTileExtra({ team: 0 }) });
  ownerStore.saveWorld(world);
  for (const [store, name] of [[ownerStore, 'Game Owner'], [guestStore, 'Game Guest']]) {
    store.savePlayerState(new Map([[18, 1], [32, 1]]), {}, { feedbackSounds: true }, null, { displayName: name });
  }
  const owner = await connect();
  const guest = await connect({ serverPorts: owner.ports, localName: 'GameGuest' });
  const move = (client, x, y) => client.send(TankPacket.from({ type: 0, xPos: x * 32, yPos: y * 32 }));
  const fence = async client => { const mark = client.received.length; client.chat('/events');
    await client.waitVariant('OnConsoleMessage', mark, values => values[1].includes('Use /event')); };
  move(owner, 3, 10); move(guest, 3, 10); await fence(owner);
  let mark = owner.received.length; owner.tile(32, 3, 10);
  const editor = variantValues(await owner.waitVariant('OnDialogRequest', mark, values => values[1].includes('end_dialog|game_generator_edit|')))[1];
  assert.match(editor, /add_text_input\|block_hits\|/);
  const config = {
    action: 'dialog_return', dialog_name: 'game_generator_edit', tilex: 3, tiley: 10, buttonClicked: 'Start Game',
    game_name: 'Headless Capture', teams: 2, lives: 3, time_seconds: 60, goal_score: 0,
    min_team_size: 0, max_team_size: 0, player_hits: 3, block_hits: 2,
    points_kill: 1, points_lastStanding: 1, points_goal: 2, points_flag: 10, points_smash: 1, points_die: 0,
    respawnOnScore: 0, resetOnScore: 0, ownerPlays: 1, lateJoins: 0, smashEnemyBlocks: 1, smashOwnBlocks: 0,
  };
  mark = owner.received.length;
  owner.send(TextPacket.from(2, Object.entries(config).map(([key, value]) => `${key}|${value}`).join('\n')));
  await owner.waitVariant('OnConsoleMessage', mark, values => values[1].includes('Headless Capture has started'));
  await owner.waitVariant('OnPlayPositioned', mark, values => values[1] === 'audio/race_start.wav');
  assert.ok(JSON.parse(readFileSync(ownerStore.worldPath('HEADLESS'))).gameRecovery);
  mark = owner.received.length; owner.tile(18, 4, 10); await waitPunchDamage(owner, mark, 4, 10);
  mark = owner.received.length; owner.tile(18, 4, 10); await owner.waitTile(mark, 4, 10); await fence(owner);
  assert.equal(JSON.parse(readFileSync(ownerStore.worldPath('HEADLESS'))).tiles[4 + 10 * 40].fg, 1620);
  mark = owner.received.length; owner.tile(32, 3, 10);
  const afterBlock = variantValues(await owner.waitVariant('OnDialogRequest', mark, values => values[1].includes('end_dialog|game_generator_edit|')))[1];
  assert.match(afterBlock, /Team 0: 1 points/);
  mark = owner.received.length; move(owner, 5, 10); await owner.waitTile(mark, 5, 10);
  assert.equal(JSON.parse(readFileSync(ownerStore.worldPath('HEADLESS'))).tiles[5 + 10 * 40].fg, 1624);
  move(owner, 6, 10); await fence(owner);
  move(owner, 3, 10); await fence(owner);
  mark = owner.received.length; owner.tile(32, 3, 10);
  const running = variantValues(await owner.waitVariant('OnDialogRequest', mark, values => values[1].includes('end_dialog|game_generator_edit|')))[1];
  assert.match(running, /Team 0: 13 points/);
  mark = owner.received.length;
  owner.send(TextPacket.from(2, 'action|dialog_return\ndialog_name|game_generator_edit\ntilex|3\ntiley|10\nbuttonClicked|Stop Game'));
  await owner.waitVariant('OnConsoleMessage', mark, values => values[1].includes('Game stopped'));
  await owner.waitVariant('OnPlayPositioned', mark, values => values[1] === 'audio/race_end.wav');
  await fence(owner);
  const stopped = JSON.parse(readFileSync(ownerStore.worldPath('HEADLESS')));
  assert.equal(stopped.tiles[4 + 10 * 40].fg, 1618);
  assert.equal(stopped.tiles[5 + 10 * 40].fg, 1622);
  assert.equal(Object.hasOwn(stopped, 'gameRecovery'), false);
  await stopServer();
  checks.push('native headless match edits and starts through the live dialog, emits start/end audio packets, applies two-hit Game Block damage, captures a flag for 10 plus goal 2 points, and atomically restores tiles on stop');
}

async function runCheckpointRecoveryChecks() {
  const registry = new LocalIdentityRegistry(dataDirectory);
  const ids = ["offline-headless", "RecoveryOffline"].map(name => registry.resolve(name).identity.userID);
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  fresh(ids[0]).saveWorld(LocalWorld.create("HEADLESS", 40, 24, { itemLookup }));
  for (const id of ids) fresh(id).savePlayerState(new Map([[18, 1], [32, 1], [410, 1]]), {}, { feedbackSounds: false },
    { worldName: "HEADLESS", x: 2, y: 2 }, { displayName: `RecoveryPlayer${id}` }, 100 + id, undefined, null);
  const before = ids.map(id => fresh(id).loadPlayerState());
  const blocked = `${fresh(ids[1]).playerPath("player.json")}.tmp`; mkdirSync(blocked);
  await assert.rejects(connect(), /Server exited|Timed out waiting for isolated server startup/);
  assert.doesNotMatch(logs, /ENet listening on/);
  assert.equal(fresh(ids[0]).loadPlayerState().respawn, null);
  assert.deepEqual(fresh(ids[1]).loadPlayerState(), before[1]);
  await stopServer(); rmSync(blocked, { recursive: true });
  const owner = await connect();
  for (const [index, id] of ids.entries()) assert.deepEqual(fresh(id).loadPlayerState(), { ...before[index], respawn: null });
  let mark = owner.received.length; owner.tile(410, 2, 2); await owner.waitTile(mark, 2, 2);
  const offline = await connect({ serverPorts: owner.ports, localName: "RecoveryOffline" });
  await offline.waitInventory(0);
  assert.equal(fresh(ids[1]).loadPlayerState().respawn, null);
  mark = offline.received.length; offline.chat("/respawn");
  const pos = variantValues(await offline.waitVariant("OnSetPos", mark))[1];
  const door = findDoorArrival(fresh(ids[0]).loadWorld("HEADLESS"));
  assert.deepEqual(pos, [door.x * 32, door.y * 32]);
  await stopServer();
  checks.push("startup completes interrupted checkpoint cleanup before admission, fails readiness on an unwritable profile, retries without changing assets and prevents rebuilt checkpoints from reviving an offline player's stale selection");
}

async function runSharedCheckpointChecks() {
  const registry = new LocalIdentityRegistry(dataDirectory);
  const names = ["offline-headless", "CheckpointGuest", "CheckpointTraveler", "CheckpointOffline"];
  const ids = names.map(name => registry.resolve(name).identity.userID);
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
  Object.assign(world.tileAt(30, 0), { fg: 242, extra: createWorldLockExtra({ ownerUserID: ids[0] }) });
  for (const x of [2, 3]) applyBasicTileAction(world.tileAt(x, 2), itemLookup.byID.get(410), { world });
  fresh(ids[0]).saveWorld(world);
  for (const [index, id] of ids.entries()) fresh(id).savePlayerState(new Map([[18, 1], [32, 1], [410, 2]]), {},
    { feedbackSounds: false, instantBreak: true }, index ? { worldName: "HEADLESS", x: 2, y: 2 } : null,
    { displayName: `CheckpointPlayer${id}` }, 321 + id, undefined, null);
  const owner = await connect();
  const guest = await connect({ serverPorts: owner.ports, localName: names[1] });
  const traveler = await connect({ serverPorts: owner.ports, localName: names[2], worldName: "CPELSEWHERE" });
  const before = ids.map(id => fresh(id).loadPlayerState());
  const fence = async c => { const mark = c.received.length; c.chat("/events");
    await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Use /event")); };
  owner.send(TankPacket.from({ type: 0, xPos: 2 * 32, yPos: 32 }));
  let mark = guest.received.length;
  owner.tile(18, 3, 2); await guest.waitTile(mark, 3, 2); await fence(guest);
  assert.equal(guest.received.slice(mark).some(p => variantValues(p)[0] === "SetRespawnPos"), false);
  assert.deepEqual(fresh(ids[1]).loadPlayerState().respawn, before[1].respawn);
  mark = guest.received.length; const travelerMark = traveler.received.length;
  owner.tile(18, 2, 2);
  await guest.waitVariant("SetRespawnPos", mark, v => v[1] === -1);
  await fence(traveler);
  assert.equal(traveler.received.slice(travelerMark).some(p => variantValues(p)[0] === "SetRespawnPos"), false);
  for (const index of [1, 2, 3]) {
    const state = fresh(ids[index]).loadPlayerState();
    assert.deepEqual(state, { ...before[index], respawn: null });
  }
  mark = guest.received.length; owner.tile(410, 2, 2); await guest.waitTile(mark, 2, 2);
  const checkFallback = async () => {
    const mark = guest.received.length; guest.chat("/respawn");
    const pos = variantValues(await guest.waitVariant("OnSetPos", mark))[1];
    const door = findDoorArrival(fresh(ids[0]).loadWorld("HEADLESS"));
    assert.deepEqual(pos, [door.x * 32, door.y * 32]);
  };
  await checkFallback();
  mark = guest.received.length;
  guest.send(TankPacket.from({ type: 0, xPos: 64, yPos: 64 }));
  guest.send(TankPacket.from({ type: 7, xPunch: 2, yPunch: 2 }));
  await guest.waitVariant("SetRespawnPos", mark, v => v[1] === 82);
  mark = guest.received.length; owner.chat("/clear 2 2 2 2");
  await guest.waitVariant("SetRespawnPos", mark, v => v[1] === -1);
  mark = guest.received.length; owner.chat("/undo"); await guest.waitTile(mark, 2, 2);
  await checkFallback();
  assert.equal(fresh(ids[1]).loadPlayerState().respawn, null);
  await stopServer();
  const rejoined = await connect({ localName: names[3] });
  await rejoined.waitInventory(0);
  assert.equal(fresh(ids[3]).loadPlayerState().respawn, null);
  await stopServer();
  checks.push("checkpoint removal clears connected, traveling and offline players' saved selections, preserves assets, sends the native reset only in the affected world and prevents replacement/Undo/restart from restoring old selections");
}

async function runSharedResetChecks() {
  const registry = new LocalIdentityRegistry(dataDirectory);
  const ids = ["offline-headless", "ResetGuest", "ResetOffline", "ResetElsewhere"].map(name => registry.resolve(name).identity.userID);
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  for (const [index, id] of ids.entries()) fresh(id).savePlayerState(new Map([[18, 1], [32, 1], [2, 20]]), {},
    { feedbackSounds: false }, { worldName: index === 3 ? "KEEPWORLD" : "HEADLESS", x: 3, y: 2 }, { displayName: `ResetPlayer${id}` }, 1234 + id, undefined, null);
  const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
  applyBasicTileAction(world.tileAt(3, 2), itemLookup.byID.get(410), { world });
  world.tileAt(5, 2).fg = 2;
  fresh(ids[0]).saveWorld(world);
  const a = await connect(), b = await connect({ serverPorts: a.ports, localName: "ResetGuest" });
  const before = ids.map(id => fresh(id).loadPlayerState());
  for (const state of before.slice(0, 3)) assert.deepEqual(state.respawn, { worldName: "HEADLESS", x: 3, y: 2 });
  const confirm = () => a.send(TextPacket.from(2, "action|dialog_return\ndialog_name|world_reset\nreset_world|HEADLESS\nbuttonClicked|confirm_reset_world"));
  const request = async () => {
    const mark = a.received.length; a.chat("/resetworld");
    await a.waitVariant("OnDialogRequest", mark, v => v[1].includes("end_dialog|world_reset"));
  };
  let mark = a.received.length; confirm();
  await a.waitVariant("OnConsoleMessage", mark, v => v[1].includes("confirmation expired"));
  assert.equal(fresh(ids[0]).loadWorld("HEADLESS").tileAt(5, 2).fg, 2);
  await request();
  mark = a.received.length; a.send(TextPacket.from(3, "action|join_request\nname|RESETOTHER"));
  await a.waitInventory(mark);
  mark = a.received.length; confirm();
  await a.waitVariant("OnConsoleMessage", mark, v => v[1].includes("confirmation expired"));
  mark = a.received.length; a.send(TextPacket.from(3, "action|join_request\nname|HEADLESS"));
  await a.waitInventory(mark);
  await request();
  const marks = [a.received.length, b.received.length]; confirm();
  for (const [index, c] of [a, b].entries()) {
    await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 4, "reset world reload", marks[index]);
    await c.waitInventory(marks[index]);
  }
  for (const [index, id] of ids.entries()) {
    const state = fresh(id).loadPlayerState();
    assert.deepEqual(state.respawn, index === 3 ? before[index].respawn : null);
    assert.equal(state.gems, before[index].gems);
    assert.deepEqual(state.inventory, before[index].inventory);
    assert.deepEqual(state.profile, before[index].profile);
  }
  assert.equal(fresh(ids[0]).loadWorld("HEADLESS").tileAt(5, 2).fg, 0);
  const backup = JSON.parse(readFileSync(join(dataDirectory, "worlds", "HEADLESS.json.pre-reset.json"), "utf8"));
  assert.equal(backup.tiles[2 * backup.width + 5].fg, 2);
  mark = a.received.length;
  b.send(TankPacket.from({ type: 0, xPos: 6 * 32, yPos: 32 }));
  b.tile(2, 6, 2); await a.waitTile(mark, 6, 2);
  assert.equal(fresh(ids[0]).loadWorld("HEADLESS").tileAt(5, 2).fg, 0, "another player's save cannot restore old terrain");
  assert.equal(fresh(ids[0]).loadWorld("HEADLESS").tileAt(6, 2).fg, 2);
  mark = a.received.length; confirm();
  await a.waitVariant("OnConsoleMessage", mark, v => v[1].includes("confirmation expired"));
  assert.equal(fresh(ids[0]).loadWorld("HEADLESS").tileAt(6, 2).fg, 2);
  mark = a.received.length; a.chat("/place 410 3 2"); await a.waitTile(mark, 3, 2);
  await stopServer();
  const offline = await connect({ localName: "ResetOffline" }); await offline.waitInventory(0);
  assert.equal(fresh(ids[2]).loadPlayerState().respawn, null);
  assert.deepEqual(fresh(ids[3]).loadPlayerState(), before[3]);
  await stopServer();
  checks.push("world reset requires a live world-bound confirmation, reloads occupants, preserves assets, clears online/offline checkpoint selections without changing other worlds' selections, retains a backup and prevents stale peers, replay or replacement from restoring old state");
}

// Fixture profile replacements explicitly clear XP; partial writes retain it.
// See --xp-fixture-transitions-only for the full-suite sequencing regression.
async function runWorldPowerChecks() {
  const registry = new LocalIdentityRegistry(dataDirectory);
  const names = ["offline-headless", "PowerGuest", "PowerElsewhere"];
  const ids = names.map(name => registry.resolve(name).identity.userID);
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  const previousEffects = ids.map(id => fresh(id).loadTemporaryEffects());
  for (const id of ids) {
    fresh(id).savePlayerState(new Map([[18, 1], [32, 1], [98, 1], [156, 1], [2072, 1]]), {},
      { feedbackSounds: false, instantBreak: true }, null, { displayName: `PowerPlayer${id}` }, undefined, undefined, null);
    fresh(id).saveTemporaryEffects(new Map());
  }
  const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
  Object.assign(world.tileAt(30, 0), { fg: 242, extra: createWorldLockExtra({ ownerUserID: ids[0] }) });
  Object.assign(world.tileAt(3, 2), { fg: 2072, extra: { flags: 0, flags2: 0 } });
  fresh(ids[0]).saveWorld(world);
  const owner = await connect();
  const guest = await connect({ serverPorts: owner.ports, localName: names[1] });
  const elsewhere = await connect({ serverPorts: owner.ports, localName: names[2], worldName: "POWEROTHER" });
  owner.send(TankPacket.from({ type: 0, xPos: 3 * 32, yPos: 32 }));
  guest.send(TankPacket.from({ type: 0, xPos: 3 * 32, yPos: 32 }));
  const clients = [owner, guest, elsewhere];
  const ownID = c => Number(/netID\|(\d+)/u.exec(variantValues(c.received.find(p => {
    const v = variantValues(p); return v[0] === "OnSpawn" && v[1].includes("type|local");
  }))[1])[1]);
  const actorIDs = clients.map(ownID);
  const isState = (p, id) => p.readUInt32LE(0) === 4 && p[4] === 20 && p.readInt32LE(8) === id;
  const baseline = await Promise.all(clients.map((c, index) => c.waitPacket(p => isState(p, actorIDs[index]), "initial character state", 0)));
  const fence = async c => {
    const mark = c.received.length; c.chat("/events");
    await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Use /event"));
  };
  const edit = async fields => {
    let mark = owner.received.length; owner.tile(32, 3, 2);
    await owner.waitVariant("OnDialogRequest", mark, v => v[1].includes("end_dialog|xenonite_edit"));
    const marks = clients.map(c => c.received.length);
    owner.send(TextPacket.from(2, `action|dialog_return\ndialog_name|xenonite_edit\ntilex|3\ntiley|2\nbuttonClicked|Update\n${fields}`));
    await owner.waitTile(marks[0], 3, 2);
    for (const c of [owner, guest]) await c.waitVariant("OnConsoleMessage", marks[clients.indexOf(c)],
      v => v[1] === "The Xenonite Crystal has shifted...");
    return marks;
  };
  let marks = await edit("checkbox_force_dbl|1\ncheckbox_force_spd|1\ncheckbox_force_pun|1");
  for (const c of [owner, guest]) {
    for (const id of actorIDs.slice(0, 2)) {
      const state = await c.waitPacket(p => isState(p, id) && (p.readUInt32LE(24) & 2) !== 0,
        `Xenonite double jump applied to avatar ${id}`, marks[clients.indexOf(c)]);
      assert.ok(state.readFloatLE(28) > baseline[0].readFloatLE(28));
      assert.ok(state.readFloatLE(32) > baseline[0].readFloatLE(32));
    }
  }
  await fence(elsewhere);
  assert.equal(elsewhere.received.slice(marks[2]).some(p => p.readUInt32LE(0) === 4 && p[4] === 20), false);
  marks = await edit("checkbox_force_dbl|0\ncheckbox_force_spd|0\ncheckbox_force_pun|0");
  for (const c of [owner, guest]) for (const [index, id] of actorIDs.slice(0, 2).entries()) {
    const state = await c.waitPacket(p => isState(p, id) && (p.readUInt32LE(24) & 2) === 0,
      `Xenonite powers removed from avatar ${id}`, marks[clients.indexOf(c)]);
    assert.equal(state.readFloatLE(28), baseline[index].readFloatLE(28));
  }
  const verifyJump = async (marks, enabled) => {
    for (const c of [owner, guest]) {
      await c.waitPacket(p => isState(p, actorIDs[1]) && Boolean(p.readUInt32LE(24) & 2) === enabled,
        `guest double jump ${enabled ? "enabled" : "disabled"}`, marks[clients.indexOf(c)]);
    }
    await fence(elsewhere);
    assert.equal(elsewhere.received.slice(marks[2]).some(p => p.readUInt32LE(0) === 4 && p[4] === 20), false);
  };
  marks = clients.map(c => c.received.length);
  guest.send(TankPacket.from({ type: 10, info: 156 }));
  await verifyJump(marks, true);
  marks = await edit("checkbox_block_dbl|1"); await verifyJump(marks, false);
  // Denied edits must not change the crystal or republish another player's powers.
  marks = clients.map(c => c.received.length);
  guest.tile(32, 3, 2);
  const visitorView = variantValues(await guest.waitVariant("OnDialogRequest", marks[1], v => v[1].includes("end_dialog|xenonite_edit")))[1];
  assert.doesNotMatch(visitorView, /add_checkbox\|/);
  assert.match(visitorView, /Block Double Jump: Yes/);
  guest.send(TextPacket.from(2, "action|dialog_return\ndialog_name|xenonite_edit\ntilex|3\ntiley|2\nbuttonClicked|Update\ncheckbox_force_dbl|1"));
  await fence(guest); await fence(owner);
  assert.equal(fresh(ids[0]).loadWorld("HEADLESS").tileAt(3, 2).extra.flags, 2);
  assert.equal(owner.received.slice(marks[0]).some(p => p.readUInt32LE(0) === 4 && p[4] === 20), false);
  marks = clients.map(c => c.received.length); owner.tile(32, 3, 2);
  await owner.waitVariant("OnDialogRequest", marks[0], v => v[1].includes("end_dialog|xenonite_edit"));
  owner.send(TextPacket.from(2, "action|dialog_return\ndialog_name|xenonite_edit\ntilex|3\ntiley|2\nbuttonClicked|Cancel\ncheckbox_force_dbl|1"));
  await fence(owner);
  assert.equal(fresh(ids[0]).loadWorld("HEADLESS").tileAt(3, 2).extra.flags, 2);
  assert.equal(owner.received.slice(marks[0]).some(p => p.readUInt32LE(0) === 4 && p[4] === 20), false);
  for (const [command, enabled] of [["/clear 3 2 3 2", true], ["/undo", false]]) {
    marks = clients.map(c => c.received.length); owner.chat(command);
    await owner.waitTile(marks[0], 3, 2); await verifyJump(marks, enabled);
  }
  marks = clients.map(c => c.received.length); owner.tile(18, 3, 2);
  await owner.waitTile(marks[0], 3, 2); await verifyJump(marks, true);
  assert.equal(fresh(ids[0]).loadWorld("HEADLESS").tileAt(3, 2).fg, 0);
  marks = clients.map(c => c.received.length); owner.tile(2072, 3, 2);
  await owner.waitTile(marks[0], 3, 2); await verifyJump(marks, true);
  marks = await edit("checkbox_block_dbl|1"); await verifyJump(marks, false);
  assert.equal(fresh(ids[1]).loadPlayerState().clothing.back, 156);
  assert.equal(fresh(ids[1]).loadPlayerState().inventory.get(156), 1);
  await stopServer();
  const restarted = await connect({ localName: names[1] });
  const restoredState = await restarted.waitPacket(p => isState(p, 1), "restored Xenonite policy", 0);
  assert.equal(restoredState.readUInt32LE(24) & 2, 0);
  assert.equal(fresh(ids[1]).loadPlayerState().clothing.back, 156);
  await stopServer();
  for (const [index, id] of ids.entries()) fresh(id).saveTemporaryEffects(previousEffects[index]);
  checks.push("Xenonite edits, removal, undo and replacement update every same-world avatar's powers; equipment survives blocking and restart, visitors see read-only settings, denied/cancelled edits have no effect and other worlds remain isolated");
}

async function runLocalIdentityChecks() {
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  const registry = new LocalIdentityRegistry(dataDirectory);
  const firstID = registry.resolve("offline-headless").identity.userID;
  const secondID = registry.resolve("BuilderTwo").identity.userID;
  assert.equal(firstID, 1);
  assert.equal(secondID, 2);
  const first = fresh(1), second = first.forPlayer(2);
  // Earlier full-suite cases earn XP at a custom level. The independent
  // identity fixture intentionally resets both the profile and its XP history.
  const previous = first.loadPlayerState();
  first.savePlayerState(previous.inventory, previous.clothing, previous.controls,
    previous.respawn, { ...previous.profile, level: 73 }, previous.gems,
    previous.firesExtinguished, { level: 73, xp: 113 });
  first.savePlayerState(new Map([[18, 1], [32, 1], [2, 20], [242, 3]]), {},
    { instantBreak: false, feedbackSounds: false }, null, { displayName: "Alice", skinColor: 0xff112233 }, 100, 0, null);
  second.savePlayerState(new Map([[18, 1], [32, 1], [2, 40], [242, 4], [98, 1]]), {},
    { instantBreak: false, feedbackSounds: false }, null, { displayName: "Bob", skinColor: 0xffabcdef }, 200, 0, null);
  const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
  Object.assign(world.tileAt(30, 0), { fg: 242, extra: createWorldLockExtra({ ownerUserID: 1 }) });
  first.saveWorld(world);
  let a = await connect(), b = await connect({ serverPorts: a.ports, localName: "BuilderTwo" });
  await a.waitInventory(0); await b.waitInventory(0);
  const ownSpawn = c => variantValues(c.received.find(p => {
    const v = variantValues(p); return v[0] === "OnSpawn" && v[1].includes("type|local");
  }))[1];
  assert.match(ownSpawn(a), /netID\|1\nuserID\|1/);
  assert.match(ownSpawn(b), /netID\|2\nuserID\|2/);
  await a.waitVariant("OnSpawn", 0, v => v[1].includes("userID|2") && !v[1].includes("type|local"));
  await b.waitVariant("OnSpawn", 0, v => v[1].includes("userID|1") && !v[1].includes("type|local"));
  assert.equal(inventoryEntries(await a.waitInventory(0)).get(2), 20);
  assert.equal(inventoryEntries(await b.waitInventory(0)).get(2), 40);
  const fence = async c => { const mark = c.received.length; c.tile(32, 39, 1); await c.waitTile(mark, 39, 1); };
  const travel = async (c, name) => {
    const mark = c.received.length;
    c.send(TextPacket.from(3, `action|join_request\nname|${name}`));
    await c.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 4, "travel world", mark);
    await c.waitInventory(mark); await fence(c);
  };
  const move = async (c, observer, avatarID, x = 160, y = 64) => {
    const mark = observer.received.length;
    c.send(TankPacket.from({ type: 0, netID: 999, xPos: x, yPos: y }));
    const packet = await observer.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 0 && p.readInt32LE(8) === avatarID, "authoritative movement", mark);
    assert.equal(packet.readFloatLE(28), x); assert.equal(packet.readFloatLE(32), y);
  };
  await fence(a); await fence(b);
  await move(b, a, 2);
  await move(a, b, 1);
  let markA = a.received.length, markB = b.received.length;
  a.tile(2, 3, 2);
  assert.equal((await a.waitTile(markA, 3, 2)).readUInt16LE(60), 2);
  assert.equal((await b.waitTile(markB, 3, 2)).readUInt16LE(60), 2);
  await a.waitInventory(markA);
  markA = a.received.length; markB = b.received.length;
  b.tile(2, 4, 2); await b.waitTile(markB, 4, 2); await fence(a);
  assert.equal(fresh(2).loadPlayerState().inventory.get(2), 40);
  assert.equal(fresh(1).loadWorld("HEADLESS").tileAt(4, 2).fg, 0);
  assert.equal(a.received.slice(markA).some(p => p.readUInt32LE(0) === 4 && p[4] === 5 && p.readInt32LE(48) === 4 && p.readInt32LE(52) === 2), false);
  await move(b, a, 2, 30 * 32, 0);
  markB = b.received.length; b.tile(32, 30, 0);
  await b.waitVariant("OnDialogRequest", markB, v => v[1].includes("end_dialog|lock_view"));
  await move(b, a, 2);
  const setPublic = async value => {
    await move(a, b, 1, 30 * 32, 0);
    const mark = a.received.length; a.tile(32, 30, 0);
    await a.waitVariant("OnDialogRequest", mark, v => v[1].includes("end_dialog|lock_edit"));
    a.send(TextPacket.from(2, `action|dialog_return\ndialog_name|lock_edit\ntilex|30\ntiley|0\ncheckbox_public|${value}\nbuttonClicked|OK`));
    await a.waitTile(mark, 30, 0); await fence(a);
    await move(a, b, 1);
  };
  await setPublic(1);
  markA = a.received.length; markB = b.received.length;
  b.tile(2, 4, 2); await b.waitInventory(markB); await a.waitTile(markA, 4, 2);
  assert.equal(fresh(1).loadWorld("HEADLESS").tileAt(3, 2).fg, 2);
  assert.equal(fresh(1).loadWorld("HEADLESS").tileAt(4, 2).fg, 2);
  assert.equal(fresh(1).loadPlayerState().inventory.get(2), 19);
  assert.equal(fresh(2).loadPlayerState().inventory.get(2), 39);

  // Real Drop/collect transfers, with the recipient's avatar ID in the effect.
  markA = a.received.length;
  a.send(TextPacket.from(2, "action|drop\nitemID|2"));
  await a.waitVariant("OnDialogRequest", markA, v => v[1].includes("local_inventory_drop"));
  a.send(TextPacket.from(2, "action|dialog_return\ndialog_name|local_inventory_drop\nbuttonClicked|inventory_drop_confirm\ninventory_amount|3"));
  await a.waitInventory(markA); await fence(a);
  const dropped = fresh(1).loadWorld("HEADLESS").droppedObjects.find(o => o.itemID === 2);
  assert.ok(dropped);
  markA = a.received.length; markB = b.received.length;
  b.send(TankPacket.from({ type: 11, state: 0, info: dropped.uid, xPos: dropped.x, yPos: dropped.y, xPunch: droppedObjectPickupToken(dropped.x, dropped.y) }));
  await b.waitInventory(markB);
  await a.waitPacket(p => p.readUInt32LE(0) === 4 && p[4] === 14 && p.readInt32LE(8) === 2 && p.readInt32LE(24) === dropped.uid, "other avatar collects drop", markA);
  assert.equal(fresh(1).loadPlayerState().inventory.get(2), 16);
  assert.equal(fresh(2).loadPlayerState().inventory.get(2), 42);
  markA = a.received.length; a.chat("/drop 112 7");
  await a.waitVariant("OnConsoleMessage", markA, v => v[1].includes("Dropped")); await fence(a);
  const gems = fresh(1).loadWorld("HEADLESS").droppedObjects.find(o => o.itemID === 112);
  assert.ok(gems);
  markB = b.received.length;
  b.send(TankPacket.from({ type: 11, state: 0, info: gems.uid, xPos: gems.x, yPos: gems.y, xPunch: droppedObjectPickupToken(gems.x, gems.y) }));
  await b.waitVariant("OnSetBux", markB); await fence(b);
  assert.equal(fresh(1).loadPlayerState().gems, 100);
  assert.equal(fresh(2).loadPlayerState().gems, 207);
  markA = a.received.length; markB = b.received.length;
  b.send(TankPacket.from({ type: 10, info: 98, netID: 1 }));
  const appearance = await a.waitVariant("OnSetClothing", markA);
  assert.equal(appearance.readInt32LE(8), 2);
  await b.waitInventory(markB);
  assert.equal(fresh(2).loadPlayerState().clothing.hand, 98);
  assert.equal(fresh(1).loadPlayerState().clothing.hand, 0);
  markA = a.received.length;
  b.send(TextPacket.from(2, "action|setSkin\ncolor|0xff224466"));
  const skinUpdate = await a.waitVariant("OnSetClothing", markA, v => v.includes(0xff224466));
  assert.equal(skinUpdate.readInt32LE(8), 2);
  await fence(b); markB = b.received.length;
  b.send(TextPacket.from(2, "action|dialog_return\ndialog_name|sandbox_profile\nbuttonClicked|Save\nprofile_name|Builder Renamed\nprofile_level|17\nprofile_skin|0xff224466"));
  await a.waitVariant("OnNameChanged", markA, v => v[1].includes("Builder Renamed"));
  await b.waitVariant("SetHasGrowID", markB, v => v[2] === "BuilderTwo"); await fence(b);
  assert.equal(fresh(2).loadPlayerState().profile.skinColor, 0xff224466);
  assert.equal(fresh(1).loadPlayerState().profile.skinColor, 0xff112233);

  // Inspect another avatar's current outfit through the native Wrench action.
  const wrenchOther = async () => {
    const mark = a.received.length;
    a.send(TextPacket.from(2, "action|wrench\nnetid|2"));
    return variantValues(await a.waitVariant("OnDialogRequest", mark, v => v[1].includes("end_dialog|popup")))[1];
  };
  const inspectReply = (dialog, button, id = 2) => a.send(TextPacket.from(2,
    `action|dialog_return\ndialog_name|${dialog}\nnetID|${id}\nbuttonClicked|${button}`));
  const playerSavesBeforeInspection = [fresh(1).loadPlayerState(), fresh(2).loadPlayerState()];
  let menu = await wrenchOther();
  assert.match(menu, /Builder Renamed/); assert.match(menu, /show_clothes/);
  assert.doesNotMatch(menu, /profile_skin|dashboard_profile|Gems:/);
  markA = a.received.length; inspectReply("popup", "show_clothes");
  let clothes = variantValues(await a.waitVariant("OnDialogRequest", markA, v => v[1].includes("end_dialog|worn_clothes")))[1];
  assert.ok(clothes.includes("|left|98|"));
  markA = a.received.length; inspectReply("worn_clothes", "back");
  await a.waitVariant("OnDialogRequest", markA, v => v[1].includes("end_dialog|popup"));
  // Read live clothing at click time, even if it changed since the menu opened.
  markB = b.received.length; b.send(TankPacket.from({ type: 10, info: 98 })); await b.waitInventory(markB); await fence(b);
  markA = a.received.length; inspectReply("popup", "show_clothes");
  clothes = variantValues(await a.waitVariant("OnDialogRequest", markA, v => v[1].includes("end_dialog|worn_clothes")))[1];
  assert.match(clothes, /No clothes equipped/);
  markB = b.received.length; b.send(TankPacket.from({ type: 10, info: 98 })); await b.waitInventory(markB); await fence(b);
  await wrenchOther();
  markA = a.received.length; inspectReply("popup", "show_clothes", 1);
  await a.waitVariant("OnConsoleMessage", markA, v => v[1].includes("menu expired"));
  assert.equal(a.received.slice(markA).some(p => variantValues(p)[0] === "OnDialogRequest"), false);
  assert.deepEqual([fresh(1).loadPlayerState(), fresh(2).loadPlayerState()], playerSavesBeforeInspection);

  // Unlogged peers cannot act, and a duplicate handle cannot load a second copy.
  const duplicate = await connect({ serverPorts: a.ports, autoLogin: false });
  const before = fresh(1).loadPlayerState();
  const registryBefore = registry.load();
  duplicate.send(TextPacket.from(2, "protocol|225\ntankIDName|invalid/name"));
  await duplicate.waitVariant("OnConsoleMessage", 0, v => v[1].includes("Choose a local profile name"));
  assert.deepEqual(registry.load(), registryBefore);
  duplicate.chat("/item 2 199"); duplicate.tile(242, 7, 2);
  duplicate.close(); // a rejected login is disconnected by the server
  const retry = await connect({ serverPorts: a.ports, autoLogin: false });
  retry.send(TextPacket.from(2, "protocol|225\ntankIDName|OFFLINE-HEADLESS"));
  await retry.waitVariant("OnConsoleMessage", 0, v => v[1].includes("Already playing"));
  assert.deepEqual(fresh(1).loadPlayerState(), before);
  assert.equal(fresh(1).loadWorld("HEADLESS").tileAt(7, 2).fg, 0);
  for (const peer of [duplicate, retry]) assert.equal(peer.received.some(p => variantValues(p)[0] === "OnSuperMainStartAcceptLogonHrdxs47254722215a"), false);
  retry.close();
  const newcomer = await connect({ serverPorts: a.ports, localName: "NewThird" });
  await newcomer.waitInventory(0);
  const newcomerID = registry.load().identities.find(identity => identity.key === "newthird").userID;
  assert.equal(newcomerID, 3);
  assert.equal(fresh(3).loadPlayerState().profile.displayName, "NewThird");
  assert.equal(fresh(3).loadPlayerState().gems, 0);
  assert.equal(fresh(3).loadPlayerState().clothing.hand, 0);
  assert.notDeepEqual(fresh(3).loadPlayerState().inventory, before.inventory);
  markA = a.received.length; newcomer.disconnect();
  await a.waitVariant("OnRemove", markA, v => v[1].includes("netID|3")); newcomer.close();

  markA = a.received.length;
  await wrenchOther();
  await travel(b, "BOBHOME");
  await a.waitVariant("OnRemove", markA, v => v[1].includes("netID|2"));
  b.send(TankPacket.from({ type: 0, xPos: 3 * 32, yPos: 0 }));
  markB = b.received.length; b.tile(242, 3, 0); await b.waitInventory(markB); await b.waitTile(markB, 3, 0);
  assert.equal(fresh(2).loadWorld("BOBHOME").tileAt(3, 0).extra.ownerUserID, 2);
  assert.equal(fresh(2).loadPlayerState().inventory.get(242), 3);
  assert.equal(fresh(1).loadPlayerState().inventory.get(242), 3);
  await travel(b, "HEADLESS");
  markA = a.received.length; inspectReply("popup", "show_clothes");
  await a.waitVariant("OnConsoleMessage", markA, v => v[1].includes("menu expired"));
  await wrenchOther();
  markA = a.received.length; b.disconnect();
  await a.waitVariant("OnRemove", markA, v => v[1].includes("netID|2")); b.close();
  b = await connect({ serverPorts: a.ports, localName: "buildertwo" }); await b.waitInventory(0);
  markA = a.received.length; inspectReply("popup", "show_clothes");
  await a.waitVariant("OnConsoleMessage", markA, v => v[1].includes("menu expired"));
  assert.match(ownSpawn(b), /userID\|2/); assert.match(ownSpawn(b), /Builder Renamed/);
  const firstState = fresh(1).loadPlayerState(), secondState = fresh(2).loadPlayerState();
  await stopServer();
  // UID 2 can be the first avatar after restart; persistent and runtime IDs differ.
  b = await connect({ localName: "BuilderTwo" }); await b.waitInventory(0);
  assert.match(ownSpawn(b), /netID\|1\nuserID\|2/);
  a = await connect({ serverPorts: b.ports }); await a.waitInventory(0);
  assert.match(ownSpawn(a), /netID\|2\nuserID\|1/);
  assert.deepEqual(fresh(1).loadPlayerState(), firstState);
  assert.deepEqual(fresh(2).loadPlayerState(), secondState);
  await stopServer();
  checks.push("two local identities keep inventory, gems, clothes, skin and profile state separate; native avatars join/move/leave with server-assigned IDs, share placement and drop/collect effects, inspect live worn clothes through bound Wrench menus that expire on travel/reconnect, enforce owner/public lock rules, reject duplicate and prelogin actions, and retain user IDs when avatar order changes after restart");
}

async function runLockInvitationChecks() {
  const registry = new LocalIdentityRegistry(dataDirectory);
  assert.equal(registry.resolve("offline-headless").identity.userID, 1);
  assert.equal(registry.resolve("BuilderTwo").identity.userID, 2);
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  for (const id of [1, 2]) fresh(id).savePlayerState(new Map([[18, 1], [32, 1], [242, 3], [2, 20]]), {},
    { instantBreak: true, feedbackSounds: true }, null, { displayName: id === 2 ? "Owner" : "Guest" }, 123 * id, undefined, null);
  const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
  Object.assign(world.tileAt(30, 0), { fg: 242, extra: createWorldLockExtra({ ownerUserID: 2 }) });
  fresh(2).saveWorld(world);
  // Both players stand next to the lock (wrenches have build reach).
  const near = c => c.send(TankPacket.from({ type: 0, xPos: 31 * 32, yPos: 32 }));
  let owner = await connect({ localName: "BuilderTwo" }); await owner.waitInventory(0); near(owner);
  let guest = await connect({ serverPorts: owner.ports }); await guest.waitInventory(0); near(guest);
  const beforePlayers = [fresh(1).loadPlayerState(), fresh(2).loadPlayerState()];
  const access = () => fresh(1).loadWorld("HEADLESS").tileAt(30, 0).extra.accessIDs;
  const fence = async c => { const mark = c.received.length; c.tile(32, 39, 1); await c.waitTile(mark, 39, 1); };
  const edit = async (fields = "playerNetID|2") => {
    const mark = owner.received.length; owner.tile(32, 30, 0);
    const dialog = await owner.waitVariant("OnDialogRequest", mark, v => v[1].includes("end_dialog|lock_edit"));
    owner.send(TextPacket.from(2, `action|dialog_return\ndialog_name|lock_edit\ntilex|30\ntiley|0\ncheckbox_public|0\nbuttonClicked|OK\n${fields}`));
    await fence(owner);
    return variantValues(dialog);
  };
  const invite = async () => {
    const mark = guest.received.length;
    const dialog = await edit();
    assert.match(dialog[1], /add_player_picker\|playerNetID/);
    await guest.waitVariant("OnConsoleMessage", mark, v => v[1].includes("Wrench yourself"));
    await guest.waitVariant("OnPlayPositioned", mark, v => String(v[1]).includes("secret.wav"));
    assert.deepEqual(access(), []);
  };
  const openAcceptance = async () => {
    let mark = guest.received.length; guest.send(TextPacket.from(2, "action|wrench\nnetid|2"));
    await guest.waitVariant("OnDialogRequest", mark, v => v[1].includes("add_button|acceptlock|"));
    mark = guest.received.length;
    guest.send(TextPacket.from(2, "action|dialog_return\ndialog_name|sandbox_player_dashboard\nbuttonClicked|acceptlock"));
    await guest.waitVariant("OnDialogRequest", mark, v => v[1].includes("end_dialog|acceptaccess|No|Yes|"));
  };
  const answer = async value => {
    guest.send(TextPacket.from(2, `action|dialog_return\ndialog_name|acceptaccess\nbuttonClicked|${value}`));
    await fence(guest);
  };
  // A forged Yes cannot bypass either invitation or confirmation.
  await answer("Yes"); assert.deepEqual(access(), []);
  await invite(); await answer("Yes"); assert.deepEqual(access(), []);
  await openAcceptance(); await answer("No"); await answer("Yes"); assert.deepEqual(access(), []);
  await invite(); await openAcceptance();
  const blockedWrite = fresh(1).worldPath("HEADLESS") + ".tmp";
  mkdirSync(blockedWrite);
  await answer("Yes"); assert.deepEqual(access(), []);
  rmSync(blockedWrite, { recursive: true });
  await openAcceptance();
  let mark = owner.received.length;
  await answer("Yes"); await owner.waitTile(mark, 30, 0);
  assert.deepEqual(access(), [1]); // Guest is avatar 2 but persistent UID 1.
  await answer("Yes"); assert.deepEqual(access(), [1]);
  assert.deepEqual([fresh(1).loadPlayerState(), fresh(2).loadPlayerState()], beforePlayers);
  mark = guest.received.length;
  mkdirSync(blockedWrite);
  await edit("checkbox_1|0"); assert.deepEqual(access(), [1]);
  rmSync(blockedWrite, { recursive: true });
  const dialog = await edit("checkbox_1|0"); await guest.waitTile(mark, 30, 0);
  await guest.waitVariant("OnPlayPositioned", mark, v => v[1] === "audio/dialog_cancel.wav");
  assert.match(dialog[1], /add_checkbox\|checkbox_1\|Guest\|1/); assert.deepEqual(access(), []);
  // Unknown checkbox IDs cannot change public settings or access.
  await edit("checkbox_99|0"); assert.deepEqual(access(), []);
  await invite(); await openAcceptance();
  mark = guest.received.length; owner.disconnect();
  await guest.waitVariant("OnRemove", mark, v => v[1].includes("netID|1")); owner.close();
  owner = await connect({ serverPorts: guest.ports, localName: "BuilderTwo" }); await owner.waitInventory(0); near(owner);
  await answer("Yes"); assert.deepEqual(access(), []);
  // Destroy/rebuild with the identical owner, item and empty access list is stale.
  await invite(); await openAcceptance();
  mark = owner.received.length; owner.tile(18, 30, 0); await owner.waitTile(mark, 30, 0);
  mark = owner.received.length; owner.tile(242, 30, 0); await owner.waitTile(mark, 30, 0);
  await answer("Yes"); assert.deepEqual(access(), []);
  // Travel invalidates both the pending offer and its confirmation.
  await invite(); await openAcceptance();
  mark = owner.received.length;
  const guestTravelMark = guest.received.length;
  guest.send(TextPacket.from(3, "action|join_request\nname|INVITETRAVEL"));
  await owner.waitVariant("OnRemove", mark, v => v[1].includes("netID|2"));
  await guest.waitInventory(guestTravelMark); await fence(guest);
  mark = guest.received.length; guest.send(TextPacket.from(3, "action|join_request\nname|HEADLESS"));
  await guest.waitInventory(mark); await fence(guest);
  await answer("Yes"); assert.deepEqual(access(), []);
  await invite(); await openAcceptance(); await answer("Yes"); assert.deepEqual(access(), [1]);
  await stopServer();
  owner = await connect({ localName: "BuilderTwo" }); await owner.waitInventory(0); near(owner);
  guest = await connect({ serverPorts: owner.ports }); await guest.waitInventory(0);
  guest.send(TankPacket.from({ type: 0, xPos: 6 * 32, yPos: 64 }));
  assert.deepEqual(access(), [1]);
  mark = guest.received.length; guest.tile(2, 4, 2); await guest.waitInventory(mark);
  assert.equal(fresh(1).loadWorld("HEADLESS").tileAt(4, 2).fg, 2);
  await edit("checkbox_1|0");
  mark = guest.received.length; guest.tile(2, 5, 2); await guest.waitTile(mark, 5, 2);
  assert.equal(fresh(1).loadWorld("HEADLESS").tileAt(5, 2).fg, 0);
  assert.equal(fresh(1).loadPlayerState().inventory.get(2), 19);
  await stopServer();
  checks.push("native lock picker resolves avatar IDs to persistent users; self-Wrench requires explicit confirmed acceptance, broadcasts access, persists across restart, revokes building immediately, and rejects forged/replayed replies, cancelled offers, disconnects, travel and identical lock replacement without changing player assets");
}

async function runSharedDamageChecks() {
  const registry = new LocalIdentityRegistry(dataDirectory);
  registry.resolve("offline-headless"); registry.resolve("BuilderTwo");
  const visitorID = registry.resolve("DamageVisitor").identity.userID;
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  for (const id of [1, 2, visitorID]) fresh(id).savePlayerState(
    new Map([[18, 1], [32, 1], [2, 20], [98, 1], [3066, 1], [3616, 1], [1008, id === 2 ? 200 : 1]]), {},
    { instantBreak: false, feedbackSounds: false, buildRange: 255, punchRange: 255 }, null, { displayName: `Damage${id}` }, id * 100, undefined, null);
  const world = LocalWorld.create("HEADLESS", 40, 24, { itemLookup });
  Object.assign(world.tileAt(30, 0), { fg: 242, extra: createWorldLockExtra({ ownerUserID: 1, accessIDs: [2] }) });
  for (const x of [2, 3, 4, 5, 6, 13, 14, 15, 16, 17, 18]) world.tileAt(x, 2).fg = 2;
  world.tileAt(7, 2).bg = 14;
  for (const [x, id] of [[8, 596], [9, 866], [10, 3616], [11, 456], [12, 320], [19, 1008]]) {
    applyBasicTileAction(world.tileAt(x, 2), itemLookup.byID.get(id), { world });
    world.tileAt(x, 2).flags |= 0x80;
  }
  world.tileAt(9, 2).extra.placedAtMs = Date.now();
  world.tileAt(19, 2).extra.placedAtMs = Date.now();
  fresh(1).saveWorld(world);
  const away = LocalWorld.create("DAMAGEAWAY", 40, 24, { itemLookup });
  away.tileAt(4, 2).fg = 2; fresh(1).saveWorld(away);
  let a = await connect(), b = await connect({ serverPorts: a.ports, localName: "BuilderTwo" });
  const visitor = await connect({ serverPorts: a.ports, localName: "DamageVisitor" });
  await a.waitInventory(0); await b.waitInventory(0); await visitor.waitInventory(0);
  const beforePlayers = [1, 2, visitorID].map(id => fresh(id).loadPlayerState());
  const tileAt = x => fresh(1).loadWorld("HEADLESS").tileAt(x, 2);
  const fence = async c => { const mark = c.received.length; c.tile(32, 39, 1); await c.waitTile(mark, 39, 1); };
  const punch = async (c, observer, x, { final = false, avatarID = c === a ? 1 : 2, damage = 6 } = {}) => {
    const mark = observer.received.length; c.tile(18, x, 2);
    if (final) await observer.waitTile(mark, x, 2);
    else {
      const packet = await waitPunchDamage(observer, mark, x, 2);
      assert.equal(packet.readInt32LE(8), avatarID); assert.equal(packet.readInt32LE(24), damage);
    }
    await fence(c);
  };
  const deny = async x => {
    const mark = visitor.received.length; visitor.tile(18, x, 2); await visitor.waitTile(mark, x, 2); await fence(visitor);
  };
  // Normal damage is cumulative across actors, with native observer packets.
  await punch(a, b, 2); await punch(b, a, 2); await punch(a, b, 2, { final: true });
  assert.equal(tileAt(2).fg, 0);
  await punch(a, b, 3); await deny(3); await punch(a, b, 3);
  await deny(3); await punch(b, a, 3, { final: true }); assert.equal(tileAt(3).fg, 0);
  // Unrelated edits and tool selection cannot heal the damaged tile.
  await punch(a, b, 6); await punch(b, a, 6);
  let mark = a.received.length; a.tile(2, 20, 2); await a.waitInventory(mark); await fence(a);
  await punch(b, a, 6, { final: true }); assert.equal(tileAt(6).fg, 0);
  // Backgrounds share the same restoration and cross-player damage rules.
  await punch(a, b, 7); await punch(b, a, 7); await punch(a, b, 7, { final: true });
  assert.equal(tileAt(7).bg, 0);
  // Mixed tool strengths contribute raw damage to one pool.
  await punch(a, b, 13);
  mark = b.received.length; b.send(TankPacket.from({ type: 10, info: 98 })); await b.waitVariant("OnSetClothing", mark);
  await punch(b, a, 13, { damage: 8 }); await punch(a, b, 13, { final: true });
  mark = b.received.length; b.send(TankPacket.from({ type: 10, info: 98 })); await b.waitVariant("OnSetClothing", mark);
  // A Fire Hose cannot heal or extend another player's damage.
  await punch(a, b, 14); await punch(a, b, 14);
  mark = b.received.length; b.send(TankPacket.from({ type: 10, info: 3066 })); await b.waitVariant("OnSetClothing", mark);
  mark = b.received.length; b.tile(18, 14, 2); await b.waitTile(mark, 14, 2);
  await punch(a, b, 14, { final: true });
  mark = b.received.length; b.send(TankPacket.from({ type: 10, info: 3066 })); await b.waitVariant("OnSetClothing", mark);
  // Leaving and returning preserves the tile's own clock and accumulated hits.
  await punch(a, b, 4); await punch(a, b, 4);
  mark = b.received.length; a.send(TextPacket.from(3, "action|join_request\nname|DAMAGEAWAY"));
  await b.waitVariant("OnRemove", mark); await fence(a);
  a.tile(18, 4, 2); await fence(a);
  assert.equal(fresh(1).loadWorld("DAMAGEAWAY").tileAt(4, 2).fg, 2);
  mark = a.received.length; a.send(TextPacket.from(3, "action|join_request\nname|HEADLESS")); await a.waitInventory(mark); await fence(a);
  await punch(b, a, 4, { final: true }); assert.equal(tileAt(4).fg, 0);
  // Replacement at the same coordinates must not inherit the old material's hits.
  await punch(a, b, 5); await punch(b, a, 5);
  mark = a.received.length; a.chat("/clear 5 2 5 2"); await a.waitTile(mark, 5, 2);
  mark = a.received.length; a.tile(2, 5, 2); await a.waitInventory(mark); await fence(a);
  await punch(a, b, 5); await punch(b, a, 5); assert.equal(tileAt(5).fg, 2);
  await punch(a, b, 5, { final: true });
  // Interactive state changes and public zero-damage uses preserve shared health.
  for (const [x, id, hits] of [[8, 596, 10], [9, 866, 6], [10, 3616, 30], [11, 456, 10], [12, 320, 4]]) {
    for (let hit = 1; hit < hits; hit++) {
      await punch(hit % 2 ? a : b, hit % 2 ? b : a, x);
      if (hit === 1 && [10, 11, 12].includes(x)) {
        mark = visitor.received.length; visitor.tile(18, x, 2);
        if (x === 11) {
          const packet = await waitPunchDamage(visitor, mark, x, 2); assert.equal(packet.readInt32LE(24), 0);
        } else await visitor.waitTile(mark, x, 2);
        await fence(visitor);
      }
      assert.equal(tileAt(x).fg, id);
    }
    await punch(b, a, x, { final: true }); assert.equal(tileAt(x).fg, 0);
  }
  // A full backpack cannot reset or add damage to another player's auto-pickup prop.
  await punch(a, b, 19);
  mark = b.received.length; b.tile(18, 19, 2); await b.waitTile(mark, 19, 2); await fence(b);
  for (let hit = 2; hit <= 8; hit++) await punch(a, b, 19, { final: hit === 8 });
  assert.equal(tileAt(19).fg, 0);
  assert.equal(fresh(1).loadPlayerState().inventory.get(1008), 2);
  assert.equal(fresh(2).loadPlayerState().inventory.get(1008), 200);
  // Concurrent finishing requests cannot duplicate the same removed block.
  await punch(a, b, 15); await punch(b, a, 15);
  const beforeLoot = fresh(1).loadWorld("HEADLESS").droppedObjects
    .filter(o => [2, 3].includes(o.itemID)).reduce((sum, o) => sum + o.count, 0);
  mark = a.received.length; a.tile(18, 15, 2); b.tile(18, 15, 2);
  await a.waitTile(mark, 15, 2); await fence(a); await fence(b);
  assert.equal(tileAt(15).fg, 0);
  const objects = fresh(1).loadWorld("HEADLESS").droppedObjects;
  assert.equal(new Set(objects.map(o => o.uid)).size, objects.length);
  const afterLoot = objects.filter(o => [2, 3].includes(o.itemID)).reduce((sum, o) => sum + o.count, 0);
  assert.ok(afterLoot - beforeLoot <= 1, "one final tile can yield at most one ordinary item reward");
  await punch(b, a, 18); await punch(a, b, 18);
  mark = a.received.length; b.disconnect(); await a.waitVariant("OnRemove", mark, v => v[1].includes("netID|2")); b.close();
  await punch(a, visitor, 18, { final: true }); assert.equal(tileAt(18).fg, 0);
  b = await connect({ serverPorts: a.ports, localName: "BuilderTwo" }); await b.waitInventory(0);
  await punch(a, b, 20); await punch(b, a, 20);
  mark = b.received.length; b.chat("/respawn"); await b.waitVariant("OnSetPos", mark); await fence(b);
  await punch(a, b, 20, { final: true }); assert.equal(tileAt(20).fg, 0);
  // Restoration follows elapsed time even when another player supplies the next hit.
  await punch(a, b, 16); await punch(b, a, 16);
  await delay(8_100);
  await punch(b, a, 16); assert.equal(tileAt(16).fg, 2);
  await punch(a, b, 16); await punch(b, a, 16, { final: true });
  await punch(a, b, 17); await punch(b, a, 17);
  await stopServer(); a = await connect(); b = await connect({ serverPorts: a.ports, localName: "BuilderTwo" });
  await a.waitInventory(0); await b.waitInventory(0);
  await punch(a, b, 17); await punch(b, a, 17); assert.equal(tileAt(17).fg, 2);
  await punch(a, b, 17, { final: true });
  assert.deepEqual(fresh(visitorID).loadPlayerState(), beforePlayers[2]);
  for (const id of [1, 2]) assert.equal(fresh(id).loadPlayerState().gems, beforePlayers[id - 1].gems);
  await stopServer();
  checks.push("shared damage combines alternating players and tool strengths for foreground/background, chest, provider, Guardian, Dice and Cannon; denial, public use, Fire Hose, unrelated edits and travel preserve progress; replacement, timed healing and restart reset it; native observer packets carry the acting avatar and concurrent finishing removes one tile");
}

async function runGrowIDLoginChecks() {
  const c = await connect({ autoLogin: false });
  const { ports } = c;
  const page = await (await fetch(`http://127.0.0.1:${ports.login}/player/login/dashboard?valKey=40db4045f2d8c572efe8c4a060605726`, {
    method: "POST", body: encodeURIComponent("tankIDName|PageName\ntankIDPass|\nprotocol|228\n"), signal: AbortSignal.timeout(3000),
  })).text();
  assert.match(page, /<form id="form"/); assert.match(page, /value="PageName"/);
  for (const [growId, password, field] of [["ab", "long-enough-1", "growId"], ["bad name", "long-enough-1", "growId"],
    ["GoodName", "short", "password"], ["GoodName", "goodname", "password"]]) {
    const result = await growIDAccountRequest(ports, "register", growId, password);
    assert.equal(result.ok, false); assert.equal(result.field, field);
  }
  const created = await growIDAccountRequest(ports, "register", "GrowFan", "plant-seeds-42");
  assert.equal(created.ok, true);
  assert.equal((await growIDAccountRequest(ports, "register", "growfan", "plant-seeds-43")).ok, false, "names are case-insensitive");
  assert.equal((await growIDAccountRequest(ports, "login", "GrowFan", "wrong-password")).ok, false);
  assert.equal((await growIDAccountRequest(ports, "login", "NobodyHere", "plant-seeds-42")).ok, false);
  const reply = await growIDValidate(ports, created.ticket);
  assert.deepEqual(Object.keys(reply).sort(), ["accountAge", "accountType", "message", "status", "token", "url"]);
  assert.equal(reply.accountType, "growtopia");
  assert.equal((await growIDValidate(ports, created.ticket)).status, "failed", "tickets are single use");
  const stored = readFileSync(join(dataDirectory, "growid-accounts.json"), "utf8");
  assert.equal(stored.includes("plant-seeds-42"), false); assert.equal(stored.includes(reply.token), false);
  // Saved-token login on a later launch (the client follows the 307 with its POST body).
  const resume = await fetch(`http://127.0.0.1:${ports.login}/player/growid/checktoken?valKey=x`, {
    method: "POST", body: `refreshToken=${encodeURIComponent(reply.token)}&clientData=x`, signal: AbortSignal.timeout(3000) });
  assert.match(resume.url, /\/player\/growid\/validate\/checktoken/);
  const resumed = JSON.parse(await resume.text()); assert.equal(resumed.status, "success"); assert.equal(resumed.token, reply.token);
  const stale = await fetch(`http://127.0.0.1:${ports.login}/player/growid/checktoken`, {
    method: "POST", body: "refreshToken=not-a-real-token&clientData=x", signal: AbortSignal.timeout(3000) });
  assert.match(await stale.text(), /saved login has expired/, "a stale saved login falls back to the login form");
  // ENet: the token login is handed off like a sub-server redirect, which is
  // what makes the real client save its token.
  let mark = c.received.length;
  c.send(TextPacket.from(2, `protocol|228\nltoken|${reply.token}\nplatformID|2\nadc|1`));
  const handoff = variantValues(await c.waitVariant("OnSendToServer", mark));
  const [address, doorID, uuid] = handoff[4].split("|");
  assert.equal(address, "127.0.0.1"); assert.equal(doorID, "0"); assert.match(uuid, /^[0-9A-F]{32}$/);
  assert.equal(handoff[6], "GrowFan");
  c.disconnect(); c.close();
  const joined = await connect({ serverPorts: ports, autoLogin: false });
  mark = joined.received.length;
  joined.send(TextPacket.from(2, `tankIDName|offline-player\nprotocol|228\ngame_version|5.62\nlmode|1\nuser|${handoff[3]}\ntoken|${handoff[2]}\nUUIDToken|${uuid}\ndoorID|0\naat|2`));
  await joined.waitVariant("OnSuperMainStartAcceptLogonHrdxs47254722215a", mark);
  await joined.waitVariant("SetHasGrowID", mark, v => v[1] === 1 && v[2] === "GrowFan");
  joined.send(TextPacket.from(2, "action|enter_game"));
  await joined.waitVariant("OnRequestWorldSelectMenu", mark);
  joined.disconnect(); joined.close();
  const replay = await connect({ serverPorts: ports, autoLogin: false });
  replay.send(TextPacket.from(2, `protocol|228\nUUIDToken|${uuid}\ndoorID|0`));
  await replay.waitVariant("OnConsoleMessage", 0, v => v[1].includes("took too long"));
  replay.close();
  const forged = await connect({ serverPorts: ports, autoLogin: false });
  forged.send(TextPacket.from(2, `protocol|228\nltoken|${"A".repeat(43)}\nplatformID|2`));
  await forged.waitVariant("OnConsoleMessage", 0, v => v[1].includes("login has expired"));
  assert.equal(forged.received.some(p => variantValues(p)[0] === "OnSuperMainStartAcceptLogonHrdxs47254722215a"), false);
  forged.close();
  await stopServer();
  checks.push("GrowID login page, inline registration/login validation, scrypt-hashed accounts, single-use validate tickets, checktoken resume, OnSendToServer handoff with single-use UUIDToken, and forged token rejection");
}

async function runLaunchProfileChecks() {
  const registry = new LocalIdentityRegistry(dataDirectory);
  assert.equal(registry.resolve("offline-headless").identity.userID, 1);
  assert.equal(registry.resolve("BuilderTwo").identity.userID, 2);
  const fresh = id => new LocalSandboxStore(dataDirectory, { itemLookup, playerUserID: id });
  for (const id of [1, 2]) fresh(id).savePlayerState(new Map([[18, 1], [32, 1], [2, id * 10]]), {},
    { feedbackSounds: false }, null, { displayName: id === 1 ? "First Player" : "Second Player" }, id * 111, undefined, null);
  fresh(1).saveWorld(LocalWorld.create("HEADLESS", 40, 24, { itemLookup }));
  const beforeRegistry = registry.load(), beforeOne = fresh(1).loadPlayerState();
  let selected = await connect({ localName: "OfflineScientist", launchProfile: "buildertwo", tokenLogin: true });
  const selectedInventory = await selected.waitInventory(0);
  assert.equal(inventoryEntries(selectedInventory).get(2), 20);
  const getID = async c => variantValues(await c.waitVariant("OnSpawn", 0, v => v[1].includes("type|local")))[1];
  assert.match(await getID(selected), /userID\|2\n/);
  await selected.waitVariant("SetHasGrowID", 0, v => v[2] === "BuilderTwo");
  assert.deepEqual(registry.load(), beforeRegistry, "stale client name is not allocated as another local user");
  // An invalid profile header cannot spend the next launch proof.
  const proof = readFileSync(join(root, "offline-patch-token"), "utf8").trim();
  const response = await fetch(`http://127.0.0.1:${selected.ports.login}/offline/patch-ready`, {
    method: "POST", headers: { "x-growtopia-patch-token": proof, "x-growtopia-local-profile": "bad|name" },
    signal: AbortSignal.timeout(3000),
  });
  assert.equal(response.status, 403);
  const first = await connect({ serverPorts: selected.ports, localName: "BuilderTwo", launchProfile: "offline-headless" });
  assert.equal(inventoryEntries(await first.waitInventory(0)).get(2), 10);
  assert.match(await getID(first), /userID\|1\n/);
  let mark = selected.received.length; selected.chat("/item 2 19"); await selected.waitInventory(mark);
  assert.equal(fresh(2).loadPlayerState().inventory.get(2), 19);
  assert.deepEqual(fresh(1).loadPlayerState(), beforeOne);
  const duplicate = await connect({ serverPorts: selected.ports, launchProfile: "BuilderTwo", autoLogin: false });
  duplicate.send(TextPacket.from(2, `protocol|225\nltoken|${"x".repeat(43)}\nplatformID|2\nadc|1`));
  await duplicate.waitVariant("OnConsoleMessage", 0, v => v[1].includes("Already playing"));
  assert.equal(registry.load().identities.some(i => i.key === "someothername"), false);
  assert.equal(duplicate.received.some(p => p.readUInt32LE(0) === 4 && p[4] === 9), false);
  duplicate.disconnect(); duplicate.close();
  const newcomer = await connect({ serverPorts: selected.ports, localName: "OfflineScientist", launchProfile: "LaunchNew", tokenLogin: true });
  await newcomer.waitInventory(0);
  const newIdentity = registry.load().identities.find(i => i.key === "launchnew");
  assert.ok(newIdentity); assert.equal(fresh(newIdentity.userID).loadPlayerState().profile.displayName, "LaunchNew");
  assert.equal(fresh(newIdentity.userID).loadPlayerState().gems, 0);
  assert.equal(registry.load().identities.some(i => i.key === "offlinescientist"), false);
  const saved = fresh(2).loadPlayerState();
  await stopServer();
  selected = await connect({ localName: "offline-headless", launchProfile: "BuilderTwo", tokenLogin: true });
  await selected.waitInventory(0); assert.match(await getID(selected), /userID\|2\n/);
  assert.deepEqual(fresh(2).loadPlayerState(), saved);
  await stopServer();
  checks.push("modern token-only HTTP/ENet login completes item-data download, world selection and entry for existing/new/restarted profiles; profile-bound proofs preserve canonical handles and isolated saves, reject duplicate token logins and malformed headers, and override stale legacy client names");
}

async function runRecyclingChecks() {
  const store = new LocalSandboxStore(dataDirectory, { itemLookup });
  const original = store.loadPlayerState();
  const block = items.find(item => item.type === 17 && item.rarity >= 20 && item.rarity < 100 &&
    !(item.flags & 0x8000) && item.maxAmount === 200 && itemLookup.byID.get(item.id + 1)?.type === 19);
  assert.ok(block);
  const unit = (block.rarity < 31 ? Math.floor(Math.floor(block.rarity / 4) * 0.75) : Math.floor(block.rarity / 4)) + 1;
  const highEntropy = join(root,"recycle-high.mjs"), zeroEntropy = join(root,"recycle-zero.mjs");
  writeFileSync(highEntropy,"Math.random = () => 0.999999;\n");
  writeFileSync(zeroEntropy,"Math.random = () => 0;\n");
  store.savePlayerState(new Map([[18,1],[32,1],[block.id,20],[block.id+1,10],[242,2]]), {}, {accountTier:0,feedbackSounds:true}, null, {}, 100, undefined, null);
  store.saveWorld(LocalWorld.create("HEADLESS",40,24,{itemLookup}));
  let c = await connect({randomModule:highEntropy}); await c.waitInventory(0);
  const state = () => new LocalSandboxStore(dataDirectory,{itemLookup}).loadPlayerState();
  const submit = (count, button="inventory_trash_confirm") => c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|local_inventory_trash\nbuttonClicked|${button}\ncount|${count}`));
  const dialog = async id => {
    const mark=c.received.length; c.send(TextPacket.from(2,`action|trash\nitemID|${id}`));
    return variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|local_inventory_trash|")))[1];
  };
  const account = async tier => {
    const mark=c.received.length; c.chat(`/account ${tier}`);
    await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Account saved:"));
    const bux=variantValues(await c.waitVariant("OnSetBux",mark));
    assert.equal(bux[3],tier==="regular"?0:1);
  };
  assert.equal(variantValues(await c.waitVariant("OnSetBux"))[3],0);
  assert.match(await dialog(block.id),/Trash items/);
  let mark=c.received.length; submit(2); await c.waitInventory(mark);
  assert.equal(state().gems,100); assert.equal(state().inventory.get(block.id),18);
  await account("supporter"); assert.equal(state().controls.accountTier,1);
  assert.match(await dialog(block.id),new RegExp(`0-${unit} gems per item`));
  const beforeCancel=state(); mark=c.received.length; submit(3,"Cancel"); c.chat("/account");
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Account:")); assert.deepEqual(state(),beforeCancel);
  await dialog(block.id); mark=c.received.length; submit(3); await c.waitInventory(mark);
  assert.equal(state().gems,100+unit*3); assert.equal(state().inventory.get(block.id),15);
  const afterRecycle=state(); mark=c.received.length; submit(3);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("expired")); assert.deepEqual(state(),afterRecycle);
  assert.match(await dialog(242),/refund: 0 gems per item/); mark=c.received.length; submit(1); await c.waitInventory(mark);
  assert.equal(state().gems,afterRecycle.gems);
  await dialog(block.id); await account("regular"); mark=c.received.length; submit(2);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("expired")); assert.equal(state().inventory.get(block.id),15);
  // Account setting is also editable in the existing controls dialog.
  mark=c.received.length; c.chat("/controls");
  const controlsDialog=variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("sandbox_controls")))[1];
  const controlFields={action:"dialog_return",dialog_name:"sandbox_controls",buttonClicked:"Apply"};
  for (const line of controlsDialog.split("\n")) {
    const parts=line.split("|");
    if(parts[0]==="add_text_input")controlFields[parts[1]]=parts[3];
    if(parts[0]==="add_checkbox")controlFields[parts[1]]=parts[3];
  }
  controlFields.control_account_tier="2"; mark=c.received.length;
  c.send(TextPacket.from(2,Object.entries(controlFields).map(([k,v])=>`${k}|${v}`).join("\n")));
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Sandbox controls saved"));
  assert.equal(state().controls.accountTier,2); assert.equal(variantValues(await c.waitVariant("OnSetBux",mark))[3],1);
  await dialog(block.id+1); mark=c.received.length; submit(2); await c.waitInventory(mark);
  assert.equal(state().gems,100+unit*5);
  // A real atomic-save failure must publish neither debit nor payout.
  const beforeFailure=state(); const blocked=store.playerPath("player.json")+".tmp";
  mkdirSync(blocked); await dialog(block.id); mark=c.received.length; submit(1);
  c.chat("/account"); await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Account:"));
  assert.deepEqual(state(),beforeFailure);
  assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==="OnSetBux"),false);
  rmSync(blocked,{recursive:true});
  await dialog(block.id); mark=c.received.length; submit(1); await c.waitInventory(mark);
  const saved=state(); await stopServer(); c=await connect({randomModule:highEntropy}); await c.waitInventory(0);
  assert.deepEqual(state(),saved); assert.equal(variantValues(await c.waitVariant("OnSetBux"))[3],1);
  // A legitimate zero roll still consumes the chosen items, survives restart,
  // and cannot be rerolled by replaying its confirmation.
  await stopServer(); c=await connect({randomModule:zeroEntropy}); await c.waitInventory(0);
  await dialog(block.id); mark=c.received.length; submit(2); await c.waitInventory(mark);
  await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/trash.wav");
  c.chat("/account");await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Account:"));
  assert.equal(c.received.slice(mark).some(p=>variantValues(p)[1]==="audio/gem_pickup.wav"),false);
  const zero=state(); assert.equal(zero.gems,saved.gems);
  assert.equal(zero.inventory.get(block.id),saved.inventory.get(block.id)-2);
  mark=c.received.length;submit(2);await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("expired"));
  assert.deepEqual(state(),zero);
  await stopServer(); c=await connect({randomModule:highEntropy});await c.waitInventory(0);assert.deepEqual(state(),zero);
  await stopServer(); store.savePlayerState(zero.inventory,zero.clothing,zero.controls,zero.respawn,zero.profile,0x7fffffff);
  c=await connect({randomModule:highEntropy}); await c.waitInventory(0); const full=state(); await dialog(block.id); mark=c.received.length; submit(1);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("gem balance is full")); assert.deepEqual(state(),full);
  // Special refunds use policy data, independent of rarity and RNG. Exercise
  // both direct values and the shared old-store 10% rule over real ENet packets.
  await stopServer();
  store.savePlayerState(new Map([[18,1],[32,1],[592,3],[2978,2],[1904,2],[830,2],[874,2],[8534,2],[228,5],[229,1]]),{},
    {accountTier:1,feedbackSounds:true},null,{},0,undefined,null);
  c=await connect({randomModule:zeroEntropy}); await c.waitInventory(0);
  let expectedGems=0;
  for (const [id,quantity,perItem] of [[592,2,2500],[2978,1,800],[830,2,50],[874,2,1],[8534,1,0]]) {
    assert.match(await dialog(id),new RegExp(`refund: ${perItem} gems per item`));
    mark=c.received.length;submit(quantity);await c.waitInventory(mark);
    const message=variantValues(await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Recycled for")))[1];
    assert.doesNotMatch(message,/offline estimate/);
    expectedGems+=quantity*perItem;assert.equal(state().gems,expectedGems);
    assert.equal(state().inventory.get(id)??0,id===592?1:id===2978||id===8534?1:0);
    const sounds=c.received.slice(mark).filter(p=>variantValues(p)[1]==="audio/gem_pickup.wav");
    assert.equal(sounds.length,perItem>0?1:0);
  }
  // Same-item multi-packs use per-copy cost, not the whole purchase price.
  assert.match(await dialog(228),/Offline store estimate: 4 gems per item; 20 for this full stack/);
  mark=c.received.length;submit(4);await c.waitInventory(mark);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Recycled for 16 gems (offline estimate)"));
  expectedGems+=16;assert.equal(state().gems,expectedGems);assert.equal(state().inventory.get(228),1);
  assert.match(await dialog(229),/not yet verified/);
  mark=c.received.length;submit(1);await c.waitInventory(mark);
  assert.equal(state().gems,expectedGems);assert.equal(state().inventory.has(229),false);
  const specialBefore=state();
  await dialog(1904);mark=c.received.length;submit(1);
  await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|local_inventory_trash_confirm"));
  assert.deepEqual(state(),specialBefore);
  c.send(TextPacket.from(2,"action|dialog_return\ndialog_name|local_inventory_trash_confirm\nbuttonClicked|Cancel"));
  c.chat("/account");await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Account:"));
  assert.deepEqual(state(),specialBefore);
  await dialog(1904);mark=c.received.length;submit(1);
  await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("end_dialog|local_inventory_trash_confirm"));
  const finalRefund=()=>c.send(TextPacket.from(2,"action|dialog_return\ndialog_name|local_inventory_trash_confirm\nbuttonClicked|inventory_trash_final_confirm"));
  mark=c.received.length;finalRefund();await c.waitInventory(mark);
  expectedGems+=2000;assert.equal(state().gems,expectedGems);assert.equal(state().inventory.get(1904),1);
  mark=c.received.length;finalRefund();await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("expired"));
  assert.equal(state().gems,expectedGems);
  // Fixed rewards share the same durable transaction and overflow protections.
  const beforeFixedFailure=state();mkdirSync(blocked);await dialog(228);mark=c.received.length;submit(1);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Could not save"));
  assert.deepEqual(state(),beforeFixedFailure);rmSync(blocked,{recursive:true});
  await stopServer();c=await connect({randomModule:zeroEntropy});await c.waitInventory(0);
  assert.deepEqual(state(),beforeFixedFailure);
  await account("regular");await dialog(2978);mark=c.received.length;submit(1);await c.waitInventory(mark);
  assert.equal(state().gems,expectedGems);assert.equal(state().inventory.has(2978),false);
  const fixedFull=state();await stopServer();
  store.savePlayerState(fixedFull.inventory,fixedFull.clothing,{...fixedFull.controls,accountTier:1},fixedFull.respawn,fixedFull.profile,0x7fffffff);
  c=await connect({randomModule:zeroEntropy});await c.waitInventory(0);
  const beforeFixedOverflow=state();await dialog(228);mark=c.received.length;submit(1);
  await c.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("gem balance is full"));
  assert.deepEqual(state(),beforeFixedOverflow);
  await stopServer(); store.savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push("regular Trash and supporter/super-supporter Recycle: random rarity rewards, fixed special and old-store refunds, quantity-normalized store estimates, current zero-value exceptions, seeds, untradeable confirmation/cancel/replay, atomic failure, gem overflow and restart preserve inventory and account state");
}

async function runGemFeedbackChecks() {
  const store = new LocalSandboxStore(dataDirectory, {itemLookup});
  const original = store.loadPlayerState();
  store.savePlayerState(new Map([[18,1],[32,1]]),{}, {accountTier:1,feedbackSounds:true},null,{},10,undefined,null);
  const world = LocalWorld.create("HEADLESS",40,24,{itemLookup});
  world.droppedObjects = [1,5,10,50,100,5,10].map((count,index)=>({uid:index+1,itemID:112,count,x:72,y:72,flags:0}));
  world.droppedObjects.push({uid:8,itemID:2,count:1,x:72,y:72,flags:0});
  world.droppedObjects.push(...[1,5,10].map((count,index)=>({uid:9+index,itemID:112,count,x:72,y:72,flags:0})));
  world.lastDroppedObjectUID=11;store.saveWorld(world);
  let c=await connect();await c.waitInventory(0);
  let observer=await connect({serverPorts:c.ports,localName:"GemObserver"});await observer.waitInventory(0);
  const state=()=>new LocalSandboxStore(dataDirectory,{itemLookup}).loadPlayerState();
  const loadWorld=()=>new LocalSandboxStore(dataDirectory,{itemLookup}).loadWorld("HEADLESS");
  const sounds=(client,mark)=>client.received.slice(mark).filter(p=>{
    const values=variantValues(p);return values[0]==="OnPlayPositioned"&&values[1]==="audio/gem_pickup.wav";
  });
  const fence=async(client=c)=>{const mark=client.received.length;client.chat("/account");await client.waitVariant("OnConsoleMessage",mark,v=>v[1].includes("Account:"));};
  const pickup=id=>c.send(TankPacket.from({type:11,state:0,info:id,xPos:72,yPos:72,xPunch:droppedObjectPickupToken(72,72)}));
  c.send(TankPacket.from({type:0,xPos:64,yPos:64}));await fence();
  assert.equal(sounds(c,0).length,0,"login does not play an earning sound");
  // Failed journal creation cannot publish pickup, balance or audio feedback.
  const blocked=store.transactionJournalPath()+".tmp";mkdirSync(blocked);
  let mark=c.received.length;pickup(1);
  // The journaled pickup path intentionally stops on a disk-write exception;
  // restart checks its recovery contract without claiming that it stays live.
  await until(()=>child?.exitCode!==null,"failed pickup stops server");
  assert.equal(state().gems,10);assert.equal(loadWorld().droppedObjects.length,11);
  assert.equal(sounds(c,mark).length,0);
  assert.equal(c.received.slice(mark).some(p=>variantValues(p)[0]==="OnSetBux"),false);
  rmSync(blocked,{recursive:true});await stopServer();
  c=await connect();await c.waitInventory(0);
  observer=await connect({serverPorts:c.ports,localName:"GemObserver"});await observer.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:64,yPos:64}));await fence();
  let expected=10;
  for (const [index,amount] of [1,5,10,50,100].entries()) {
    mark=c.received.length;const otherMark=observer.received.length;
    pickup(index+1);
    const balance=await c.waitVariant("OnSetBux",mark);
    await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/gem_pickup.wav");await fence();await fence(observer);
    expected+=amount;assert.equal(state().gems,expected);
    assert.equal(variantValues(balance)[1],expected);assert.equal(variantValues(balance)[3],1);
    const collection=c.received.slice(mark).find(p=>p.readUInt32LE(0)===4&&p[4]===14&&p.readInt32LE(24)===index+1);
    assert.ok(collection);assert.ok(c.received.indexOf(collection)<c.received.indexOf(balance));
    assert.equal(sounds(c,mark).length,1);assert.equal(sounds(observer,otherMark).length,0);
    mark=c.received.length;pickup(index+1);await fence();
    assert.equal(sounds(c,mark).length,0);assert.equal(state().gems,expected);
  }
  mark=c.received.length;
  for(const id of [9,10,11])pickup(id);
  await fence();assert.equal(sounds(c,mark).length,3,"rapid collections each retain their cue");
  expected+=16;assert.equal(state().gems,expected);
  mark=c.received.length;pickup(8);await c.waitInventory(mark);await fence();
  assert.equal(sounds(c,mark).length,0,"ordinary items are not gems");
  const saved=state();await stopServer();
  store.savePlayerState(saved.inventory,saved.clothing,{...saved.controls,feedbackSounds:false},saved.respawn,saved.profile,saved.gems);
  c=await connect();await c.waitInventory(0);assert.equal(state().gems,expected);
  c.send(TankPacket.from({type:0,xPos:64,yPos:64}));await fence();
  mark=c.received.length;pickup(6);await c.waitVariant("OnSetBux",mark);await fence();
  assert.equal(state().gems,expected+5);assert.equal(sounds(c,mark).length,0);
  const muted=state();await stopServer();
  store.savePlayerState(muted.inventory,muted.clothing,{...muted.controls,feedbackSounds:true},muted.respawn,muted.profile,0x7fffffff);
  c=await connect();await c.waitInventory(0);c.send(TankPacket.from({type:0,xPos:64,yPos:64}));await fence();
  mark=c.received.length;pickup(7);await fence();
  assert.equal(state().gems,0x7fffffff);assert.equal(sounds(c,mark).length,0);
  assert.ok(loadWorld().droppedObjects.some(o=>o.uid===7));
  await stopServer();
  store.savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push("gem pickup denomination credits precede one collector-only chime; failed saves, replay, ordinary items, overflow and mute produce no gem cue; exact balance survives restart");
}

async function runBuildRangeEquipmentChecks() {
  const store=new LocalSandboxStore(dataDirectory,{itemLookup}),original=store.loadPlayerState();
  store.savePlayerState(new Map([[18,1],[32,1],[2,100],[2072,1],...[6830,10594,12296,12834,11826].map(id=>[id,1])]),{},
    {instantBreak:true,feedbackSounds:false},null,{},0,undefined,null);
  const world=LocalWorld.create("HEADLESS",40,24,{itemLookup});world.tileAt(7,1).fg=10;store.saveWorld(world);
  let c=await connect();await c.waitInventory(0);
  const fresh=()=>new LocalSandboxStore(dataDirectory,{itemLookup});
  const fence=async()=>{const m=c.received.length;c.chat("/account");await c.waitVariant("OnConsoleMessage",m,v=>v[1].includes("Account:"));};
  const move=async x=>{c.send(TankPacket.from({type:0,xPos:x,yPos:64}));await fence();};
  await move(128);
  const latest=()=>c.received.findLast(p=>p.readUInt32LE(0)===4&&p[4]===20);
  const equip=async(id,build,punch)=>{const m=c.received.length;c.send(TankPacket.from({type:10,info:id}));await c.waitVariant("OnSetClothing",m);await fence();assert.equal(latest()[6],128+build);assert.equal(latest()[7],128+punch);};
  const deny=async(x,id=2,y=2)=>{const before=fresh().loadPlayerState(),tile=JSON.stringify(fresh().loadWorld("HEADLESS").tileAt(x,y));const m=c.received.length;
    c.send(TankPacket.from({type:3,info:id,xPunch:x,yPunch:y,xPos:x*32,yPos:y*32}));
    await c.waitVariant("OnConsoleMessage",m,v=>v[1].includes("out of reach"));await fence();
    assert.deepEqual(fresh().loadPlayerState(),before);assert.equal(JSON.stringify(fresh().loadWorld("HEADLESS").tileAt(x,y)),tile);
  };
  const build=async x=>{let m=c.received.length;c.tile(2,x,2);await c.waitInventory(m);await c.waitTile(m,x,2);assert.equal(fresh().loadWorld("HEADLESS").tileAt(x,2).fg,2);
    // Move closer for cleanup: build-only reach must not silently extend Fist.
    await move((x-1)*32);m=c.received.length;c.tile(18,x,2);await c.waitTile(m,x,2);await move(128);
  };
  await deny(8); // inventory possession is insufficient
  for(const [id,punch] of [[6830,0],[10594,0],[11826,0],[12296,1],[12834,1]]) {
    await equip(id,1,punch);await build(8);await deny(9);
    if(punch===0)await deny(7,18,1);
    await equip(id,0,0);await deny(8);
  }
  await equip(6830,1,0);await equip(12296,2,1);await build(9);await deny(10);
  await equip(6830,1,1);await deny(9);
  let m=c.received.length;c.tile(2072,4,3);await c.waitInventory(m);await fence();
  const xeno=async(fields,buildRange,punchRange)=>{let m=c.received.length;c.tile(32,4,3);await c.waitVariant("OnDialogRequest",m,v=>v[1].includes("xenonite_edit"));
    m=c.received.length;c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|xenonite_edit\ntilex|4\ntiley|3\nbuttonClicked|Update\n${fields}`));
    await c.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===20,"build range override",m);await fence();assert.equal(latest()[6],128+buildRange);assert.equal(latest()[7],128+punchRange);};
  await xeno("checkbox_block_lngb|1",0,1);await deny(8);
  await xeno("checkbox_block_lng|1",1,0);await build(8);await deny(7,18,1);
  await xeno("",1,1);
  await stopServer();c=await connect();await c.waitInventory(0);await move(128);assert.equal(latest()[6],129);assert.equal(latest()[7],129);await build(8);await deny(9);
  // Dropping the last equipped source must remove both modifiers immediately.
  m=c.received.length;c.send(TextPacket.from(2,"action|drop\nitemID|12296"));await c.waitVariant("OnDialogRequest",m,v=>v[1].includes("local_inventory_drop"));
  m=c.received.length;c.send(TextPacket.from(2,"action|dialog_return\ndialog_name|local_inventory_drop\nbuttonClicked|inventory_drop_confirm\ninventory_amount|1"));await c.waitInventory(m);await fence();assert.equal(latest()[6],128);assert.equal(latest()[7],128);await deny(8);
  await stopServer();store.savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push("Build Range equipment: trowel, pendant, crown, hair and shirt; placement/packet agreement, carrying/unequip/last-copy drop, dual-mod independence, existing additive stacking, live Xenonite, forged rejection without inventory debit, restart");
}

async function runPunchRangeEquipmentChecks() {
  const store=new LocalSandboxStore(dataDirectory,{itemLookup}),original=store.loadPlayerState();
  store.savePlayerState(new Map([[18,1],[32,1],[2,20],[242,1],[2072,1],...[1782,4464,138,10330,12576,11094].map(id=>[id,1])]),{},
    {instantBreak:false,feedbackSounds:false},null,{},0,undefined,null);
  const world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
  for(const x of [7,8,9,10])world.tileAt(x,2).fg=10;
  world.tileAt(4,9).fg=2;
  store.saveWorld(world);
  let c=await connect();await c.waitInventory(0);
  const fence=async()=>{const m=c.received.length;c.chat("/account");await c.waitVariant("OnConsoleMessage",m,v=>v[1].includes("Account:"));};
  c.send(TankPacket.from({type:0,xPos:128,yPos:64}));await fence();
  const latestRange=()=>c.received.findLast(p=>p.readUInt32LE(0)===4&&p[4]===20).readUInt8(7);
  const equip=async(id,range)=>{const m=c.received.length;c.send(TankPacket.from({type:10,info:id}));await c.waitVariant("OnSetClothing",m);await fence();assert.equal(latestRange(),128+range);};
  const deny=async(x,id=18)=>{const m=c.received.length;
    c.send(TankPacket.from({type:3,info:id,xPunch:x,yPunch:2,xPos:x*32,yPos:64}));
    await c.waitVariant("OnConsoleMessage",m,v=>v[1].includes("out of reach"));await fence();
    assert.equal(c.received.slice(m).some(p=>p.readUInt32LE(0)===4&&[3,8].includes(p[4])),false);
  };
  const hit=async x=>{const m=c.received.length;c.tile(18,x,2);await waitPunchDamage(c,m,x,2);};
  // Reproduce the reported Dragon of Legend position and finish the break,
  // rather than accepting only a client-visible hit effect as success.
  await equip(1782,1);
  c.send(TankPacket.from({type:0,xPos:47,yPos:354}));await fence();
  for(let n=0;n<6;n++) {
    if(new LocalSandboxStore(dataDirectory,{itemLookup}).loadWorld("HEADLESS").tileAt(4,9).fg===0)break;
    const m=c.received.length;c.tile(18,4,9);
    await c.waitPacket(p=>p.readUInt32LE(0)===4&&[3,8].includes(p[4])&&p.readInt32LE(48)===4&&p.readInt32LE(52)===9,"extended-reach break",m);
    await fence();
  }
  assert.equal(new LocalSandboxStore(dataDirectory,{itemLookup}).loadWorld("HEADLESS").tileAt(4,9).fg,0);
  await equip(1782,0);c.send(TankPacket.from({type:0,xPos:128,yPos:64}));await fence();
  await deny(7); // carrying range gear does not activate it
  for(const id of [4464,10330,12576]) {await equip(id,1);await hit(7);await deny(8);await deny(8,2);await equip(id,0);}
  await equip(4464,1);await equip(138,2);await equip(10330,2);await equip(12576,2);
  await hit(8);await deny(9);await deny(8,2);
  await equip(138,2);await equip(10330,2);await equip(12576,1);await deny(8);
  // Ring contributes one ordinary increment outside owned worlds, capped at two.
  await equip(11094,1);await equip(10330,2);await equip(12576,2);await hit(8);await deny(9);
  let m=c.received.length;c.tile(242,6,3);await c.waitInventory(m);await fence();assert.equal(latestRange(),131);
  await hit(9);await deny(10);
  m=c.received.length;c.tile(2072,4,3);await c.waitInventory(m);await fence();
  const xeno=async(fields,range)=>{let m=c.received.length;c.tile(32,4,3);await c.waitVariant("OnDialogRequest",m,v=>v[1].includes("xenonite_edit"));
    m=c.received.length;c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|xenonite_edit\ntilex|4\ntiley|3\nbuttonClicked|Update\n${fields}`));
    await c.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===20,"Xenonite range",m);await fence();assert.equal(latestRange(),128+range);};
  await xeno("checkbox_block_lng|1",0);await deny(7);
  await xeno("checkbox_force_lng|1",3);await hit(9);await deny(10);
  await stopServer();c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:128,yPos:64}));await fence();assert.equal(latestRange(),131);await deny(10);
  await stopServer();store.savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push("Punch Range equipment: carried/equipped/removed gear, 1-4 sources capped at two extra tiles, packet and admission agreement, forged request rejection, independent build reach, owned/unowned ring limits, live Xenonite and restart");
}

async function runPunchDamageEquipmentChecks() {
  const store=new LocalSandboxStore(dataDirectory,{itemLookup});
  const original=store.loadPlayerState(), originalEffects=store.loadTemporaryEffects();
  const equipment=[98,1438,930,1782,6260,9376,3066];
  store.savePlayerState(new Map([[18,1],[32,1],[2,100],[10,100],...[3556,3564,9380,9382].map(id=>[id,10]),...equipment.map(id=>[id,1])]),{},
    {instantBreak:false,feedbackSounds:false},null,{},0,undefined,null);
  store.saveTemporaryEffects(new Map());
  store.saveWorld(LocalWorld.create("HEADLESS",40,24,{itemLookup}));
  let c=await connect();await c.waitInventory(0);
  const tile=()=>new LocalSandboxStore(dataDirectory,{itemLookup}).loadWorld("HEADLESS").tileAt(5,2);
  const fence=async()=>{const m=c.received.length;c.chat("/account");await c.waitVariant("OnConsoleMessage",m,v=>v[1].includes("Account:"));};
  c.send(TankPacket.from({type:0,xPos:128,yPos:64}));await fence();
  const equip=async id=>{const m=c.received.length;c.send(TankPacket.from({type:10,info:id}));await c.waitVariant("OnSetClothing",m);await fence();};
  const place=async id=>{const m=c.received.length;c.tile(id,5,2);await c.waitInventory(m);await c.waitTile(m,5,2);};
  const breakBlock=async(id,hits,damage)=>{
    await place(id);
    const layer=itemLookup.byID.get(id).type===18?'bg':'fg';
    for(let n=1;n<=hits;n++) {
      const m=c.received.length;c.tile(18,5,2);
      if(n===hits){await c.waitTile(m,5,2);assert.equal(tile()[layer],0);}
      else {const packet=await waitPunchDamage(c,m,5,2);assert.equal(packet.readInt32LE(24),damage);assert.equal(tile()[layer],id);}
    }
  };
  // Real equip handlers must activate the shared mod in multiple slots.
  for(const id of [1438,930,1782,6260]) {
    await equip(id);await breakBlock(2,3,8);await breakBlock(10,8,8);await equip(id);
  }
  await equip(98);await equip(6260);await breakBlock(2,3,8);await breakBlock(10,8,8);
  await equip(98);await breakBlock(10,8,8); // chest alone still grants the mod
  await equip(6260);await breakBlock(10,10,6);
  await equip(9376);
  for(const id of [3556,3564,9380,9382]) await breakBlock(id,1,0);
  await breakBlock(2,3,8);await breakBlock(10,8,8);
  await equip(3066);await place(3564);
  let m=c.received.length;c.tile(18,5,2);await c.waitTile(m,5,2);await fence();
  assert.equal(tile().fg,3564,"Fire Hose overrides Mining Mech");
  assert.equal(c.received.slice(m).some(p=>p.readUInt32LE(0)===4&&p[4]===8),false);
  await equip(3066);m=c.received.length;c.tile(18,5,2);await c.waitTile(m,5,2);assert.equal(tile().fg,0);
  await equip(9376);await equip(6260);
  await stopServer();c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:128,yPos:64}));await fence();
  await breakBlock(10,8,8); // equipped damage capability survives relaunch
  await stopServer();
  store.savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  store.saveTemporaryEffects(originalEffects);
  checks.push("wiki-backed Punch Damage equipment: Golden Pickaxe, Death Ray, Dragon and Amulet, non-stacking hand/chest equipment, unequip/restart, Mining Mech cave targets and Fire Hose precedence");
}

async function runGameplayFeedbackChecks() {
  const store=new LocalSandboxStore(dataDirectory,{itemLookup}); const original=store.loadPlayerState();
  store.savePlayerState(new Map([[18,1],[32,1],[2,50],[14,20],[2952,1],[3,200],[22,200],[98,1],[11094,1],[242,1],[2072,1],[138,1],[1542,1],[3066,1]]),{},
    {accountTier:2,feedbackSounds:true,developerState:true,instantBreak:false},null,{},0,undefined,null);
  const world=LocalWorld.create("HEADLESS",40,24,{itemLookup});
  world.tileAt(5,2).fg=2; world.tileAt(5,1).fg=10; world.tileAt(4,1).bg=14;
  world.tileAt(7,4).fg=10;world.tileAt(8,4).fg=10;
  store.saveWorld(world);
  const entropy=join(root,"feedback-recycle-entropy.mjs");
  writeFileSync(entropy,"let draw=0; Math.random = () => (++draw % 2 ? 0 : 0.99);\n");
  let c=await connect({randomModule:entropy}); await c.waitInventory(0);
  const observer=await connect({serverPorts:c.ports,localName:"FeedbackObserver"});await observer.waitInventory(0);
  const spawn=variantValues(await c.waitVariant("OnSpawn",0,v=>v[1].includes("type|local")))[1];
  assert.match(spawn,/mstate\|0\nsmstate\|0/);
  const state=()=>new LocalSandboxStore(dataDirectory,{itemLookup}).loadPlayerState();
  const tile=(x,y=2)=>new LocalSandboxStore(dataDirectory,{itemLookup}).loadWorld("HEADLESS").tileAt(x,y);
  const fence=async()=>{const m=c.received.length;c.chat("/account");await c.waitVariant("OnConsoleMessage",m,v=>v[1].includes("Account:"));};
  c.send(TankPacket.from({type:0,xPos:128,yPos:64})); await fence();
  const assertBreakEvent = (client, mark, x, y) => {
    const packets=client.received.slice(mark);
    const matching=(p,type)=>p.readUInt32LE(0)===4&&p[4]===type&&p.readInt32LE(48)===x&&p.readInt32LE(52)===y;
    const events=packets.filter(p=>matching(p,3));
    assert.equal(events.length,1,"exactly one native material break event");
    assert.equal(events[0].readInt32LE(24),18);
    assert.equal(events[0].readInt32LE(8),1);
    assert.ok(packets.findIndex(p=>matching(p,3))<packets.findIndex(p=>matching(p,5)),"break effects must inspect the old tile before replacement");
  };
  // Native damage deltas reach both actor and observer; hard blocks survive
  // several crack stages without full-tile resyncs erasing accumulated damage.
  for(const [x,y,hits] of [[5,2,3],[5,1,10],[4,1,3]]) {
    for(let hit=1;hit<=hits;hit++) {
      const marks=[c.received.length,observer.received.length];c.tile(18,x,y);
      if(hit===hits) {await c.waitTile(marks[0],x,y);await observer.waitTile(marks[1],x,y);for(const [i,client] of [c,observer].entries())assertBreakEvent(client,marks[i],x,y);}
      else for(const [index,client] of [c,observer].entries()) {
        const packet=await waitPunchDamage(client,marks[index],x,y);
        assert.equal(packet.readInt32LE(24),6);assert.equal(packet.readInt32LE(8),1);
        assert.equal(client.received.slice(marks[index]).some(p=>p.readUInt32LE(0)===4&&p[4]===5&&p.readInt32LE(48)===x&&p.readInt32LE(52)===y),false);
      }
    }
    assert.equal(tile(x,y).fg,0);assert.equal(tile(x,y).bg,0);
  }
  const equip=async(id,sound=true)=>{const m=c.received.length;c.send(TankPacket.from({type:10,info:id}));await c.waitVariant("OnSetClothing",m);await fence();
    if(sound)await c.waitVariant("OnPlayPositioned",m,v=>v[1]==="audio/change_clothes.wav");
    else assert.equal(c.received.slice(m).some(p=>variantValues(p)[0]==="OnPlayPositioned"),false);
  };
  for(const [tool,hits] of [[98,3],[2952,1]]) {
    await equip(tool);
    // Foreground and background at one coordinate: each layer needs its full
    // count and its own destruction event, even with the one-hit spade.
    for(const id of [14,2]) {const marks=[c.received.length,observer.received.length];c.tile(id,5,2);await c.waitInventory(marks[0]);await c.waitTile(marks[0],5,2);await observer.waitTile(marks[1],5,2);}
    for(const layer of ["fg","bg"]) {
      for(let n=1;n<=hits;n++) {
        const marks=[c.received.length,observer.received.length];c.tile(18,5,2);
        if(n<hits) {await waitPunchDamage(c,marks[0],5,2);assert.notEqual(tile(5,2)[layer],0);}
        else {
          await c.waitTile(marks[0],5,2);await observer.waitTile(marks[1],5,2);
          for(const [i,client] of [c,observer].entries())assertBreakEvent(client,marks[i],5,2);
          assert.equal(tile(5,2)[layer],0);
        }
      }
    }
    const mark=c.received.length;c.tile(18,5,2);await fence();
    assert.equal(c.received.slice(mark).some(p=>p.readUInt32LE(0)===4&&p[4]===3),false,"empty repeat cannot emit another break");
    await equip(tool);
  }
  const denied=async(id,x,y=2)=>{const before=state();const m=c.received.length;
    c.send(TankPacket.from({type:3,info:id,xPunch:x,yPunch:y,xPos:x*32,yPos:y*32}));
    await c.waitVariant("OnConsoleMessage",m,v=>v[1].includes("out of reach"));assert.deepEqual(state(),before);
  };
  const place=async(id,x,y=2)=>{const m=c.received.length;c.tile(id,x,y);await c.waitInventory(m);assert.equal(tile(x,y).fg,id);};
  await place(2,7);await denied(2,8);await denied(18,7);await denied(32,8);
  // Common punch-only modifiers add one each, stack, and leave build alone.
  const hit=async(x,y)=>{const m=c.received.length;c.tile(18,x,y);await waitPunchDamage(c,m,x,y);};
  await equip(138);await hit(7,4);await denied(18,8,4);await denied(2,8);
  await equip(1542);await hit(8,4);await denied(18,9,4);await denied(2,8);
  await equip(138);await denied(18,8,4);await equip(1542);await denied(18,7,4);
  // Fire Hose accepts its third tile but retains its separate non-damaging rule.
  await equip(3066);let hoseMark=c.received.length;c.tile(18,7,4);await fence();
  assert.equal(c.received.slice(hoseMark).some(p=>variantValues(p)[0]==="OnConsoleMessage"&&variantValues(p)[1].includes("out of reach")),false);
  await denied(18,8,4);await equip(3066);
  // Merely carrying the ring did not extend reach. Equipping does.
  await equip(11094);await place(2,8);await denied(2,9);
  await place(242,6,3);await place(2,10);await denied(2,11);
  await place(2072,4,3);
  const xenonite=async(fields)=>{let m=c.received.length;c.tile(32,4,3);await c.waitVariant("OnDialogRequest",m,v=>v[1].includes("xenonite_edit"));
    m=c.received.length;c.send(TextPacket.from(2,`action|dialog_return\ndialog_name|xenonite_edit\ntilex|4\ntiley|3\nbuttonClicked|Update\n${fields}`));
    await c.waitPacket(p=>p.readUInt32LE(0)===4&&p[4]===20,"updated world ranges",m);await fence();};
  await xenonite("checkbox_block_lng|1\ncheckbox_block_lngb|1");await denied(18,7);await denied(2,9);
  await equip(11094);await xenonite("checkbox_force_lng|1\ncheckbox_force_lngb|1");
  let mark=c.received.length;c.tile(18,7);await waitPunchDamage(c,mark,7,2);
  await place(2,8,1);await denied(2,9);await denied(18,9);
  // Last-copy Drop unequips and provides the same clothing sound.
  await equip(98);mark=c.received.length;c.send(TextPacket.from(2,"action|drop\nitemID|98"));
  await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("local_inventory_drop"));
  mark=c.received.length;c.send(TextPacket.from(2,"action|dialog_return\ndialog_name|local_inventory_drop\nbuttonClicked|inventory_drop_confirm\ninventory_amount|1"));
  await c.waitInventory(mark);await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/change_clothes.wav");assert.equal(state().clothing.hand,0);
  // Mixed zero/one per-item rolls: low-rarity stacks do not guarantee one gem each.
  for(const itemID of [3,22]) {
    mark=c.received.length;c.send(TextPacket.from(2,`action|trash\n|itemID|${itemID}`));
    const dialog=variantValues(await c.waitVariant("OnDialogRequest",mark,v=>v[1].includes("local_inventory_trash")))[1];assert.match(dialog,/0-1 gems per item; up to 200 for this full stack/);
    const gemsBefore=state().gems;mark=c.received.length;c.send(TextPacket.from(2,"action|dialog_return\ndialog_name|local_inventory_trash\nbuttonClicked|inventory_trash_confirm\ninventory_amount|200"));
    await c.waitInventory(mark);await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/trash.wav");
    await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/gem_pickup.wav");assert.equal(state().gems,gemsBefore+100);
  }
  const saved=state();await stopServer();
  store.savePlayerState(saved.inventory,saved.clothing,{...saved.controls,feedbackSounds:false},saved.respawn,saved.profile,saved.gems);
  c=await connect();await c.waitInventory(0);assert.equal(state().gems,saved.gems);await equip(11094,false);
  await stopServer();store.savePlayerState(original.inventory,original.clothing,original.controls,original.respawn,original.profile,original.gems,original.firesExtinguished,original.progression);
  checks.push("actor/observer damage and ordered native destruction events; three-hit fist/Pickaxe and one-hit Spade on dirt/background; normal/stacked-common-wearable/ring/owned-ring/Xenonite reach with forged hit-position rejection; equip/unequip/drop/trash sounds and mute; mixed zero/one low-rarity recycling and restart; legacy developer flags cannot grant unlimited reach");
}

async function main() {
  if(requestedFilter === "--gem-feedback-only") { await runGemFeedbackChecks(); console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return; }
  if(requestedFilter === "--build-range-only") { await runBuildRangeEquipmentChecks(); console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return; }
  if(requestedFilter === "--punch-range-only") { await runPunchRangeEquipmentChecks(); console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return; }
  if(requestedFilter === "--punch-damage-only") { await runPunchDamageEquipmentChecks(); console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return; }
  if(requestedFilter === "--gameplay-feedback-only") { await runGameplayFeedbackChecks(); console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return; }
  if (requestedFilter === "--recycling-only") {
    await runRecyclingChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--growid-only")) {
    await runGrowIDLoginChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--launch-profile-only")) {
    await runLaunchProfileChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--shared-damage-only")) {
    await runSharedDamageChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--lock-invitations-only")) {
    await runLockInvitationChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--probe-logging-only")) {
    await runProbeLoggingChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--local-identities-only")) {
    await runLocalIdentityChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--world-chat-only")) {
    await runWorldChatChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--world-powers-only")) {
    await runWorldPowerChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--shared-reset-only")) {
    await runSharedResetChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--shared-checkpoints-only")) {
    await runSharedCheckpointChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--activity-checkpoint-only")) {
    await runActivityCheckpointChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--fire-xp-only")) {
    await runFireXPChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--provider-xp-only")) {
    await runProviderXPChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--farming-xp-only")) {
    await runFarmingXPChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--sungates-only")) {
    await runSungateChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--security-cameras-only")) {
    await runSecurityCameraChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--vip-entrance-only")) {
    await runVIPEntranceChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--combining-only")) {
    await runCombiningChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--portrait-only")) {
    await runPortraitChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--steam-only")) {
    await runSteamChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--heart-monitor-only")) {
    await runHeartMonitorChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--howler-only")) {
    await runHowlerChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--adventure-only")) {
    await runAdventureChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--treasure-only")) {
    await runTreasureChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--lucky-clover-only")) {
    await runLuckyCloverChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--silkworm-only")) {
    await runSilkwormChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--evil-eye-only")) {
    await runEvilEyeChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--acid-only")) {
    await runAcidChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--experience-potion-only")) {
    await runExperiencePotionChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--xp-fixture-transitions-only")) {
    await runWorldChatChecks();
    await runWorldPowerChecks();
    await runTradeRecoveryChecks();
    await runPlayerTradingChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--kickall-only")) {
    await runKickAllChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--world-bans-only")) {
    await runWorldBanChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--player-kick-only")) {
    await runPlayerKickChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--player-pull-only")) {
    await runPlayerPullChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--ordinary-food-only")) {
    await runOrdinaryFoodChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--consumable-xp-only")) {
    await runConsumableXPChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));return;
  }
  if (process.argv.includes("--navigation-inventory-only")) {
    await runPersonalNavigationChecks();
    await runHomeWorldChecks();
    await runEmoteAliasChecks();
    await runWideInventoryChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--emote-aliases-only")) {
    await runEmoteAliasChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--wide-inventory-only")) {
    await runWideInventoryChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--profile-sharing-only")) {
    await runProfileSharingChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--player-activity-only")) {
    await runPlayerActivityChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--home-world-only")) {
    await runHomeWorldChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--personal-navigation-only")) {
    await runPersonalNavigationChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--world-discovery-only")) {
    await runWorldDiscoveryChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--friend-batch-only")) {
    await runFriendBatchChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--friend-notifications-only")) {
    await runFriendNotificationChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--friend-menus-only")) {
    await runFriendMenuChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--friend-requests-only")) {
    await runFriendRequestChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--private-messages-only")) {
    await runPrivateMessageChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--player-trading-only")) {
    await runPlayerTradingChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--trade-recovery-only")) {
    await runTradeRecoveryChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--game-recovery-only")) {
    await runGameRecoveryChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--game-live-only")) {
    await runGameLiveChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--checkpoint-recovery-only")) {
    await runCheckpointRecoveryChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--guardian-only")) {
    await runGuardianChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--random-blocks-only")) {
    await runRandomBlockChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--checkpoints-only")) {
    await runCheckpointChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--weather-default-only")) {
    await runWeatherDefaultChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--weather-punches-only")) {
    await runWeatherPunchChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--mechanical-interactions-only")) {
    await runMechanicalInteractionChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--native-ports-only")) {
    await runNativePortChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--pickup-access-only")) {
    await runPickupAccessChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--chests-only")) {
    await runChestChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--immature-trees-only")) {
    await runImmatureTreeChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--growth-undo-only")) {
    await runGrowthUndoChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--provider-punch-only")) {
    if (process.argv.includes("--after-phone-booth")) await runPhoneBoothChecks();
    await runProviderPunchChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--provider-drops-only")) {
    await runProviderDropChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--phone-booth-only")) {
    await runPhoneBoothChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--display-shelf-only")) {
    await runDisplayShelfChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--vending-upgrade-only")) {
    await runVendingUpgradeChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--vending-purchases-only")) {
    await runVendingPurchaseChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--vending-only")) {
    await runVendingOwnerChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--password-doors-only")) {
    await runPasswordDoorChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--door-access-only")) {
    await runDoorAccessChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--text-access-only")) {
    await runTextTileAccessChecks();
    console.log(JSON.stringify({passed:true,checks,guiVerified:false,audioPlaybackVerified:false},null,2));
    return;
  }
  if (process.argv.includes("--display-only")) {
    await runDisplayBlockChecks();
    console.log(JSON.stringify({ passed:true, checks, guiVerified:false, audioPlaybackVerified:false },null,2));
    return;
  }
  if (process.argv.includes("--mannequin-only")) {
    await runMannequinChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--builder-only")) {
    await runBuilderChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--ignore-air-only")) {
    await runIgnoreAirChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--name-colors-only")) {
    await runNameColorChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--unaccess-only")) {
    await runUnaccessChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--lock-permissions-only")) {
    await runLockPermissionChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--seed-support-only")) {
    await runSeedSupportChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--water-only")) {
    await runWaterBucketChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--door-mover-only")) {
    await runDoorMoverChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--finishes-only")) {
    await runTileFinishChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--sprays-only")) {
    await runGrowSprayChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--placement-only")) {
    await runPlacementTargetChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  if (process.argv.includes("--recovery-only")) {
    await runItemRecoveryChecks();
    console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
    return;
  }
  const fixture = new LocalSandboxStore(dataDirectory, { itemLookup });
  const world = fixture.loadWorld("HEADLESS");
  for (const [id, x] of [[866, 2], [928, 4], [1044, 5]]) {
    applyBasicTileAction(world.tileAt(x, 2), itemLookup.byID.get(id), { world, nowMs: Date.now() - 4 * 86_400_000 });
  }
  applyBasicTileAction(world.tileAt(17, 2), itemLookup.byID.get(3090), { world });
  applyBasicTileAction(world.tileAt(28, 2), itemLookup.byID.get(2), { world });
  for (let index = 0; index < 19; index += 1) {
    const dropped = stageCreativeDroppedObject(world, itemLookup.byID.get(2), 200, { x: 30 * 32 + 8, y: 72 });
    world.droppedObjects = dropped.droppedObjects;
    world.lastDroppedObjectUID = dropped.lastDroppedObjectUID;
  }
  const mergeInputs = [];
  for (const count of [100, 50, 100]) {
    const dropped = stageCreativeDroppedObject(world, itemLookup.byID.get(10), count, { x: 32 * 32 + 8, y: 72 });
    world.droppedObjects = dropped.droppedObjects;
    world.lastDroppedObjectUID = dropped.lastDroppedObjectUID;
    mergeInputs.push(dropped.object);
  }
  const fishPickupInputs = [];
  for (const [id, count] of [[3000, 21], [3000, 9], [3026, 13]]) {
    const dropped = stageCreativeDroppedObject(world, itemLookup.byID.get(id), count, { x: 34 * 32 + 8, y: 72 });
    world.droppedObjects = dropped.droppedObjects;
    world.lastDroppedObjectUID = dropped.lastDroppedObjectUID;
    fishPickupInputs.push(dropped.object);
  }
  const partialFixture = stageCreativeDroppedObject(world, itemLookup.byID.get(20), 37, { x: 1122, y: 70 });
  world.droppedObjects = partialFixture.droppedObjects;
  world.lastDroppedObjectUID = partialFixture.lastDroppedObjectUID;
  const partialInput = partialFixture.object;
  const combustionInputs = [];
  for (const recipe of COMBUSTION_RECIPES) {
    const dropped = stageCreativeDroppedObject(world, itemLookup.byID.get(recipe.sourceID), recipe.sourceID === 5042 ? 47 : 200, { x: 17 * 32 + 8, y: 72 });
    world.droppedObjects = dropped.droppedObjects;
    world.lastDroppedObjectUID = dropped.lastDroppedObjectUID;
    combustionInputs.push({ ...dropped.object, targetID: recipe.targetID, inputCount: recipe.inputCount });
  }
  fixture.saveWorld(world);
  const freshStore = () => new LocalSandboxStore(dataDirectory, { itemLookup });
  let c = await connect();
  checks.push("real ENet login, world map, inventory, appearance, one-use admission proof");
  assert.equal(variantValues(await c.waitVariant("OnSetBux"))[1], 0);
  c.send(TankPacket.from({ type: 0, state: 0, xPos: 64, yPos: 64 }));
  let gemMark = c.received.length;
  c.chat("/drop 112 50");
  await c.waitVariant("OnConsoleMessage", gemMark, (values) => values[1].includes("Dropped 50 Gems"));
  const gemObject = freshStore().loadWorld("HEADLESS").droppedObjects.find((object) => object.itemID === 112);
  assert.equal(gemObject.count, 50);
  c.send(TankPacket.from({ type: 0, state: 0, xPos: gemObject.x, yPos: gemObject.y }));
  const gemPickup = TankPacket.from({ type: 11, state: 0, info: gemObject.uid, xPos: gemObject.x, yPos: gemObject.y, xPunch: droppedObjectPickupToken(gemObject.x, gemObject.y) }).parse();
  gemMark = c.received.length;
  c.send(gemPickup);
  const gemUpdate = await c.waitVariant("OnSetBux", gemMark);
  const gemCollected = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(24) === gemObject.uid, "native gem collector packet", gemMark);
  assert.equal(gemCollected.readInt32LE(8), 1);
  assert.equal(gemCollected.readInt32LE(12), -1);
  assert.ok(c.received.indexOf(gemCollected) < c.received.indexOf(gemUpdate), "authoritative gem balance follows native local credit");
  assert.deepEqual(decodeVariantList(gemUpdate).map(({ type, value }) => [type, value]), [[2, "OnSetBux"], [10, 50], [9, 0], [9, 0], [4, [0, 0, 0]]]);
  assert.equal(freshStore().loadPlayerState().gems, 50);
  assert.equal(freshStore().loadPlayerState().inventory.has(112), false);
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some((object) => object.uid === gemObject.uid), false);
  c.send(gemPickup);
  gemMark = c.received.length;
  c.chat("/events");
  await c.waitVariant("OnConsoleMessage", gemMark, (values) => values[1].includes("Use /event"));
  assert.equal(freshStore().loadPlayerState().gems, 50);
  checks.push("gem object pickup credits signed balance, removes object atomically, and rejects replay");
  async function inventoryDialog(action, itemID) {
    const start = c.received.length;
    c.send(TextPacket.from(2, `action|${action}\nitemID|${itemID}`));
    return variantValues(await c.waitVariant("OnDialogRequest", start, (values) => values[1].includes(`local_inventory_${action}`)))[1];
  }
  const inventoryResponse = (action, amount, button = `inventory_${action}_confirm`) => TextPacket.from(2, `action|dialog_return\ndialog_name|local_inventory_${action}\nbuttonClicked|${button}\ninventory_amount|${amount}`);
  let inventoryMark = c.received.length;
  c.chat("/item 98 20");
  await c.waitInventory(inventoryMark);
  c.send(TankPacket.from({ type: 0, state: 0, xPos: 300, yPos: 64 }));
  assert.match(await inventoryDialog("drop", 98), /inventory_drop_confirm/);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("drop", 7));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(98), 13);
  const nativeDrop = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(8) === -1 && packet.readInt32LE(24) === 98, "inventory-menu dropped Pickaxes", inventoryMark);
  assert.equal(nativeDrop.readFloatLE(20), 7);
  const droppedPickaxes = freshStore().loadWorld("HEADLESS").droppedObjects.find((object) => object.itemID === 98 && object.count === 7);
  assert.ok(droppedPickaxes.x >= 319 && droppedPickaxes.x <= 332);
  assert.ok(droppedPickaxes.y >= 68 && droppedPickaxes.y <= 73);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("drop", 7));
  await c.waitVariant("OnConsoleMessage", inventoryMark, (values) => values[1].includes("action expired"));
  assert.equal(freshStore().loadPlayerState().inventory.get(98), 13);
  c.send(TankPacket.from({ type: 0, state: 0, xPos: droppedPickaxes.x, yPos: droppedPickaxes.y }));
  const pickupPickaxes = TankPacket.from({ type: 11, state: 0, info: droppedPickaxes.uid, xPos: droppedPickaxes.x, yPos: droppedPickaxes.y, xPunch: droppedObjectPickupToken(droppedPickaxes.x, droppedPickaxes.y) });
  inventoryMark = c.received.length;
  c.send(pickupPickaxes);
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(98), 20);
  await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(24) === droppedPickaxes.uid, "collected Pickaxes removed", inventoryMark);
  await inventoryDialog("trash", 98);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("trash", 5));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(98), 15);
  await c.waitVariant("OnPlayPositioned", inventoryMark, (values) => values[1] === "audio/trash.wav");
  inventoryMark = c.received.length;
  c.send(inventoryResponse("trash", 5));
  await c.waitVariant("OnConsoleMessage", inventoryMark, (values) => values[1].includes("action expired"));
  assert.equal(freshStore().loadPlayerState().inventory.get(98), 15);
  await inventoryDialog("drop", 98);
  c.send(inventoryResponse("drop", 3, "Cancel"));
  await inventoryDialog("trash", 98);
  c.send(inventoryResponse("trash", 3, "Cancel"));
  inventoryMark = c.received.length;
  c.send(TextPacket.from(2, "action|trash\nitemID|18"));
  await c.waitVariant("OnConsoleMessage", inventoryMark, (values) => values[1].includes("cannot be removed"));
  assert.equal(freshStore().loadPlayerState().inventory.get(98), 15);
  assert.equal(freshStore().loadPlayerState().gems, 50);
  checks.push("native inventory Drop/Trash dialogs conserve selected quantities, collection restores the stack, replay/cancel/protected-item handling and trash.wav instruction");
  async function syncActions() {
    const start = c.received.length;
    c.chat("/events");
    await c.waitVariant("OnConsoleMessage", start, (values) => values[1].includes("Use /event"));
  }
  async function rejectDropPosition(x, y, state, message, { confirm = false, sound = true } = {}) {
    const beforePlayer = readFileSync(join(dataDirectory, "player.json"), "utf8");
    const beforeObjects = freshStore().loadWorld("HEADLESS").droppedObjects;
    c.send(TankPacket.from({ type: 0, state, xPos: x, yPos: y }));
    const start = c.received.length;
    c.send(confirm ? inventoryResponse("drop", 1) : TextPacket.from(2, "action|drop\nitemID|98"));
    await c.waitVariant("OnConsoleMessage", start, (values) => values[1].includes(message));
    const bubble = await c.waitVariant("OnTalkBubble", start);
    assert.equal(bubble.readInt32LE(8), 1);
    assert.deepEqual(decodeVariantList(bubble).map(({ type }) => type), [2, 5, 2, 5, 5]);
    assert.deepEqual(variantValues(bubble), ["OnTalkBubble", 1, message === "white door" ? "You can't drop items on the white door." : message === "emptier spot" ? "You can't drop that here, find an emptier spot!" : "You can't drop that here, face somewhere with open space.", 0, 1]);
    if (sound) await c.waitVariant("OnPlayPositioned", start, (values) => values[1] === "audio/cant_place_tile.wav");
    await syncActions();
    assert.equal(readFileSync(join(dataDirectory, "player.json"), "utf8"), beforePlayer);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects, beforeObjects);
    assert.equal(c.received.slice(start).some((packet) => variantValues(packet)[0] === "OnDialogRequest"), false);
    if (!sound) assert.equal(c.received.slice(start).some((packet) => variantValues(packet)[0] === "OnPlayPositioned"), false);
  }
  // Open on an empty tile, then move to face the blocked tile before confirming.
  c.send(TankPacket.from({ type: 0, state: 0, xPos: 300, yPos: 64 }));
  await inventoryDialog("drop", 98);
  await rejectDropPosition(878, 64, 0, "open space", { confirm: true });
  await rejectDropPosition(878, 64, 0, "open space");
  await rejectDropPosition(0, 64, 0x10, "open space");
  const entranceIndex = world.tiles.findIndex((tile) => tile.fg === 6);
  assert.ok(entranceIndex >= 0);
  await rejectDropPosition((entranceIndex % world.width) * 32 - 18, Math.floor(entranceIndex / world.width) * 32, 0, "white door");
  // The twentieth stack fits; the twenty-first is rejected before a dialog.
  c.send(TankPacket.from({ type: 0, state: 0, xPos: 942, yPos: 64 }));
  await inventoryDialog("drop", 98);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("drop", 1));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(98), 14);
  const twentiethDrop = freshStore().loadWorld("HEADLESS").droppedObjects.find((object) => object.itemID === 98 && object.count === 1);
  assert.equal(Math.floor(twentiethDrop.x / 32), 30);
  await rejectDropPosition(942, 64, 0, "emptier spot");
  c.send(TankPacket.from({ type: 0, state: 0, xPos: twentiethDrop.x, yPos: twentiethDrop.y }));
  inventoryMark = c.received.length;
  c.send(TankPacket.from({ type: 11, state: 0, info: twentiethDrop.uid, xPos: twentiethDrop.x, yPos: twentiethDrop.y, xPunch: droppedObjectPickupToken(twentiethDrop.x, twentiethDrop.y) }));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(98), 15);
  // A facing change received after opening the dialog controls the actual drop.
  c.send(TankPacket.from({ type: 0, state: 0, xPos: 300, yPos: 64 }));
  await inventoryDialog("drop", 98);
  c.send(TankPacket.from({ type: 0, state: 0x10, xPos: 300, yPos: 64 }));
  inventoryMark = c.received.length;
  c.send(inventoryResponse("drop", 1));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(98), 14);
  const leftDrop = freshStore().loadWorld("HEADLESS").droppedObjects.find((object) => object.itemID === 98 && object.count === 1);
  assert.ok(leftDrop.x >= 271 && leftDrop.x <= 284);
  assert.ok(leftDrop.y >= 68 && leftDrop.y <= 73);
  c.send(TankPacket.from({ type: 0, state: 0, xPos: leftDrop.x, yPos: leftDrop.y }));
  inventoryMark = c.received.length;
  c.send(TankPacket.from({ type: 11, state: 0, info: leftDrop.uid, xPos: leftDrop.x, yPos: leftDrop.y, xPunch: droppedObjectPickupToken(leftDrop.x, leftDrop.y) }));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(98), 15);
  checks.push("native Drop follows movement-facing and scatter, rechecks moved confirmations, rejects solid/white-door/out-of-world/full-tile destinations without mutation, sends rejection sound, and allows collection after the twentieth stack");
  c.send(TankPacket.from({ type: 0, state: 0, xPos: 1006, yPos: 64 }));
  inventoryMark = c.received.length;
  c.chat("/item 10 200");
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(10), 200);
  const beforeMergeUID = freshStore().loadWorld("HEADLESS").lastDroppedObjectUID;
  await inventoryDialog("drop", 10);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("drop", 25));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(10), 175);
  await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(8) === 0 && packet.readInt32LE(24) === mergeInputs[1].uid, "absorbed Rock object deleted", inventoryMark);
  for (const [input, count] of [[mergeInputs[0], 200], [mergeInputs[2], 75]]) {
    const update = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(8) === -3 && packet.readInt32LE(12) === input.uid, "merged Rock object modified", inventoryMark);
    assert.equal(update.readInt32LE(24), 10);
    assert.equal(update.readFloatLE(20), count);
    assert.equal(update.readFloatLE(28), input.x);
    assert.equal(update.readFloatLE(32), input.y);
  }
  await syncActions();
  assert.equal(freshStore().loadWorld("HEADLESS").lastDroppedObjectUID, beforeMergeUID);
  assert.equal(c.received.slice(inventoryMark).some((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(8) === -1), false, "complete merge sends no spawn");
  await inventoryDialog("drop", 10);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("drop", 175));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).has(10), false);
  const overflowPacket = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(8) === -1 && packet.readInt32LE(24) === 10, "Rock overflow spawned", inventoryMark);
  assert.equal(overflowPacket.readFloatLE(20), 50);
  assert.equal(overflowPacket.readFloatLE(28), 1032);
  assert.equal(overflowPacket.readFloatLE(32), 72);
  const mergedWorld = freshStore().loadWorld("HEADLESS");
  const mergeOverflow = mergedWorld.droppedObjects.find(({ uid }) => uid === beforeMergeUID + 1);
  assert.equal(mergeOverflow.count, 50);
  const mergedSaved = mergedWorld.droppedObjects.filter((object) => object.itemID === 10 && object.x === 1032);
  assert.deepEqual(mergedSaved.map(({ count }) => count), [200, 200, 50]);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("drop", 175));
  await c.waitVariant("OnConsoleMessage", inventoryMark, (values) => values[1].includes("action expired"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects, mergedWorld.droppedObjects);
  checks.push("native Drop compacts same-item objects with exact modify/delete packets, conserves inventory, retains surviving IDs and positions, allocates only centered overflow and rejects replay");
  inventoryMark = c.received.length;
  c.chat("/item 20 190");
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(20), 190);
  const partialRequest = TankPacket.from({ type: 11, state: 0, info: partialInput.uid, xPos: partialInput.x, yPos: partialInput.y, xPunch: droppedObjectPickupToken(partialInput.x, partialInput.y) });
  c.send(TankPacket.from({ type: 0, state: 0, xPos: partialInput.x, yPos: partialInput.y }));
  const partialUIDBefore = freshStore().loadWorld("HEADLESS").lastDroppedObjectUID;
  inventoryMark = c.received.length;
  c.send(partialRequest);
  const partialInventoryPacket = await c.waitInventory(inventoryMark);
  assert.equal(inventoryEntries(partialInventoryPacket).get(20), 200);
  const partialCollected = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(24) === partialInput.uid, "partial pickup consumes old UID", inventoryMark);
  assert.equal(partialCollected.readInt32LE(8), 1);
  assert.equal(partialCollected.readInt32LE(12), -1);
  const remainderSpawn = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(8) === -1 && packet.readInt32LE(24) === 20, "partial pickup remainder", inventoryMark);
  assert.equal(remainderSpawn.readFloatLE(20), 27);
  assert.equal(remainderSpawn.readFloatLE(28), 1128);
  assert.equal(remainderSpawn.readFloatLE(32), 72);
  assert.ok(c.received.indexOf(partialCollected) < c.received.indexOf(remainderSpawn));
  assert.ok(c.received.indexOf(remainderSpawn) < c.received.indexOf(partialInventoryPacket), "inventory snapshot follows the client's local pickup credit");
  await c.waitVariant("OnConsoleMessage", inventoryMark, (values) => values[1].includes("Collected `w10 Sign"));
  const partialRemainder = freshStore().loadWorld("HEADLESS").droppedObjects.find(({ uid }) => uid === partialUIDBefore + 1);
  assert.equal(partialRemainder.count, 27);
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some(({ uid }) => uid === partialInput.uid), false);
  c.send(partialRequest);
  await syncActions();
  assert.equal(freshStore().loadPlayerState().inventory.get(20), 200);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects.find(({ uid }) => uid === partialRemainder.uid), partialRemainder);
  checks.push("partial pickup fills exactly available backpack space, retires the old UID, spawns a centered remainder, orders native collection before authoritative inventory/gem updates, and rejects old-UID replay");
  async function playerInfo(dialog = "sandbox_profile", button = "profile_info", extra = "") {
    const start = c.received.length;
    c.send(TextPacket.from(2, `action|dialog_return\ndialog_name|${dialog}\nbuttonClicked|${button}\n${extra}`));
    return variantValues(await c.waitVariant("OnDialogRequest", start, (values) => values[1].includes("end_dialog|sandbox_player_info")))[1];
  }
  const profileResponse = (button, overrides = {}) => {
    const fields = { profile_name: "Headless Scientist", profile_level: "73", profile_skin: "0xA1B2C3FF", ...overrides };
    return TextPacket.from(2, `action|dialog_return\ndialog_name|sandbox_profile\nbuttonClicked|${button}\n${Object.entries(fields).map(([key, value]) => `${key}|${value}`).join("\n")}`);
  };
  let profileMark = c.received.length;
  c.chat("/profile");
  await c.waitVariant("OnDialogRequest", profileMark, (values) => values[1].includes("end_dialog|sandbox_profile"));
  const originalProfile = freshStore().loadPlayerState().profile;
  for (const button of ["Cancel", ""]) {
    c.send(profileResponse(button));
    await syncActions();
    assert.deepEqual(freshStore().loadPlayerState().profile, originalProfile);
  }
  profileMark = c.received.length;
  c.send(profileResponse("Save"));
  await c.waitVariant("OnNameChanged", profileMark, (values) => values[1].includes("Headless Scientist"));
  await c.waitVariant("SetHasGrowID", profileMark, (values) => values[2] === "offline-headless");
  await c.waitVariant("OnSetClothing", profileMark, (values) => values.includes(0xa1b2c3ff));
  const savedProfile = { displayName: "Headless Scientist", level: 73, skinColor: 0xa1b2c3ff };
  assert.deepEqual(freshStore().loadPlayerState().profile, savedProfile);
  profileMark = c.received.length;
  c.send(profileResponse("Save", { profile_name: "Should Not Save", profile_level: "126" }));
  await c.waitVariant("OnConsoleMessage", profileMark, (values) => values[1].includes("Profile not saved"));
  assert.deepEqual(freshStore().loadPlayerState().profile, savedProfile);
  profileMark = c.received.length;
  c.send(TextPacket.from(2, "action|setSkin\ncolor|2190853119"));
  await c.waitVariant("OnSetClothing", profileMark, (values) => values.includes(0x8295c3ff));
  savedProfile.skinColor = 0x8295c3ff;
  assert.deepEqual(freshStore().loadPlayerState().profile, savedProfile);
  profileMark = c.received.length;
  c.send(TextPacket.from(2, "action|setSkin\ncolor|-1"));
  await c.waitVariant("OnConsoleMessage", profileMark, (values) => values[1].includes("invalid local skin"));
  assert.deepEqual(freshStore().loadPlayerState().profile, savedProfile);
  checks.push("profile Save publishes name and skin packets; Cancel/close/invalid input preserve state; native skin picker persists valid unsigned colors");
  const infoPlayerBefore = freshStore().loadPlayerState();
  const initialInfo = await playerInfo("sandbox_profile", "profile_info", "profile_name|Must Not Save\nprofile_level|1\nprofile_skin|0");
  assert.match(initialInfo, /Headless Scientist - Player Info/);
  assert.match(initialInfo, /Level: 73 - World: HEADLESS/);
  assert.match(initialInfo, /Gems: 50/);
  assert.match(initialInfo, /Base skin RGBA: 0x8295C3FF/);
  assert.match(initialInfo, /Fires extinguished: 0 - 100 until/);
  assert.deepEqual(freshStore().loadPlayerState(), infoPlayerBefore);
  const refreshedInfo = await playerInfo("sandbox_player_info", "info_refresh", "gems|999999\nfiresExtinguished|999\nprofile_name|Must Not Save");
  assert.match(refreshedInfo, /Gems: 50/);
  assert.deepEqual(freshStore().loadPlayerState(), infoPlayerBefore);
  c.send(TextPacket.from(2, "action|dialog_return\ndialog_name|sandbox_player_info\nbuttonClicked|Close\ngems|0"));
  await syncActions();
  assert.deepEqual(freshStore().loadPlayerState(), infoPlayerBefore);
  for (const [button, destination] of [["info_profile", "sandbox_profile"], ["info_titles", "sandbox_titles"], ["info_dashboard", "sandbox_player_dashboard"]]) {
    const start = c.received.length;
    c.send(TextPacket.from(2, `action|dialog_return\ndialog_name|sandbox_player_info\nbuttonClicked|${button}`));
    await c.waitVariant("OnDialogRequest", start, (values) => values[1].includes(`end_dialog|${destination}`));
  }
  assert.match(await playerInfo("sandbox_player_dashboard", "dashboard_info"), /Headless Scientist - Player Info/);
  checks.push("read-only player info shows authoritative gems, level and base skin; Refresh/Close ignore forged values; profile/title/dashboard navigation works");

  let titleMark = c.received.length;
  c.send(TextPacket.from(2, "action|wrench\nnetid|1"));
  const dashboard = variantValues(await c.waitVariant("OnDialogRequest", titleMark, (values) => values[1].includes("end_dialog|sandbox_player_dashboard")))[1];
  assert.match(dashboard, /dashboard_titles/);
  c.send(TextPacket.from(2, "action|dialog_return\ndialog_name|sandbox_player_dashboard\nbuttonClicked|dashboard_titles"));
  const titleDialog = variantValues(await c.waitVariant("OnDialogRequest", titleMark, (values) => values[1].includes("end_dialog|sandbox_titles")))[1];
  const titleKeys = ["legendary", "maxLevel", "doctor", "mentor", "grow4good", "contentCreator", "tiktokCreator"];
  for (const key of titleKeys) assert.ok(titleDialog.includes(`add_checkbox|title_${key}|`));
  const titleResponse = (selected, button = "Save") => TextPacket.from(2, `action|dialog_return\ndialog_name|sandbox_titles\nbuttonClicked|${button}\n${titleKeys.map((key) => `title_${key}|${selected.includes(key) ? 1 : 0}`).join("\n")}`);
  async function selectTitles(selected, expectedName, expectedCountry) {
    const start = c.received.length;
    c.send(titleResponse(selected));
    const namePacket = await c.waitVariant("OnNameChanged", start, (values) => values[1] === expectedName);
    const countryPacket = await c.waitVariant("OnCountryState", start, (values) => values[1] === expectedCountry);
    assert.equal(namePacket.readInt32LE(8), 1);
    assert.equal(countryPacket.readInt32LE(8), 1);
    assert.ok(c.received.indexOf(namePacket) < c.received.indexOf(countryPacket), "name must reach the client before its derived flag icon");
    assert.deepEqual(freshStore().loadTitlePreferences(), Object.fromEntries(titleKeys.map((key) => [key, selected.includes(key)])));
    assert.deepEqual(freshStore().loadPlayerState().profile, savedProfile);
    return start;
  }
  for (const [key, name, country] of [
    ["legendary", "`wHeadless Scientist of Legend``", "pt"],
    ["maxLevel", "`wHeadless Scientist``", "pt|maxLevel"],
    ["doctor", "`4Dr. Headless Scientist``", "pt|doctor"],
    ["mentor", "`wHeadless Scientist``", "pt|master"],
    ["grow4good", "`wHeadless Scientist``", "pt|donor"],
    ["contentCreator", "`wHeadless Scientist``", "pt|ccBadge"],
    ["tiktokCreator", "`wHeadless Scientist``", "pt|ttBadge"],
  ]) await selectTitles([key], name, country);
  const allTitleCountry = "pt|maxLevel|doctor|master|donor|ccBadge|ttBadge";
  await selectTitles(titleKeys, "`4Dr. Headless Scientist of Legend``", allTitleCountry);
  const allTitlesSaved = freshStore().loadTitlePreferences();
  for (const button of ["Cancel", "", "titles_profile"]) {
    c.send(titleResponse([], button));
    await syncActions();
    assert.deepEqual(freshStore().loadTitlePreferences(), allTitlesSaved);
  }
  titleMark = c.received.length;
  c.send(TextPacket.from(2, "action|dialog_return\ndialog_name|sandbox_titles\nbuttonClicked|Save\ntitle_legendary|0"));
  await c.waitVariant("OnConsoleMessage", titleMark, (values) => values[1].includes("Invalid title selection"));
  assert.deepEqual(freshStore().loadTitlePreferences(), allTitlesSaved);
  titleMark = c.received.length;
  c.send(titleResponse([], "titles_clear"));
  await c.waitVariant("OnCountryState", titleMark, (values) => values[1] === "pt");
  assert.equal(Object.values(freshStore().loadTitlePreferences()).some(Boolean), false);
  titleMark = c.received.length;
  c.send(profileResponse("profile_titles", { profile_name: "Navigation Does Not Save" }));
  await c.waitVariant("OnDialogRequest", titleMark, (values) => values[1].includes("end_dialog|sandbox_titles"));
  assert.deepEqual(freshStore().loadPlayerState().profile, savedProfile);
  await selectTitles(titleKeys, "`4Dr. Headless Scientist of Legend``", allTitleCountry);
  titleMark = c.received.length;
  c.send(profileResponse("Save", { profile_name: "Titled Scientist", profile_skin: String(savedProfile.skinColor) }));
  await c.waitVariant("SetHasGrowID", titleMark, (values) => values[2] === "offline-headless");
  await c.waitVariant("OnNameChanged", titleMark, (values) => values[1] === "`4Dr. Titled Scientist of Legend``");
  await c.waitVariant("OnCountryState", titleMark, (values) => values[1] === allTitleCountry);
  savedProfile.displayName = "Titled Scientist";
  assert.deepEqual(freshStore().loadPlayerState().profile, savedProfile);
  assert.deepEqual(freshStore().loadTitlePreferences(), allTitlesSaved);
  checks.push("wrench/profile title selector saves seven native title/badge states; individual/combined flags, Clear, Cancel, close, malformed submission and rename preserve raw account identity");

  async function controlsDialog() {
    const start = c.received.length;
    c.chat("/controls");
    const dialog = variantValues(await c.waitVariant("OnDialogRequest", start, (values) => values[1].includes("end_dialog|sandbox_controls")))[1];
    return Object.fromEntries(dialog.split("\n").filter((line) => /^(add_text_input|add_checkbox)\|/.test(line)).map((line) => {
      const parts = line.split("|");
      return [parts[1], parts[3]];
    }));
  }
  const controlsResponse = (button, fields) => TextPacket.from(2, `action|dialog_return\ndialog_name|sandbox_controls\nbuttonClicked|${button}\n${Object.entries(fields).map(([key, value]) => `${key}|${value}`).join("\n")}`);
  const controlsFields = { ...await controlsDialog(), control_zoom: "4500", control_feedback_sounds: "0" };
  const originalControls = freshStore().loadPlayerState().controls;
  for (const button of ["Cancel", ""]) {
    c.send(controlsResponse(button, controlsFields));
    await syncActions();
    assert.deepEqual(freshStore().loadPlayerState().controls, originalControls);
  }
  let controlsMark = c.received.length;
  c.send(controlsResponse("Apply", controlsFields));
  await c.waitVariant("OnConsoleMessage", controlsMark, (values) => values[1].includes("Sandbox controls saved"));
  assert.equal(freshStore().loadPlayerState().controls.feedbackSounds, false);
  assert.equal(freshStore().loadPlayerState().controls.cameraZoom, 4500);

  inventoryMark = c.received.length;
  c.chat("/item 1486 20");
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(1486), 20);
  inventoryMark = c.received.length;
  c.send(TextPacket.from(2, "action|drop\nitemID|1486"));
  await c.waitVariant("OnConsoleMessage", inventoryMark, (values) => values[1].includes("Untradeable items cannot be dropped"));
  assert.equal(freshStore().loadPlayerState().inventory.get(1486), 20);
  async function untradeableTrashWarning(amount) {
    await inventoryDialog("trash", 1486);
    const start = c.received.length;
    c.send(inventoryResponse("trash", amount));
    const warning = variantValues(await c.waitVariant("OnDialogRequest", start, (values) => values[1].includes("end_dialog|local_inventory_trash_confirm")))[1];
    assert.match(warning, new RegExp(`permanently trash ${amount} Growtoken`));
    return start;
  }
  await untradeableTrashWarning(7);
  assert.equal(freshStore().loadPlayerState().inventory.get(1486), 20);
  c.send(inventoryResponse("trash_confirm", 200, "Cancel"));
  await syncActions();
  assert.equal(freshStore().loadPlayerState().inventory.get(1486), 20);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("trash_confirm", 200, "inventory_trash_final_confirm"));
  await c.waitVariant("OnConsoleMessage", inventoryMark, (values) => values[1].includes("action expired"));
  await inventoryDialog("trash", 1486);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("trash_confirm", 7, "inventory_trash_final_confirm"));
  await c.waitVariant("OnConsoleMessage", inventoryMark, (values) => values[1].includes("action expired"));
  assert.equal(freshStore().loadPlayerState().inventory.get(1486), 20, "cannot skip the first confirmation");
  inventoryMark = await untradeableTrashWarning(7);
  c.send(TextPacket.from(2, "action|dialog_return\ndialog_name|local_inventory_trash_confirm\nbuttonClicked|inventory_trash_final_confirm\ninventory_amount|200\nitemID|98"));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(1486), 13, "final confirmation uses the server's selected item and quantity");
  await syncActions();
  assert.equal(c.received.slice(inventoryMark).some((packet) => variantValues(packet)[0] === "OnPlayPositioned"), false, "feedback setting suppresses trash sound instructions");
  assert.equal(freshStore().loadPlayerState().inventory.get(98), 15);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("trash_confirm", 7, "inventory_trash_final_confirm"));
  await c.waitVariant("OnConsoleMessage", inventoryMark, (values) => values[1].includes("action expired"));
  assert.equal(freshStore().loadPlayerState().inventory.get(1486), 13);
  assert.equal(freshStore().loadPlayerState().gems, 50);
  checks.push("untradeable Drop denied; extra Trash confirmation binds quantity/item, rejects skipped/replayed confirmation, honors Cancel and muted feedback");

  inventoryMark = c.received.length;
  c.chat("/item 3000 37");
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(3000), 37);
  for (const action of ["drop", "trash"]) {
    assert.match(await inventoryDialog(action, 3000), /Amount\|37\|3\|/);
    inventoryMark = c.received.length;
    c.send(inventoryResponse(action, 36));
    await c.waitVariant("OnConsoleMessage", inventoryMark, (values) => values[1].includes("full weight"));
    assert.equal(freshStore().loadPlayerState().inventory.get(3000), 37);
  }
  await inventoryDialog("drop", 3000);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("drop", 37));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).has(3000), false);
  const droppedFish = freshStore().loadWorld("HEADLESS").droppedObjects.find((object) => object.itemID === 3000 && object.count === 37);
  assert.equal(droppedFish.count, 37);
  c.send(TankPacket.from({ type: 0, state: 0, xPos: droppedFish.x, yPos: droppedFish.y }));
  inventoryMark = c.received.length;
  c.send(TankPacket.from({ type: 11, state: 0, info: droppedFish.uid, xPos: droppedFish.x, yPos: droppedFish.y, xPunch: droppedObjectPickupToken(droppedFish.x, droppedFish.y) }));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(3000), 37);
  await c.waitVariant("OnConsoleMessage", inventoryMark, (values) => values[1].includes("Collected `w1 Goldfish (37 lb)"));
  assert.match(await inventoryDialog("info", 3000), /Backpack: 1 fish - Weight: 37 lb/);
  const fishPickupRequest = (object) => TankPacket.from({ type: 11, state: 0, info: object.uid, xPos: object.x, yPos: object.y, xPunch: droppedObjectPickupToken(object.x, object.y) });
  async function rejectHeldFish(object, heldWeight) {
    c.send(TankPacket.from({ type: 0, state: 0, xPos: object.x, yPos: object.y }));
    const playerBefore = readFileSync(join(dataDirectory, "player.json"), "utf8");
    const objectsBefore = freshStore().loadWorld("HEADLESS").droppedObjects;
    const start = c.received.length;
    c.send(fishPickupRequest(object));
    const bubble = await c.waitVariant("OnTalkBubble", start, (values) => values[2] === "`1(Item maxed)");
    assert.deepEqual(decodeVariantList(bubble).map(({ type, value }) => [type, value]), [[2, "OnTalkBubble"], [5, 1], [2, "`1(Item maxed)"], [5, 0], [5, 1]]);
    await c.waitVariant("OnConsoleMessage", start, (values) => values[1].includes("already hold this fish species"));
    await syncActions();
    assert.equal(freshStore().loadPlayerState().inventory.get(object.itemID), heldWeight);
    assert.equal(readFileSync(join(dataDirectory, "player.json"), "utf8"), playerBefore);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects, objectsBefore);
    assert.equal(c.received.slice(start).some((packet) => packet.readUInt32LE(0) === 4 && [9, 14].includes(packet[4])), false, "rejected fish pickup sends no inventory or object changes");
  }
  await rejectHeldFish(fishPickupInputs[0], 37);
  await rejectHeldFish(fishPickupInputs[0], 37);
  inventoryMark = c.received.length;
  c.send(fishPickupRequest(fishPickupInputs[2]));
  const differentFish = inventoryEntries(await c.waitInventory(inventoryMark));
  assert.equal(differentFish.get(3000), 37);
  assert.equal(differentFish.get(3026), 13, "another species can be carried independently");
  await inventoryDialog("trash", 3000);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("trash", 37));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).has(3000), false);
  inventoryMark = c.received.length;
  c.send(fishPickupRequest(fishPickupInputs[0]));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(3000), 21, "freeing the species slot makes the unchanged ground fish collectible");
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some(({ uid }) => uid === fishPickupInputs[0].uid), false);
  inventoryMark = c.received.length;
  c.send(fishPickupRequest(fishPickupInputs[0]));
  await syncActions();
  assert.equal(freshStore().loadPlayerState().inventory.get(3000), 21, "pickup replay cannot increase fish weight");
  checks.push("fish Drop/Trash reject partial weight; complete drop, collection and trash preserve the whole fish");
  checks.push("fish pickup rejects repeated same-species collection with native Item maxed feedback, leaves both weights unchanged, allows another species and succeeds after the held fish is removed");
  await rejectDropPosition(878, 64, 0, "open space", { sound: false });
  controlsMark = c.received.length;
  c.send(controlsResponse("Apply", { ...controlsFields, control_feedback_sounds: "1" }));
  await c.waitVariant("OnConsoleMessage", controlsMark, (values) => values[1].includes("Sandbox controls saved"));
  assert.equal(freshStore().loadPlayerState().controls.feedbackSounds, true);
  checks.push("settings Cancel/close leave saved values intact; Apply changes camera zoom and sound feedback");
  for (const [small, large] of TOKEN_CURRENCY_PAIRS) {
    let conversionMark = c.received.length;
    c.chat(`/item ${small} 200`);
    assert.equal(inventoryEntries(await c.waitInventory(conversionMark)).get(small), 200);
    conversionMark = c.received.length;
    const activation = TankPacket.from({ type: 10, info: small }).parse();
    c.send(activation);
    c.send(activation);
    const compressed = inventoryEntries(await c.waitInventory(conversionMark));
    assert.equal(compressed.get(small), 100);
    assert.equal(compressed.get(large), 1);
    c.chat("/events");
    await c.waitVariant("OnConsoleMessage", conversionMark, (values) => values[1].includes("Use /event"));
    assert.equal(freshStore().loadPlayerState().inventory.get(small), 100);
    assert.equal(freshStore().loadPlayerState().inventory.get(large), 1);
    conversionMark = c.received.length;
    c.send(TankPacket.from({ type: 10, info: large }));
    const expanded = inventoryEntries(await c.waitInventory(conversionMark));
    assert.equal(expanded.get(small), 200);
    assert.equal(expanded.has(large), false);
    assert.equal(freshStore().loadPlayerState().gems, 50);
  }
  for (const [bucket, balloon] of WAR_BALLOON_BUCKET_PAIRS) {
    let conversionMark = c.received.length;
    c.chat(`/item ${bucket} 2`);
    await c.waitInventory(conversionMark);
    conversionMark = c.received.length;
    c.chat(`/item ${balloon} 101`);
    await c.waitInventory(conversionMark);
    conversionMark = c.received.length;
    c.send(TankPacket.from({ type: 10, info: bucket }));
    await c.waitVariant("OnConsoleMessage", conversionMark, (values) => values[1].includes("does not fit"));
    assert.equal(freshStore().loadPlayerState().inventory.get(bucket), 2);
    assert.equal(freshStore().loadPlayerState().inventory.get(balloon), 101);
    conversionMark = c.received.length;
    c.chat(`/take ${balloon}`);
    await c.waitInventory(conversionMark);
    conversionMark = c.received.length;
    c.send(TankPacket.from({ type: 10, info: bucket }));
    const opened = inventoryEntries(await c.waitInventory(conversionMark));
    assert.equal(opened.get(bucket), 1);
    assert.equal(opened.get(balloon), 100);
  }
  checks.push("all six token currency round trips, duplicate-activation suppression, and three balloon bucket openings with capacity rejection");
  let lockMark = c.received.length;
  c.chat("/item 1796 100");
  await c.waitInventory(lockMark);
  for (const [source, button, expectedID, expectedCount] of [
    [1796, "compress_diamond_locks", 7188, 1],
    [7188, null, 1796, 100],
    [1796, "shatter_diamond_lock", 242, 100],
    [242, null, 1796, 100],
  ]) {
    lockMark = c.received.length;
    c.send(TankPacket.from({ type: 10, info: source }));
    if (button) {
      await c.waitVariant("OnDialogRequest", lockMark, (values) => values[1].includes("lock_currency"));
      c.send(TextPacket.from(2, `action|dialog_return\ndialog_name|lock_currency\nbuttonClicked|${button}`));
    }
    const converted = inventoryEntries(await c.waitInventory(lockMark));
    assert.equal(converted.get(expectedID), expectedCount);
    assert.equal(freshStore().loadPlayerState().inventory.get(expectedID), expectedCount);
    assert.equal(freshStore().loadPlayerState().gems, 50);
    await c.waitVariant("OnPlayPositioned", lockMark, (values) => values[1] === "audio/use_lock.wav");
  }
  checks.push("all four staged lock conversions through native activation and Diamond Lock dialog responses");
  // The preceding pickup checks leave the avatar across the world.
  // Exercise finishes from normal reach, not the obsolete unlimited range.
  c.send(TankPacket.from({ type: 0, xPos: 6 * 32, yPos: 2 * 32 }));
  let finishMark = c.received.length;
  c.tile(2, 6, 2);
  assert.equal((await c.waitTile(finishMark, 6, 2)).readUInt16LE(60), 2);
  for (const id of [1866, 3494, 3478, 3480, 3482, 3484, 3486, 3488, 3490, 3492]) {
    finishMark = c.received.length;
    c.chat(`/item ${id} ${id === 1866 ? 3 : id === 3492 ? 7 : id === 3494 ? 1 : 2}`);
    await c.waitInventory(finishMark);
  }
  finishMark = c.received.length;
  c.tile(3478, 6, 2);
  await c.waitVariant("OnConsoleMessage", finishMark, (values) => values[1].includes("Equip a Paintbrush"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(6, 2).flags, 0);
  finishMark = c.received.length;
  c.send(TankPacket.from({ type: 10, info: 3494 }));
  await c.waitVariant("OnSetClothing", finishMark);
  for (const expected of [0x800, 0, 0x800]) {
    finishMark = c.received.length;
    c.tile(1866, 6, 2);
    assert.equal((await c.waitTile(finishMark, 6, 2)).readUInt16LE(66), expected);
  }
  for (const [id, flags] of [[3478, 0x2000], [3480, 0x6000], [3482, 0x4000], [3484, 0xc000], [3486, 0x8000], [3488, 0xa000], [3490, 0xe000]]) {
    finishMark = c.received.length;
    c.tile(3492, 6, 2);
    assert.equal((await c.waitTile(finishMark, 6, 2)).readUInt16LE(66), 0x800);
    finishMark = c.received.length;
    c.tile(id, 6, 2);
    assert.equal((await c.waitTile(finishMark, 6, 2)).readUInt16LE(66), flags | 0x800);
    assert.equal(freshStore().loadPlayerState().inventory.get(id), 1);
  }
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(6, 2).flags, 0xe800);
  checks.push("Block Glue toggling, all seven paint colors, varnish, Paintbrush requirement and exact tile flags");
  let waterMark = c.received.length;
  c.chat("/item 822 10");
  await c.waitInventory(waterMark);
  let waterInventoryCount = 10;
  for (const flags of [0x400, 0, 0x400]) {
    waterMark = c.received.length;
    c.tile(822, 8, 2);
    const waterTile = await c.waitTile(waterMark, 8, 2);
    assert.equal(waterTile.readUInt16LE(60), 0);
    assert.equal(waterTile.readUInt16LE(66), flags);
    await c.waitVariant("OnConsoleMessage", waterMark, (values) => values[1].includes(flags ? "Water added" : "Water removed"));
    const count = inventoryEntries(await c.waitInventory(waterMark)).get(822);
    if (flags) assert.equal(count, waterInventoryCount - 1);
    else assert.ok(count === waterInventoryCount || count === waterInventoryCount + 1);
    waterInventoryCount = count;
  }
  waterMark = c.received.length;
  c.tile(2, 8, 2);
  assert.equal((await c.waitTile(waterMark, 8, 2)).readUInt16LE(66), 0x400);
  waterMark = c.received.length;
  for (let hit = 0; hit < itemLookup.byID.get(2).breakHits; hit++) c.tile(18, 8, 2);
  const clearedWater = await c.waitTile(waterMark, 8, 2);
  assert.equal(clearedWater.readUInt16LE(60), 0);
  assert.equal(clearedWater.readUInt16LE(66), 0x400);
  assert.equal(freshStore().loadPlayerState().inventory.get(822), waterInventoryCount);
  c.send(TankPacket.from({ type: 0, xPos: 10 * 32, yPos: 10 * 32 }));
  waterMark = c.received.length;
  c.tile(822, 10, 10);
  assert.equal((await c.waitTile(waterMark, 10, 10)).readUInt16LE(66), 0x400);
  const swimmingState = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 20, "swimming speed state");
  assert.equal(swimmingState.readFloatLE(20), 125);
  checks.push("Water Bucket fill/scoop toggles, empty wet tile frames, placement and Fist removal retain water, native swimming-speed field");
  const oldEntry = findDoorArrival(freshStore().loadWorld("HEADLESS"));
  let doorMark = c.received.length;
  c.chat("/item 1404 1");
  await c.waitInventory(doorMark);
  doorMark = c.received.length;
  c.tile(1404, 10, 10);
  await c.waitVariant("OnConsoleMessage", doorMark, (values) => values[1].includes("Place your World Lock"));
  assert.deepEqual(findDoorArrival(freshStore().loadWorld("HEADLESS")), oldEntry);
  doorMark = c.received.length;
  c.chat("/item 242 1");
  await c.waitInventory(doorMark);
  c.send(TankPacket.from({ type: 0, xPos: 7 * 32, yPos: 2 * 32 }));
  doorMark = c.received.length;
  c.tile(242, 7, 2);
  await c.waitTile(doorMark, 7, 2);
  doorMark = c.received.length;
  c.tile(1404, 6, 1); // Painted block below the otherwise empty target.
  await c.waitVariant("OnConsoleMessage", doorMark, (values) => values[1].includes("two empty foreground"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(6, 2).flags, 0xe800);
  c.send(TankPacket.from({ type: 0, xPos: 10 * 32, yPos: 10 * 32 }));
  doorMark = c.received.length;
  c.tile(1404, 10, 10);
  const movedMap = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 4, "relocated world map", doorMark);
  await c.waitVariant("OnSpawn", doorMark, (values) => values[1].includes("posXY|320|320\n"));
  await c.waitVariant("OnConsoleMessage", doorMark, (values) => values[1].includes("White Door moved"));
  const movedWorld = freshStore().loadWorld("HEADLESS");
  // Provider timers can tick between packet emission and this disk read.
  // Validate the map envelope and the four changed tile records directly.
  const expectedMap = movedWorld.serialize();
  assert.equal(movedMap.readUInt32LE(56), expectedMap.length);
  let mapOffset = 25 + Buffer.byteLength(movedWorld.name);
  assert.equal(movedMap.subarray(60, 60 + mapOffset).equals(expectedMap.subarray(0, mapOffset)), true);
  const movedIndices = new Set([oldEntry.x + oldEntry.y * movedWorld.width, oldEntry.x + (oldEntry.y + 1) * movedWorld.width, 10 + 10 * movedWorld.width, 10 + 11 * movedWorld.width]);
  for (let index = 0; index < movedWorld.tiles.length; index++) {
    const encoded = movedWorld.serializeTile(index % movedWorld.width, Math.floor(index / movedWorld.width));
    if (movedIndices.has(index)) assert.equal(movedMap.subarray(60 + mapOffset, 60 + mapOffset + encoded.length).equals(encoded), true);
    mapOffset += encoded.length;
  }
  assert.equal(movedWorld.tileAt(oldEntry.x, oldEntry.y).fg, 0);
  assert.equal(movedWorld.tileAt(oldEntry.x, oldEntry.y + 1).fg, 0);
  assert.equal(movedWorld.tileAt(10, 11).fg, 8);
  assert.equal(movedWorld.tileAt(10, 10).flags, 0x400);
  assert.deepEqual(findDoorArrival(movedWorld), { x: 10, y: 10, source: "main-door" });
  assert.equal(freshStore().loadPlayerState().inventory.has(1404), false);
  assert.equal(inventoryEntries(await c.waitInventory(doorMark)).has(1404), false);
  doorMark = c.received.length;
  c.tile(1404, 10, 10);
  await c.waitVariant("OnConsoleMessage", doorMark, (values) => values[1].includes("Door Mover in your backpack"));
  assert.deepEqual(findDoorArrival(freshStore().loadWorld("HEADLESS")), { x: 10, y: 10, source: "main-door" });
  checks.push("Door Mover ownership/space rejection, relocated door and footing, complete native map reload and entry position");
  c.send(TankPacket.from({ type: 0, xPos: 3 * 32, yPos: 2 * 32 }));
  let mark = c.received.length;
  c.chat("/item 3200 1");
  assert.equal(inventoryEntries(await c.waitInventory(mark)).get(3200), 1);
  mark = c.received.length;
  c.tile(3200);
  assert.equal((await c.waitTile(mark)).readUInt16LE(60), 3200);
  mark = c.received.length;
  c.chat("/item 3204 1");
  assert.equal(inventoryEntries(await c.waitInventory(mark)).get(3204), 1);
  mark = c.received.length;
  c.tile(3204);
  await c.waitVariant("OnConsoleMessage", mark, (values) => values[1].includes("seasonal"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(3, 2).extra.decorations, 0);
  mark = c.received.length;
  c.chat("/event winterfest start");
  await c.waitVariant("OnConsoleMessage", mark, (values) => values[1].includes("WinterFest") && values[1].includes("active"));
  mark = c.received.length;
  c.tile(3204);
  const decorated = await c.waitTile(mark);
  assert.equal(decorated.length, 75);
  assert.equal(decorated[68], 28);
  assert.equal(decorated[74], 1);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(3, 2).extra.decorations, 1);
  checks.push("network placement, seasonal rejection, event command, decoration packet and disk save");

  const collectProviderDrop = async (object) => {
    c.send(TankPacket.from({ type: 0, state: 0, xPos: object.x, yPos: object.y }));
    const pickupMark = c.received.length;
    c.send(TankPacket.from({ type: 11, state: 0, info: object.uid, xPos: object.x, yPos: object.y,
      xPunch: droppedObjectPickupToken(object.x, object.y) }));
    return inventoryEntries(await c.waitInventory(pickupMark));
  };
  mark = c.received.length;
  c.tile(18, 2, 2);
  await c.waitTile(mark, 2, 2);
  const milk = freshStore().loadWorld("HEADLESS").droppedObjects.find(object => object.itemID === 868);
  assert.equal(milk.count, 1);
  assert.equal(freshStore().loadPlayerState().inventory.has(868), false);
  assert.equal(c.received.slice(mark).some(p => p.readUInt32LE(0) === 4 && p[4] === 9), false);
  const harvestedAt = freshStore().loadWorld("HEADLESS").tileAt(2, 2).extra.placedAtMs;
  assert.ok(Date.now() - harvestedAt < 5000);
  mark = c.received.length;
  c.tile(18, 2, 2);
  await c.waitVariant("OnConsoleMessage", mark, v => v[1].includes("charge time"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2, 2).extra.placedAtMs, harvestedAt);
  assert.equal((await collectProviderDrop(milk)).get(868), 1);
  mark = c.received.length;
  c.tile(18, 4, 2);
  await c.waitTile(mark, 4, 2);
  const chemical = freshStore().loadWorld("HEADLESS").droppedObjects.find(object => [914, 916, 918, 920, 924].includes(object.itemID));
  assert.equal(chemical.count, 1);
  assert.equal((await collectProviderDrop(chemical)).get(chemical.itemID), 1);
  checks.push("journaled Cow and Science Station world drops, native pickup and repeat-punch cooldown");

  mark = c.received.length;
  c.chat("/item 868 200");
  assert.equal(inventoryEntries(await c.waitInventory(mark)).get(868), 200);
  const buffaloBefore = freshStore().loadWorld("HEADLESS").tileAt(5, 2).extra;
  mark = c.received.length;
  c.tile(18, 5, 2);
  await c.waitTile(mark, 5, 2);
  const buffaloMilk = freshStore().loadWorld("HEADLESS").droppedObjects.find(object => object.itemID === 868);
  assert.equal(buffaloMilk.count, 1);
  assert.ok(freshStore().loadWorld("HEADLESS").tileAt(5, 2).extra.placedAtMs > buffaloBefore.placedAtMs);
  assert.equal(freshStore().loadPlayerState().inventory.get(868), 200);
  mark = c.received.length;
  c.chat("/take 868");
  assert.equal(inventoryEntries(await c.waitInventory(mark)).has(868), false);
  assert.equal((await collectProviderDrop(buffaloMilk)).get(868), 1);
  c.send(TankPacket.from({ type: 0, state: 0, xPos: 320, yPos: 320 }));
  checks.push("full reward stack permits provider harvest; ground reward remains collectible after freeing capacity");

  c.send(TankPacket.from({ type: 0, xPos: 12 * 32, yPos: 32 }));
  let targetedMark = c.received.length;
  for (const [id, amount] of [[3400, 2], [2966, 3], [218, 1], [1872, 1], [2,20], [10,20], [14,20]]) {
    targetedMark = c.received.length;
    c.chat(`/item ${id} ${amount}`);
    await c.waitInventory(targetedMark);
  }
  targetedMark = c.received.length;
  c.tile(3400, 12, 2);
  await c.waitVariant("OnConsoleMessage", targetedMark, (values) => values[1].includes("Use Love Potion on a Rock"));
  assert.equal(c.received.slice(targetedMark).some((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 17), false);
  assert.equal(freshStore().loadPlayerState().inventory.get(3400), 2);
  for (const id of [10, 14, 822, 1866, 3478]) {
    targetedMark = c.received.length;
    c.tile(id, 12, 2);
    await c.waitTile(targetedMark, 12, 2);
  }
  targetedMark = c.received.length;
  c.tile(3400, 12, 2);
  assert.equal(inventoryEntries(await c.waitInventory(targetedMark)).get(3400), 1);
  const heartstone = await c.waitTile(targetedMark, 12, 2);
  assert.equal(heartstone.readUInt16LE(60), 392);
  assert.equal(heartstone.readUInt16LE(62), 14);
  assert.equal(heartstone.readUInt16LE(66), 0x2c00);
  const transformationEffect = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 17, "Love Potion particle", targetedMark);
  assert.equal(transformationEffect.length, 60);
  assert.equal(transformationEffect.readFloatLE(40), 44);
  assert.equal(transformationEffect.readFloatLE(28), 384);
  assert.equal(transformationEffect.readFloatLE(32), 64);
  for (const offset of [8, 16, 24, 36, 44, 56]) assert.equal(transformationEffect.readUInt32LE(offset), 0);
  await c.waitVariant("OnConsoleMessage", targetedMark, (values) => values[1].includes("Rock transformed into Heartstone"));
  assert.equal(c.received.slice(targetedMark).filter((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 17).length, 1);
  targetedMark = c.received.length;
  c.tile(3400, 12, 2);
  await c.waitVariant("OnConsoleMessage", targetedMark, (values) => values[1].includes("Use Love Potion on a Rock"));
  assert.equal(c.received.slice(targetedMark).some((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 17), false);
  assert.equal(freshStore().loadPlayerState().inventory.get(3400), 1);
  targetedMark = c.received.length;
  c.tile(2966, 12, 2);
  await c.waitVariant("OnConsoleMessage", targetedMark, (values) => values[1].includes("no object that can face"));
  assert.equal(freshStore().loadPlayerState().inventory.get(2966), 3);
  for (const id of [218, 1872]) {
    targetedMark = c.received.length;
    c.tile(id, 13, 2);
    await c.waitTile(targetedMark, 13, 2);
  }
  for (const [flags, amount] of [[0x20, 2], [0, 1], [0x20, undefined]]) {
    targetedMark = c.received.length;
    c.tile(2966, 13, 2);
    assert.equal(inventoryEntries(await c.waitInventory(targetedMark)).get(2966), amount);
    assert.equal((await c.waitTile(targetedMark, 13, 2)).readUInt16LE(66), flags);
  }
  targetedMark = c.received.length;
  c.tile(2966, 13, 2);
  await c.waitVariant("OnConsoleMessage", targetedMark, (values) => values[1].includes("need this item"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(13, 2).flags, 0x20);
  assert.equal(freshStore().loadPlayerState().gems, 50);
  checks.push("Love Potion Rock-to-Heartstone conversion and Spatula facing, exact consumption, invalid targets and exhausted supplies");
  checks.push("Love Potion emits exactly one native effect-44 packet after successful transformation and none on rejected targets");

  const isParticle = (packet) => packet.readUInt32LE(0) === 4 && packet[4] === 17;
  async function fireAction(id, x, expectedFlags, effectID, message) {
    // Stay within ordinary reach without standing in the burning target tile.
    c.send(TankPacket.from({ type: 0, xPos: x * 32, yPos: 32 }));
    const start = c.received.length;
    c.tile(id, x, 2);
    assert.equal((await c.waitTile(start, x, 2)).readUInt16LE(66), expectedFlags);
    const effect = await c.waitPacket(isParticle, "fire particle", start);
    assert.equal(effect.length, 60);
    assert.equal(effect.readFloatLE(40), effectID);
    assert.equal(effect.readFloatLE(28), x * 32);
    assert.equal(effect.readFloatLE(32), 64);
    for (const offset of [8, 16, 24, 36, 44, 56]) assert.equal(effect.readUInt32LE(offset), 0);
    await c.waitVariant("OnConsoleMessage", start, (values) => values[1].includes(message));
    assert.equal(c.received.slice(start).filter(isParticle).length, 1);
  }
  let fireMark = c.received.length;
  c.chat("/item 3062 4");
  await c.waitInventory(fireMark);
  for (const [id, x, y] of [[410, 38, 1], [2, 38, 2]]) {
    fireMark = c.received.length;
    c.chat(`/place ${id} ${x} ${y}`);
    await c.waitTile(fireMark, x, y);
  }
  c.send(TankPacket.from({ type: 0, xPos: 38 * 32, yPos: 0 }));
  for (const [y, message] of [[1, "cannot catch fire"], [2, "beneath a checkpoint"]]) {
    const before = freshStore().loadWorld("HEADLESS").toJSON();
    fireMark = c.received.length;
    c.tile(3062, 38, y);
    await c.waitVariant("OnConsoleMessage", fireMark, (values) => values[1].includes(message));
    assert.equal(c.received.slice(fireMark).some(isParticle), false);
    assert.equal(freshStore().loadPlayerState().inventory.get(3062), 4);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), before);
  }
  fireMark = c.received.length;
  c.chat("/clear 38 1 38 2");
  await c.waitTile(fireMark, 38, 2);
  c.send(TankPacket.from({ type: 0, xPos: 14 * 32, yPos: 32 }));
  for (const [x, message] of [[14, "nothing here to burn"], [12, "Water prevents"]]) {
    fireMark = c.received.length;
    c.tile(3062, x, 2);
    await c.waitVariant("OnConsoleMessage", fireMark, (values) => values[1].includes(message));
    assert.equal(c.received.slice(fireMark).some(isParticle), false);
    assert.equal(freshStore().loadPlayerState().inventory.get(3062), 4);
  }
  for (const [x, id] of [[14, 2], [15, 14], [16, 3090]]) {
    fireMark = c.received.length;
    c.chat(`/item ${id} 1`);
    await c.waitInventory(fireMark);
    fireMark = c.received.length;
    c.tile(id, x, 2);
    await c.waitTile(fireMark, x, 2);
  }
  await fireAction(3062, 14, 0x1000, 150, "Fire started");
  assert.equal(freshStore().loadPlayerState().inventory.get(3062), 3);
  fireMark = c.received.length;
  c.tile(3062, 14, 2);
  await c.waitVariant("OnConsoleMessage", fireMark, (values) => values[1].includes("already on fire"));
  assert.equal(c.received.slice(fireMark).some(isParticle), false);
  assert.equal(freshStore().loadPlayerState().inventory.get(3062), 3);
  await fireAction(822, 14, 0, 149, "Fire extinguished");
  await fireAction(3062, 14, 0x1000, 150, "Fire started");
  await fireAction(3062, 15, 0x1000, 150, "Fire started");
  await fireAction(3062, 16, 0x1000, 150, "Fire started");
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(16, 2).fg, 3128);
  assert.equal(freshStore().loadPlayerState().inventory.has(3062), false);
  checks.push("Pocket Lighter rejects empty/wet/burning targets, consumes once, ignites background and combusts an empty box; Water Bucket extinguishes without adding water; exact native effects 150/149");

  c.send(TankPacket.from({ type: 0, xPos: 9 * 32, yPos: 32 }));
  let hoseMark = c.received.length;
  c.chat("/item 3066 1");
  await c.waitInventory(hoseMark);
  for (const id of [2, 14, 822]) {
    if (id !== 822) {hoseMark=c.received.length;c.chat(`/item ${id} 1`);await c.waitInventory(hoseMark);}
    hoseMark = c.received.length;
    c.tile(id, 9, 2);
    await c.waitTile(hoseMark, 9, 2);
    if (id === 2) assert.equal(freshStore().loadWorld("HEADLESS").tileAt(9,2).fg,2,`Fire Hose fixture Dirt placement: held=${freshStore().loadPlayerState().inventory.get(2)}, messages=${c.received.slice(hoseMark).map(variantValues).filter(v=>v[0]==="OnConsoleMessage").map(v=>v[1]).join("; ")}`);
  }
  hoseMark = c.received.length;
  c.send(TankPacket.from({ type: 10, info: 3066 }));
  const hoseState = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 20 && packet[5] === 57, "Fire Hose character state", hoseMark);
  assert.equal(hoseState.readFloatLE(32), 500);
  await fireAction(18, 14, 0, 149, "Fire extinguished");
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(14, 2).fg, 2);
  fireMark = c.received.length;
  c.tile(18, 14, 2);
  await c.waitTile(fireMark, 14, 2);
  assert.equal(c.received.slice(fireMark).some(isParticle), false);
  assert.equal(freshStore().loadPlayerState().firesExtinguished, 2);
  const boxesBeforeFireReward = freshStore().loadPlayerState().inventory.get(3090) ?? 0;
  fireMark = c.received.length;
  c.chat("/item 3062 98");
  await c.waitInventory(fireMark);
  for (let count = 3; count <= 100; count++) {
    await fireAction(3062, 14, 0x1000, 150, "Fire started");
    const extinguishMark = c.received.length;
    await fireAction(18, 14, 0, 149, "Fire extinguished");
    assert.equal(freshStore().loadPlayerState().firesExtinguished, count);
    assert.equal(freshStore().loadPlayerState().inventory.get(3090) ?? 0, boxesBeforeFireReward + (count === 100 ? 1 : 0));
    if (count === 100) {
      assert.equal(inventoryEntries(await c.waitInventory(extinguishMark)).get(3090), boxesBeforeFireReward + 1);
      await c.waitVariant("OnConsoleMessage", extinguishMark, (values) => values[1].includes("You rescued a Highly Combustible Box"));
    }
  }
  fireMark = c.received.length;
  c.tile(18, 14, 2);
  await c.waitTile(fireMark, 14, 2);
  assert.equal(freshStore().loadPlayerState().firesExtinguished, 100);
  assert.equal(freshStore().loadPlayerState().inventory.get(3090), boxesBeforeFireReward + 1);
  checks.push("100 real extinguishing requests accumulate one durable Highly Combustible Box milestone; repeated punches cannot duplicate count or reward");
  c.send(TankPacket.from({ type: 0, xPos: 9 * 32, yPos: 32 }));
  const beforeHose = structuredClone(freshStore().loadWorld("HEADLESS").toJSON());
  for (const instantBreak of [false, true]) {
    if (instantBreak) {
      hoseMark = c.received.length;
      c.chat("/controls");
      const dialog = variantValues(await c.waitVariant("OnDialogRequest", hoseMark, (values) => values[1].includes("sandbox_controls")))[1];
      const fields = dialog.split("\n").map((line) => line.split("|")).filter((parts) => parts[0] === "add_text_input" || parts[0] === "add_checkbox").map((parts) => `${parts[1]}|${parts[1] === "control_instant_break" ? "1" : parts[3]}`);
      hoseMark = c.received.length;
      c.send(TextPacket.from(2, `action|dialog_return\ndialog_name|sandbox_controls\nbuttonClicked|Apply\n${fields.join("\n")}`));
      await c.waitVariant("OnConsoleMessage", hoseMark, (values) => values[1].includes("Sandbox controls saved"));
    }
    assert.equal(freshStore().loadPlayerState().controls.instantBreak, instantBreak);
    for (let hit = 0; hit < 12; hit++) {
      hoseMark = c.received.length;
      c.tile(18, 9, 2);
      const tile = await c.waitTile(hoseMark, 9, 2);
      assert.equal(tile.readUInt16LE(60), 2);
      assert.equal(tile.readUInt16LE(62), 14);
      assert.equal(tile.readUInt16LE(66), 0x400);
    }
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), beforeHose);
  }
  checks.push("Fire Hose keeps blocks, backgrounds, water, and loot unchanged under repeated punches with normal and instant break");

  c.send(TankPacket.from({ type: 0, xPos: 17 * 32, yPos: 32 }));
  let combustionMark = c.received.length;
  c.chat("/item 3062 1");
  await c.waitInventory(combustionMark);
  combustionMark = c.received.length;
  c.tile(3062, 17, 2);
  assert.equal((await c.waitTile(combustionMark, 17, 2)).readUInt16LE(60), 3128);
  await c.waitVariant("OnConsoleMessage", combustionMark, (values) => values[1].includes("Fire started"));
  const combustionPackets = c.received.slice(combustionMark);
  const modifications = combustionPackets.filter((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(8) === -3);
  assert.equal(modifications.length, 33);
  for (const input of combustionInputs) {
    const packet = modifications.find((packet) => packet.readInt32LE(12) === input.uid);
    assert.ok(packet);
    assert.equal(packet.readInt32LE(24), input.targetID);
    assert.equal(packet.readFloatLE(20), Math.floor(input.count / input.inputCount));
    assert.equal(packet.readFloatLE(28), input.x);
    assert.equal(packet.readFloatLE(32), input.y);
  }
  const combustionEffects = combustionPackets.filter(isParticle);
  assert.deepEqual(combustionEffects.map((packet) => packet.readFloatLE(40)), [1, 150]);
  const remainderPacket = combustionPackets.find((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(8) === -1 && packet.readInt32LE(24) === 5042);
  assert.equal(remainderPacket.readFloatLE(20), 7);
  const combustionSaved = structuredClone(freshStore().loadWorld("HEADLESS").droppedObjects);
  combustionMark = c.received.length;
  c.tile(3062, 17, 2);
  await c.waitVariant("OnConsoleMessage", combustionMark, (values) => values[1].includes("need this item"));
  assert.equal(c.received.slice(combustionMark).some(isParticle), false);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects, combustionSaved);
  checks.push("all 33 combustion recipes emit native object modifications, keep Obsidian remainder, consume one lighter and emit smoke/fire effects only once");

  mark = c.received.length;
  c.chat("/item 196 1");
  await c.waitInventory(mark);
  mark = c.received.length;
  c.send(TankPacket.from({ type: 10, info: 196 }));
  const appearance = variantValues(await c.waitVariant("OnSetClothing", mark));
  assert.ok(appearance.includes(0x0000ffff));
  assert.equal(inventoryEntries(await c.waitInventory(mark)).has(196), false);
  assert.equal(freshStore().loadPlayerState().inventory.has(196), false);
  const sound = await c.waitVariant("OnPlayPositioned", mark, (values) => values[1] === "audio/eat.wav");
  assert.equal(sound.readInt32LE(8), 1);
  const temporary = freshStore().loadTemporaryEffects();
  assert.ok(temporary.size > 0);
  const temporaryJSON = readFileSync(join(dataDirectory, "temporary-effects.json"), "utf8");
  checks.push("Blueberry activation, outgoing blue skin, eat.wav instruction and durable expiry timestamp");

  await stopServer();
  c = await connect();
  assert.deepEqual(freshStore().loadPlayerState().profile, savedProfile);
  assert.equal(freshStore().loadPlayerState().controls.cameraZoom, 4500);
  const restoredSpawn = variantValues(await c.waitVariant("OnSpawn"))[1];
  assert.match(restoredSpawn, /name\|`4Dr\. Titled Scientist of Legend``\n/);
  assert.ok(restoredSpawn.includes(`country|${allTitleCountry}\n`));
  assert.deepEqual(freshStore().loadTitlePreferences(), allTitlesSaved);
  assert.match(restoredSpawn, /(?:^|\n)level\|73(?:\n|$)/);
  checks.push("restart restores profile name, level, base skin color and camera setting while temporary skin retains its override");
  assert.equal(c.received.some((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 17), false);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects, combustionSaved);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects.filter((object) => object.itemID === 10 && object.x === 1032), mergedSaved);
  const rocksHeld = freshStore().loadPlayerState().inventory.get(10) ?? 0;
  if (rocksHeld > 150) {
    await inventoryDialog("trash", 10);
    inventoryMark = c.received.length;
    c.send(inventoryResponse("trash", rocksHeld));
    await c.waitInventory(inventoryMark);
  }
  const beforeOverflowPickup = freshStore().loadPlayerState().inventory.get(10) ?? 0;
  c.send(TankPacket.from({ type: 0, state: 0, xPos: mergeOverflow.x, yPos: mergeOverflow.y }));
  inventoryMark = c.received.length;
  c.send(TankPacket.from({ type: 11, state: 0, info: mergeOverflow.uid, xPos: mergeOverflow.x, yPos: mergeOverflow.y, xPunch: droppedObjectPickupToken(mergeOverflow.x, mergeOverflow.y) }));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(10), beforeOverflowPickup + 50);
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some(({ uid }) => uid === mergeOverflow.uid), false);
  checks.push("restart preserves merged object IDs/counts/positions and the exact overflow remains collectible");
  assert.equal(freshStore().loadPlayerState().inventory.get(3000), 21);
  assert.equal(freshStore().loadPlayerState().inventory.get(3026), 13);
  await rejectHeldFish(fishPickupInputs[1], 21);
  await inventoryDialog("trash", 3000);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("trash", 21));
  await c.waitInventory(inventoryMark);
  inventoryMark = c.received.length;
  c.send(fishPickupRequest(fishPickupInputs[1]));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(3000), 9);
  assert.equal(freshStore().loadPlayerState().inventory.get(3026), 13);
  checks.push("restart preserves independent held and dropped fish weights and same-species pickup restrictions; removing the held fish allows the saved catch to be collected");
  assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects.find(({ uid }) => uid === partialRemainder.uid), partialRemainder);
  assert.equal(freshStore().loadPlayerState().inventory.get(20), 200);
  await inventoryDialog("trash", 20);
  inventoryMark = c.received.length;
  c.send(inventoryResponse("trash", 27));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(20), 173);
  c.send(TankPacket.from({ type: 0, state: 0, xPos: partialInput.x, yPos: partialInput.y }));
  c.send(partialRequest);
  await syncActions();
  assert.equal(freshStore().loadPlayerState().inventory.get(20), 173, "retired UID cannot collect again even with room after restart");
  inventoryMark = c.received.length;
  c.send(TankPacket.from({ type: 11, state: 0, info: partialRemainder.uid, xPos: partialRemainder.x, yPos: partialRemainder.y, xPunch: droppedObjectPickupToken(partialRemainder.x, partialRemainder.y) }));
  assert.equal(inventoryEntries(await c.waitInventory(inventoryMark)).get(20), 200);
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some(({ uid }) => uid === partialRemainder.uid), false);
  checks.push("restart preserves partial-pickup remainder identity/weight; freeing space still cannot replay the old UID, but the new UID collects exactly the remaining items");
  assert.equal(freshStore().loadPlayerState().inventory.get(98), 15);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(17, 2).fg, 3128);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(12, 2).fg, 392);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(12, 2).flags, 0x2c00);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(13, 2).flags, 0x20);
  assert.equal(freshStore().loadPlayerState().inventory.get(3400), 1);
  assert.equal(freshStore().loadPlayerState().inventory.has(2966), false);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(8, 2).flags, 0x400);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(8, 2).fg, 0);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(10, 10).flags, 0x400);
  await c.waitVariant("OnSpawn", 0, (values) => values[1].includes("posXY|320|320\n"));
  assert.deepEqual(findDoorArrival(freshStore().loadWorld("HEADLESS")), { x: 10, y: 10, source: "main-door" });
  assert.equal(variantValues(await c.waitVariant("OnSetBux"))[1], 50);
  assert.equal(freshStore().loadPlayerState().gems, 50);
  for (const [small, large] of TOKEN_CURRENCY_PAIRS) {
    assert.equal(freshStore().loadPlayerState().inventory.get(small), 200);
    assert.equal(freshStore().loadPlayerState().inventory.has(large), false);
  }
  for (const [bucket, balloon] of WAR_BALLOON_BUCKET_PAIRS) {
    assert.equal(freshStore().loadPlayerState().inventory.get(bucket), 1);
    assert.equal(freshStore().loadPlayerState().inventory.get(balloon), 100);
  }
  const restoredInventory = inventoryEntries(await c.waitInventory(0));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(6, 2).flags, 0xe800);
  assert.equal(restoredInventory.get(868), 1);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(3, 2).extra.decorations, 1);
  assert.equal(readFileSync(join(dataDirectory, "temporary-effects.json"), "utf8"), temporaryJSON);
  assert.ok(variantValues(await c.waitVariant("OnSetClothing")).includes(0x0000ffff));
  c.send(TankPacket.from({ type: 0, xPos: 3 * 32, yPos: 32 }));
  mark = c.received.length;
  c.tile(3204);
  assert.equal((await c.waitTile(mark))[74], 2);
  checks.push("server restart restores rewards, season, decorations and temporary skin without renewing expiry");
  assert.equal(freshStore().loadPlayerState().inventory.has(3062), false);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(15, 2).flags, 0x1000);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(16, 2).flags, 0x1000);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(16, 2).fg, 3128);
  assert.equal(freshStore().loadPlayerState().firesExtinguished, 100);
  assert.equal(freshStore().loadPlayerState().inventory.get(3090), boxesBeforeFireReward + 1);
  await fireAction(18, 15, 0, 149, "Fire extinguished");
  assert.equal(freshStore().loadPlayerState().firesExtinguished, 101);
  assert.equal(freshStore().loadPlayerState().inventory.get(3090), boxesBeforeFireReward + 1);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(15, 2).bg, 14);
  checks.push("Fire Hose extinguishes without block damage or duplicate effects, and saved background fire/combusted boxes survive restart without ignition replay");
  assert.equal(freshStore().loadPlayerState().clothing.hand, 3066);
  assert.equal(freshStore().loadPlayerState().controls.instantBreak, true);
  c.send(TankPacket.from({ type: 0, xPos: 9 * 32, yPos: 32 }));
  hoseMark = c.received.length;
  c.tile(18, 9, 2);
  assert.equal((await c.waitTile(hoseMark, 9, 2)).readUInt16LE(60), 2);
  hoseMark = c.received.length;
  c.send(TankPacket.from({ type: 10, info: 3066 }));
  await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 20 && packet[5] === 0, "unequipped Fire Hose state", hoseMark);
  for (const expectedBackground of [14, 0]) {
    hoseMark = c.received.length;
    c.tile(18, 9, 2);
    const removed = await c.waitTile(hoseMark, 9, 2);
    assert.equal(removed.readUInt16LE(60), 0);
    assert.equal(removed.readUInt16LE(62), expectedBackground);
    assert.equal(removed.readUInt16LE(66), 0x400);
  }
  checks.push("Fire Hose survives restart and unequipping restores foreground/background breaking without draining water");

  const suppressedCountry = "pt|maxLevel|master|donor|ccBadge|ttBadge";
  for (const appleID of [676, 2002]) {
    let appleMark = c.received.length;
    c.chat(`/item ${appleID} 1`);
    assert.equal(inventoryEntries(await c.waitInventory(appleMark)).get(appleID), 1);
    appleMark = c.received.length;
    const earliest = Date.now() + 86_400_000;
    c.send(TankPacket.from({ type: 10, info: appleID }));
    assert.equal(inventoryEntries(await c.waitInventory(appleMark)).has(appleID), false);
    await c.waitVariant("OnPlayPositioned", appleMark, (values) => values[1] === "audio/eat.wav");
    if (appleID === 676) {
      await c.waitVariant("OnNameChanged", appleMark, (values) => values[1] === "`2Titled Scientist``");
      await c.waitVariant("OnCountryState", appleMark, (values) => values[1] === suppressedCountry);
    }
    const effects = freshStore().loadTemporaryEffects();
    assert.equal(effects.get("doctorRepulsion").itemID, appleID);
    assert.ok(effects.get("doctorRepulsion").expiresAt >= earliest);
    assert.ok(effects.get("doctorRepulsion").expiresAt <= Date.now() + 86_400_000);
    assert.equal(effects.get("blueSkin").expiresAt, temporary.get("blueSkin").expiresAt);
    assert.deepEqual(freshStore().loadTitlePreferences(), allTitlesSaved);
    assert.deepEqual(freshStore().loadPlayerState().profile, savedProfile);
    assert.equal(freshStore().loadPlayerState().gems, 50);
    assert.equal(freshStore().loadPlayerState().firesExtinguished, 101);
    appleMark = c.received.length;
    c.send(TankPacket.from({ type: 10, info: appleID }));
    await syncActions();
    assert.deepEqual(freshStore().loadTemporaryEffects(), effects, "exhausted stack cannot refresh the effect");
    assert.equal(c.received.slice(appleMark).some((packet) => variantValues(packet)[0] === "OnPlayPositioned"), false);
  }
  titleMark = c.received.length;
  c.send(titleResponse(titleKeys));
  await c.waitVariant("OnNameChanged", titleMark, (values) => values[1] === "`2Titled Scientist``");
  const suppressedDialog = variantValues(await c.waitVariant("OnDialogRequest", titleMark, (values) => values[1].includes("end_dialog|sandbox_titles")))[1];
  assert.match(suppressedDialog, /Doctor Repulsion is temporarily hiding/);
  assert.deepEqual(freshStore().loadTitlePreferences(), allTitlesSaved);
  const appleEffectsJSON = readFileSync(join(dataDirectory, "temporary-effects.json"), "utf8");
  const appleInfo = await playerInfo();
  assert.match(appleInfo, /Fires extinguished: 101 - 99 until/);
  assert.match(appleInfo, /Temporarily hidden: of Legend, Dr\./);
  assert.match(appleInfo, /Doctor Repulsion - Golden Apple - (?:24h 0s|23h 59m \d+s) remaining/);
  assert.match(appleInfo, /Blue skin - Blueberry - /);
  assert.equal(readFileSync(join(dataDirectory, "temporary-effects.json"), "utf8"), appleEffectsJSON);
  await stopServer();
  c = await connect();
  const suppressedSpawn = variantValues(await c.waitVariant("OnSpawn"))[1];
  assert.match(suppressedSpawn, /name\|`2Titled Scientist``\n/);
  assert.ok(suppressedSpawn.includes(`country|${suppressedCountry}\n`));
  assert.equal(readFileSync(join(dataDirectory, "temporary-effects.json"), "utf8"), appleEffectsJSON);
  assert.deepEqual(freshStore().loadTitlePreferences(), allTitlesSaved);
  checks.push("Apple and Golden Apple consume one item and persist the shared 24-hour title suppression; exhausted stacks and title Save cannot bypass it; restart preserves deadlines and selected titles");
  assert.match(await playerInfo(), /Doctor Repulsion - Golden Apple - /);

  // Exercise the real expiry timer using a short-lived saved fixture. Only the
  // throwaway server is stopped; production durations remain exactly 24 hours.
  await stopServer();
  const expiring = JSON.parse(appleEffectsJSON);
  expiring.effects.find((effect) => effect.power === "doctorRepulsion").expiresAt = Date.now() + 4000;
  writeFileSync(join(dataDirectory, "temporary-effects.json"), JSON.stringify(expiring));
  c = await connect();
  assert.match(variantValues(await c.waitVariant("OnSpawn"))[1], /name\|`2Titled Scientist``\n/);
  await c.waitVariant("OnNameChanged", 0, (values) => values[1] === "`4Dr. Titled Scientist of Legend``");
  await c.waitVariant("OnCountryState", 0, (values) => values[1] === allTitleCountry);
  assert.equal(freshStore().loadTemporaryEffects().has("doctorRepulsion"), false);
  assert.equal(freshStore().loadTemporaryEffects().get("blueSkin").expiresAt, temporary.get("blueSkin").expiresAt);
  assert.deepEqual(freshStore().loadTitlePreferences(), allTitlesSaved);
  assert.equal(freshStore().loadPlayerState().inventory.has(676), false);
  assert.equal(freshStore().loadPlayerState().inventory.has(2002), false);
  checks.push("the live expiry timer restores selected Dr./Legendary name and country state while preserving Blueberry, raw profile, and consumed inventory");
  const expiredInfo = await playerInfo("sandbox_player_info", "info_refresh");
  assert.doesNotMatch(expiredInfo, /Temporarily hidden|Doctor Repulsion - /);
  assert.match(expiredInfo, /Blue skin - Blueberry - /);
  checks.push("player info reflects fire progress, temporary title suppression and remaining effect time across restart, then removes expired effects on Refresh without changing stored deadlines");

  const craftedCounts = new Map();
  for (const { sourceID, sourceAmount, targetID, equip } of INVENTORY_CRAFT_RECIPES) {
    let craftMark = c.received.length;
    c.chat(`/item ${sourceID} ${sourceAmount - 1}`);
    assert.equal(inventoryEntries(await c.waitInventory(craftMark)).get(sourceID), sourceAmount - 1);
    const insufficientCraft = freshStore().loadPlayerState();
    craftMark = c.received.length;
    c.send(TankPacket.from({ type: 10, info: sourceID }));
    await c.waitVariant("OnConsoleMessage", craftMark, (values) => values[1].includes(`You need ${sourceAmount} ${itemLookup.byID.get(sourceID).name}`));
    assert.deepEqual(freshStore().loadPlayerState(), insufficientCraft);
    craftMark = c.received.length;
    c.chat(`/item ${sourceID} 200`);
    assert.equal(inventoryEntries(await c.waitInventory(craftMark)).get(sourceID), 200);
    const beforeCraft = freshStore().loadPlayerState();
    const previousTarget = beforeCraft.inventory.get(targetID) ?? 0;
    const activation = TankPacket.from({ type: 10, info: sourceID }).parse();
    craftMark = c.received.length;
    c.send(activation);
    c.send(activation);
    const crafted = inventoryEntries(await c.waitInventory(craftMark));
    assert.equal(crafted.get(sourceID) ?? 0, 200 - sourceAmount);
    assert.equal(crafted.get(targetID), previousTarget + 1);
    await c.waitVariant("OnConsoleMessage", craftMark, (values) => values[1].includes(`Converted ${sourceAmount} ${itemLookup.byID.get(sourceID).name}`));
    if (equip) {
      await c.waitVariant("OnSetClothing", craftMark, (values) => values.slice(1, 4).flat().includes(targetID));
      const slot = clothingSlotForItem(itemLookup.byID.get(targetID));
      assert.deepEqual(freshStore().loadPlayerState().clothing, { ...beforeCraft.clothing, [slot]: targetID });
    } else assert.deepEqual(freshStore().loadPlayerState().clothing, beforeCraft.clothing);
    await syncActions();
    assert.equal(freshStore().loadPlayerState().inventory.get(sourceID) ?? 0, 200 - sourceAmount, "duplicate activation cannot craft a second batch");
    assert.equal(freshStore().loadPlayerState().inventory.get(targetID), previousTarget + 1);
    craftedCounts.set(sourceID, 200 - sourceAmount);
    craftedCounts.set(targetID, previousTarget + 1);
  }
  let craftMark = c.received.length;
  c.chat("/item 1998 200");
  assert.equal(inventoryEntries(await c.waitInventory(craftMark)).get(1998), 200);
  const fullCraft = freshStore().loadPlayerState();
  craftMark = c.received.length;
  c.send(TankPacket.from({ type: 10, info: 2000 }));
  await c.waitVariant("OnConsoleMessage", craftMark, (values) => values[1].includes("does not fit"));
  assert.deepEqual(freshStore().loadPlayerState(), fullCraft);
  craftMark = c.received.length;
  c.chat(`/item 1998 ${craftedCounts.get(1998)}`);
  await c.waitInventory(craftMark);
  const craftedPlayer = freshStore().loadPlayerState();
  assert.equal(craftedPlayer.clothing.hand, 1190);
  assert.equal(craftedPlayer.clothing.back, 3120);
  assert.equal(craftedPlayer.gems, 50);
  assert.equal(craftedPlayer.firesExtinguished, 101);
  assert.deepEqual(craftedPlayer.profile, savedProfile);
  assert.deepEqual(freshStore().loadTitlePreferences(), allTitlesSaved);
  await stopServer();
  c = await connect();
  const craftedReload = inventoryEntries(await c.waitInventory(0));
  for (const [id, count] of craftedCounts) assert.equal(craftedReload.get(id) ?? 0, count);
  assert.deepEqual(freshStore().loadPlayerState(), craftedPlayer);
  const craftedAppearance = variantValues(await c.waitVariant("OnSetClothing"));
  assert.ok(craftedAppearance.slice(1, 4).flat().includes(1190));
  assert.ok(craftedAppearance.slice(1, 4).flat().includes(3120));
  const craftedInfo = await playerInfo();
  assert.match(craftedInfo, /Hand: Black Cat Leash/);
  assert.match(craftedInfo, /Back: Teeny Devil Wings/);
  assert.match(craftedInfo, /Gems: 50/);
  assert.deepEqual(freshStore().loadPlayerState(), craftedPlayer);
  checks.push("twenty-eight inventory crafting recipes consume exact batches, reject repeated activation/full results, auto-equip five crafted wearables and preserve inventory/equipment/profile through restart");
  await stopServer();
  const gemStore = freshStore();
  const gemWorld = gemStore.loadWorld("HEADLESS");
  Object.assign(gemWorld.tileAt(36, 2), { fg: 340, bg: 0, flags: 0 });
  delete gemWorld.tileAt(36, 2).extra;
  Object.assign(gemWorld.tileAt(37, 2), { fg: 341, bg: 0, flags: 0, extra: { kind: "seed", placedAtMs: Date.now() - 1_000_000_000, fruitCount: 2, willSpawnSeed: true } });
  Object.assign(gemWorld.tileAt(38, 2), { fg: 341, bg: 0, flags: 0, extra: { kind: "seed", placedAtMs: Date.now() - 1_000_000_000, fruitCount: 2, willSpawnSeed: true } });
  const oldGems = [];
  for (let index = 0; index < 8; index += 1) {
    const dropped = stageCreativeDroppedObject(gemWorld, itemLookup.byID.get(112), 1, { x: 36 * 32 + 8, y: 72 });
    gemWorld.droppedObjects = dropped.droppedObjects;
    gemWorld.lastDroppedObjectUID = dropped.lastDroppedObjectUID;
    oldGems.push(dropped.object);
  }
  gemStore.saveWorld(gemWorld);
  // Override entropy only in this throwaway child, without a production test
  // endpoint: 0.99 selects the gem branch and a 20-gem rarity-87 reward.
  const randomModule = join(root, "gem-entropy.mjs");
  writeFileSync(randomModule, "Math.random = () => 0.99;\n");
  c = await connect({ randomModule });
  c.send(TankPacket.from({ type: 0, xPos: 37 * 32, yPos: 32 }));
  let gemLootMark = c.received.length;
  c.tile(18, 36, 2);
  await c.waitTile(gemLootMark, 36, 2);
  for (const [index, value] of [10, 10, 5, 1, 1, 1].entries()) {
    const update = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(8) === -3 && packet.readInt32LE(12) === oldGems[index].uid, "block gem redistribution", gemLootMark);
    assert.equal(update.readFloatLE(20), value);
    assert.equal(update.readInt32LE(24), 112);
    assert.equal(update.readFloatLE(28), oldGems[index].x);
  }
  for (const object of oldGems.slice(6)) await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(8) === 0 && packet.readInt32LE(24) === object.uid, "excess gem object removed", gemLootMark);
  gemLootMark = c.received.length;
  c.tile(18, 37, 2);
  await c.waitTile(gemLootMark, 37, 2);
  await c.waitVariant("OnConsoleMessage", gemLootMark, (values) => values[1].includes("20 Gems"));
  gemLootMark = c.received.length;
  c.chat("/item 8908 1");
  await c.waitInventory(gemLootMark);
  gemLootMark = c.received.length;
  c.send(TankPacket.from({ type: 10, info: 8908 }));
  await c.waitVariant("OnSetClothing", gemLootMark, (values) => values.slice(1, 4).flat().includes(8908));
  const basketInventory = freshStore().loadPlayerState().inventory;
  gemLootMark = c.received.length;
  c.tile(18, 38, 2);
  await c.waitTile(gemLootMark, 38, 2);
  const basketMessage = variantValues(await c.waitVariant("OnConsoleMessage", gemLootMark, (values) => values[1].includes("Mature tree harvested") && values[1].includes("Tea Basket")))[1];
  assert.match(basketMessage, /put 2 Chandelier and 1 Chandelier Seed directly into the local backpack/);
  assert.match(basketMessage, /dropped 20 Gems into the local world/);
  const basketCollected = inventoryEntries(await c.waitInventory(gemLootMark));
  assert.equal(basketCollected.get(340), (basketInventory.get(340) ?? 0) + 2);
  assert.equal(basketCollected.get(341), (basketInventory.get(341) ?? 0) + 1);
  const generatedGemWorld = freshStore().loadWorld("HEADLESS");
  const generatedGems = generatedGemWorld.droppedObjects.filter((object) => object.itemID === 112 && [36, 37, 38].includes(Math.floor((object.x + 8) / 32)) && Math.floor((object.y + 8) / 32) === 2);
  assert.equal(generatedGems.reduce((sum, object) => sum + object.count, 0), 68);
  assert.equal(generatedGems.filter((object) => Math.floor((object.x + 8) / 32) === 37).length, 2);
  assert.equal(generatedGemWorld.tileAt(36, 2).fg, 0);
  assert.equal(generatedGemWorld.tileAt(37, 2).fg, 0);
  assert.equal(generatedGemWorld.tileAt(38, 2).fg, 0);
  c.tile(18, 36, 2);
  c.tile(18, 37, 2);
  c.tile(18, 38, 2);
  await syncActions();
  assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects, generatedGemWorld.droppedObjects, "repeated empty punches cannot reroll rewards");
  await stopServer();
  c = await connect();
  assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects, generatedGemWorld.droppedObjects);
  for (const object of generatedGems) {
    c.send(TankPacket.from({ type: 0, state: 0, xPos: object.x, yPos: object.y }));
    gemLootMark = c.received.length;
    c.send(TankPacket.from({ type: 11, state: 0, info: object.uid, xPos: object.x, yPos: object.y, xPunch: droppedObjectPickupToken(object.x, object.y) }));
    await c.waitVariant("OnSetBux", gemLootMark);
  }
  assert.equal(freshStore().loadPlayerState().gems, 118);
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some((object) => generatedGems.some(({ uid }) => uid === object.uid)), false);
  checks.push("block and mature-tree gem rolls generate exact denomination values, reuse/remove old gem objects, preserve Tea Basket fruit/seed collection and ground-gem feedback, persist with tile removal, reject repeat punches, survive restart and credit the conserved value on collection");
  await stopServer();
  const edgeStore = freshStore();
  const edgeSource = edgeStore.loadWorld("HEADLESS");
  Object.assign(edgeSource.tileAt(2, 0), { fg: 340, bg: 0, flags: 0 });
  const edgeBreak = stageOrdinaryFistBreak(edgeSource, 2, 0, itemLookup.byID.get(18), itemLookup, { sample: 0.99, gemAmountSample: 0.99, gemPositionSample: () => 0 });
  assert.equal(edgeBreak.changed, true);
  assert.ok(edgeBreak.objects.every(({ y }) => y === -3));
  edgeStore.saveWorld(edgeBreak.afterWorld);
  const edgeEntropyModule = join(root, "edge-entropy.mjs");
  // Only this disposable child uses deterministic inventory-drop scatter.
  writeFileSync(edgeEntropyModule, 'import crypto from "node:crypto"; import { syncBuiltinESMExports } from "node:module"; crypto.randomInt = (min, max) => min <= 0 && max > 0 ? 0 : min; syncBuiltinESMExports();\n');
  c = await connect({ randomModule: edgeEntropyModule });
  let edgeMark = c.received.length;
  c.chat("/item 2 20");
  await c.waitInventory(edgeMark);
  c.send(TankPacket.from({ type: 0, state: 0x10, xPos: 16, yPos: 0 }));
  await inventoryDialog("drop", 2);
  edgeMark = c.received.length;
  c.send(inventoryResponse("drop", 7));
  assert.equal(inventoryEntries(await c.waitInventory(edgeMark)).get(2), 13);
  const edgeSpawn = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 14 && packet.readInt32LE(8) === -1 && packet.readInt32LE(24) === 2, "left-edge native drop", edgeMark);
  assert.equal(edgeSpawn.readFloatLE(28), -6);
  assert.equal(edgeSpawn.readFloatLE(32), 7);
  const edgeWorld = freshStore().loadWorld("HEADLESS");
  const edgeObjects = edgeWorld.droppedObjects.filter(({ x, y }) => x < 0 || y < 0);
  assert.equal(edgeObjects.length, 3);
  await stopServer();
  c = await connect();
  const edgeMap = await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 4, "edge object map");
  const edgeFooter = serializeDroppedObjectFooter(edgeWorld.droppedObjects, edgeWorld.lastDroppedObjectUID);
  const edgeMapEnd = 60 + edgeMap.readUInt32LE(56);
  assert.deepEqual(edgeMap.subarray(edgeMapEnd - edgeFooter.length, edgeMapEnd), edgeFooter);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").droppedObjects, edgeWorld.droppedObjects);
  for (const object of edgeObjects) {
    const x = Math.max(0, object.x), y = Math.max(0, object.y);
    c.send(TankPacket.from({ type: 0, state: 0, xPos: x, yPos: y }));
    edgeMark = c.received.length;
    c.send(TankPacket.from({ type: 11, state: 0, info: object.uid, xPos: x, yPos: y, xPunch: droppedObjectPickupToken(x, y) }));
    if (object.itemID === 112) await c.waitVariant("OnSetBux", edgeMark);
    else assert.equal(inventoryEntries(await c.waitInventory(edgeMark)).get(2), 20);
  }
  assert.equal(freshStore().loadPlayerState().gems, 138);
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some(({ x, y }) => x < 0 || y < 0), false);
  checks.push("left-edge inventory drops emit native negative sprite origins; top-row gem rewards and edge item drops survive map serialization/restart and collect from in-world avatar positions");
  await stopServer();
  const juiceStore = freshStore();
  const juiceWorld = juiceStore.loadWorld("HEADLESS");
  for (const x of [30, 31, 32]) {
    Object.assign(juiceWorld.tileAt(x, 0), { fg: 340, bg: 0, flags: 0 });
    delete juiceWorld.tileAt(x, 0).extra;
  }
  juiceStore.saveWorld(juiceWorld);
  const juiceEntropyModule = join(root, "juice-entropy.mjs");
  // First block gets a 20-gem base reward and a successful doubling roll;
  // subsequent samples are 0.99. Production has no deterministic test mode.
  writeFileSync(juiceEntropyModule, "const samples = [0.99, 0.99, 0.99, 0.99, 0.99, 0]; Math.random = () => samples.shift() ?? 0.99;\n");
  c = await connect({ randomModule: juiceEntropyModule });
  let juiceMark = c.received.length;
  c.chat("/item 4348 1");
  await c.waitInventory(juiceMark);
  const juiceStartedAt = Date.now();
  juiceMark = c.received.length;
  c.send(TankPacket.from({ type: 10, info: 4348 }));
  assert.equal(inventoryEntries(await c.waitInventory(juiceMark)).has(4348), false);
  await c.waitVariant("OnConsoleMessage", juiceMark, (values) => values[1].includes("a 10% chance of double block gems for 30 minutes"));
  const juiceEffect = freshStore().loadTemporaryEffects().get("doubleBlockGems");
  assert.ok(juiceEffect.expiresAt >= juiceStartedAt + 1_800_000 && juiceEffect.expiresAt <= Date.now() + 1_800_000);
  assert.match(await playerInfo(), /10% chance of double block gems - Gemmin' Juice/);
  await stopServer();
  c = await connect({ randomModule: juiceEntropyModule });
  assert.deepEqual(freshStore().loadTemporaryEffects().get("doubleBlockGems"), juiceEffect);
  c.send(TankPacket.from({ type: 10, info: 4348 }));
  await syncActions();
  assert.deepEqual(freshStore().loadTemporaryEffects().get("doubleBlockGems"), juiceEffect, "an exhausted stack cannot refresh the effect");
  const juiceGemsAt = (x) => freshStore().loadWorld("HEADLESS").droppedObjects.filter((object) => object.itemID === 112 && Math.floor((object.x + 8) / 32) === x && Math.floor((object.y + 8) / 32) === 0);
  c.send(TankPacket.from({ type: 0, xPos: 30 * 32, yPos: 0 }));
  for (const [x, expected] of [[30, 40], [31, 20]]) {
    juiceMark = c.received.length;
    c.tile(18, x, 0);
    await c.waitTile(juiceMark, x, 0);
    assert.equal(juiceGemsAt(x).reduce((sum, object) => sum + object.count, 0), expected);
  }
  await stopServer();
  const expiryStore = freshStore();
  const expiryEffects = expiryStore.loadTemporaryEffects();
  const juiceExpiresAt = Date.now() + 4000;
  expiryEffects.set("doubleBlockGems", { ...juiceEffect, expiresAt: juiceExpiresAt });
  expiryStore.saveTemporaryEffects(expiryEffects);
  c = await connect({ randomModule: juiceEntropyModule });
  await until(() => Date.now() > juiceExpiresAt + 50, "shortened test-only juice deadline", 10_000);
  assert.doesNotMatch(await playerInfo(), /Gemmin' Juice/);
  c.send(TankPacket.from({ type: 0, xPos: 32 * 32, yPos: 0 }));
  juiceMark = c.received.length;
  c.tile(18, 32, 0);
  await c.waitTile(juiceMark, 32, 0);
  assert.equal(juiceGemsAt(32).reduce((sum, object) => sum + object.count, 0), 20, "expired juice cannot double a successful chance roll");
  for (const object of [30, 31, 32].flatMap(juiceGemsAt)) {
    c.send(TankPacket.from({ type: 0, state: 0, xPos: object.x, yPos: object.y }));
    juiceMark = c.received.length;
    c.send(TankPacket.from({ type: 11, state: 0, info: object.uid, xPos: object.x, yPos: object.y, xPunch: droppedObjectPickupToken(object.x, object.y) }));
    await c.waitVariant("OnSetBux", juiceMark);
  }
  assert.equal(freshStore().loadPlayerState().gems, 218);
  checks.push("Gemmin' Juice consumes one item, exposes its exact 30-minute effect, preserves its deadline across restart, rejects empty-stack refresh, doubles only successful 10% block rolls, expires and credits the conserved rewards on collection");
  await stopServer();
  c = await connect();
  async function equipRemovalFixture(id, count) {
    let start = c.received.length;
    c.chat(`/item ${id} ${count}`);
    await c.waitInventory(start);
    start = c.received.length;
    c.send(TankPacket.from({ type: 10, info: id }));
    await c.waitVariant("OnConsoleMessage", start, (values) => values[1].includes("Equipped "));
    await c.waitVariant("OnSetClothing", start, (values) => values.slice(1, 4).flat().includes(id));
  }
  await equipRemovalFixture(156, 2);
  c.send(TankPacket.from({ type: 0, state: 0, xPos: 1100, yPos: 64 }));
  for (const remaining of [1, 0]) {
    assert.match(await inventoryDialog("drop", 156), /last copy will also unequip/);
    const start = c.received.length;
    c.send(inventoryResponse("drop", 1));
    assert.equal(inventoryEntries(await c.waitInventory(start)).get(156) ?? 0, remaining);
    assert.equal(freshStore().loadPlayerState().clothing.back, remaining ? 156 : 0);
    if (!remaining) {
      await c.waitVariant("OnSetClothing", start, (values) => !values.slice(1, 4).flat().includes(156));
      await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 20 && (packet.readUInt32LE(24) & 2) === 0, "double jump removed after last-copy drop", start);
    }
  }
  const droppedWings = freshStore().loadWorld("HEADLESS").droppedObjects.find((object) => object.itemID === 156 && object.count === 2);
  assert.ok(droppedWings);
  await stopServer();
  c = await connect();
  assert.equal(freshStore().loadPlayerState().clothing.back, 0);
  let removalMark = c.received.length;
  c.send(TankPacket.from({ type: 0, state: 0, xPos: droppedWings.x, yPos: droppedWings.y }));
  c.send(TankPacket.from({ type: 11, state: 0, info: droppedWings.uid, xPos: droppedWings.x, yPos: droppedWings.y, xPunch: droppedObjectPickupToken(droppedWings.x, droppedWings.y) }));
  assert.equal(inventoryEntries(await c.waitInventory(removalMark)).get(156), 2);
  assert.equal(freshStore().loadPlayerState().clothing.back, 0, "pickup does not equip clothing automatically");
  await equipRemovalFixture(156, 2);
  for (const remaining of [1, 0]) {
    assert.match(await inventoryDialog("trash", 156), /last copy will also unequip/);
    removalMark = c.received.length;
    c.send(inventoryResponse("trash", 1));
    assert.equal(inventoryEntries(await c.waitInventory(removalMark)).get(156) ?? 0, remaining);
    assert.equal(freshStore().loadPlayerState().clothing.back, remaining ? 156 : 0);
    if (!remaining) await c.waitVariant("OnSetClothing", removalMark, (values) => !values.slice(1, 4).flat().includes(156));
  }
  await equipRemovalFixture(736, 1);
  removalMark = c.received.length;
  c.send(TextPacket.from(2, "action|drop\nitemID|736"));
  await c.waitVariant("OnConsoleMessage", removalMark, (values) => values[1].includes("Untradeable items cannot be dropped"));
  assert.equal(freshStore().loadPlayerState().clothing.back, 736);
  for (const confirm of [false, true]) {
    await inventoryDialog("trash", 736);
    removalMark = c.received.length;
    c.send(inventoryResponse("trash", 1));
    await c.waitVariant("OnDialogRequest", removalMark, (values) => values[1].includes("local_inventory_trash_confirm"));
    assert.equal(freshStore().loadPlayerState().clothing.back, 736);
    removalMark = c.received.length;
    c.send(inventoryResponse("trash_confirm", 1, confirm ? "inventory_trash_final_confirm" : "Cancel"));
    if (confirm) {
      assert.equal(inventoryEntries(await c.waitInventory(removalMark)).has(736), false);
      await c.waitVariant("OnSetClothing", removalMark, (values) => !values.slice(1, 4).flat().includes(736));
    } else {
      await syncActions();
      assert.equal(freshStore().loadPlayerState().inventory.get(736), 1);
      assert.equal(freshStore().loadPlayerState().clothing.back, 736);
    }
  }
  removalMark = c.received.length;
  c.send(inventoryResponse("trash_confirm", 1, "inventory_trash_final_confirm"));
  await c.waitVariant("OnConsoleMessage", removalMark, (values) => values[1].includes("action expired"));
  await stopServer();
  c = await connect();
  const removedClothes = freshStore().loadPlayerState();
  assert.equal(removedClothes.clothing.back, 0);
  assert.equal(removedClothes.inventory.has(156), false);
  assert.equal(removedClothes.inventory.has(736), false);
  assert.equal(removedClothes.gems, 218);
  checks.push("equipped Drop/Trash retain clothing on partial removal, unequip last copies with native appearance/power updates, preserve state across restart, keep pickup unequipped and honor untradeable confirmation/cancel/replay");
  await stopServer();
  const storageFixture = freshStore();
  const storageWorld = storageFixture.loadWorld("HEADLESS");
  const storageLock = worldLockTile(storageWorld)?.tile ?? storageWorld.tileAt(37, 3);
  Object.assign(storageLock, { fg: 242, extra: createWorldLockExtra({ ownerUserID: 2 }) });
  for (const [x, id] of [[38, 6286], [39, 4516]]) {
    Object.assign(storageWorld.tileAt(x, 3), { fg: id, extra: createStorageExtra() });
  }
  const storagePlayer = storageFixture.loadPlayerState();
  storagePlayer.inventory.set(2, 20);
  storagePlayer.inventory.set(736, 1);
  storageFixture.saveWorldAndPlayerState(storageWorld, storagePlayer);
  c = await connect();
  c.send(TankPacket.from({ type: 0, xPos: 38 * 32, yPos: 2 * 32 }));
  let storageMark = c.received.length;
  c.tile(32, 38, 3);
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("Only the World Lock owner"));
  await stopServer();
  const ownerStore = freshStore(), ownerWorld = ownerStore.loadWorld("HEADLESS");
  worldLockTile(ownerWorld).tile.extra.ownerUserID = 1;
  ownerStore.saveWorld(ownerWorld);
  c = await connect();
  async function openStorage(x) {
    c.send(TankPacket.from({ type: 0, xPos: x * 32, yPos: 2 * 32 }));
    const start = c.received.length;
    c.tile(32, x, 3);
    return variantValues(await c.waitVariant("OnDialogRequest", start, (values) => values[1].includes("end_dialog|storage_edit")))[1];
  }
  const storageResponse = (x, action, id, amount) => TextPacket.from(2, `action|dialog_return\ndialog_name|storage_edit\ntilex|${x}|\ntiley|3|\nbuttonClicked|storage_${action}|\nstorage_item_id|${id}|\nstorage_amount|${amount}|`);
  assert.match(await openStorage(38), /Untradeable items cannot be deposited/);
  storageMark = c.received.length;
  c.send(storageResponse(38, "deposit", 736, 1));
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("storage-untradeable-item"));
  assert.equal(freshStore().loadPlayerState().inventory.get(736), 1);
  await openStorage(38);
  storageMark = c.received.length;
  c.send(storageResponse(38, "deposit", 2, 7));
  assert.equal(inventoryEntries(await c.waitInventory(storageMark)).get(2), 13);
  await c.waitVariant("OnDialogRequest", storageMark, (values) => values[1].includes("|frame|2|7|"));
  storageMark = c.received.length;
  c.send(storageResponse(38, "withdraw", 2, 3));
  assert.equal(inventoryEntries(await c.waitInventory(storageMark)).get(2), 16);
  await c.waitVariant("OnDialogRequest", storageMark, (values) => values[1].includes("|frame|2|4|"));
  storageMark = c.received.length;
  c.send(storageResponse(38, "withdraw", 2, 7));
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("storage-missing-item"));
  storageMark = c.received.length;
  c.send(storageResponse(38, "withdraw", 2, 3));
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("editor expired"));
  assert.match(await openStorage(39), /Only untradeable items can be stored/);
  storageMark = c.received.length;
  c.send(storageResponse(39, "deposit", 736, 1));
  assert.equal(inventoryEntries(await c.waitInventory(storageMark)).has(736), false);
  await stopServer();
  c = await connect();
  assert.match(await openStorage(38), /\|frame\|2\|4\|/);
  assert.equal(freshStore().loadPlayerState().inventory.get(2), 16);
  assert.match(await openStorage(39), /\|frame\|736\|1\|/);
  storageMark = c.received.length;
  c.send(storageResponse(39, "withdraw", 736, 1));
  assert.equal(inventoryEntries(await c.waitInventory(storageMark)).get(736), 1);
  assert.equal(freshStore().loadPlayerState().gems, 218);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(39, 3).extra.contents, []);
  checks.push("storage enforces World Lock ownership and untradeable deposit rules, refreshes dialog counts after transfers, rejects stale quantities and expired dialogs, and conserves inventory/contents across restart");
  const profileBeforeStorageClothes = freshStore().loadPlayerState().profile;
  await equipRemovalFixture(156, 2);
  for (const remaining of [1, 0]) {
    assert.match(await openStorage(38), /last copy of a worn item also unequips/);
    storageMark = c.received.length;
    c.send(storageResponse(38, "deposit", 156, 1));
    assert.equal(inventoryEntries(await c.waitInventory(storageMark)).get(156) ?? 0, remaining);
    assert.equal(freshStore().loadPlayerState().clothing.back, remaining ? 156 : 0);
    if (!remaining) {
      await c.waitVariant("OnSetClothing", storageMark, (values) => !values.slice(1, 4).flat().includes(156));
      await c.waitPacket((packet) => packet.readUInt32LE(0) === 4 && packet[4] === 20 && (packet.readUInt32LE(24) & 2) === 0, "double jump removed after last-copy storage deposit", storageMark);
      await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("last copy was unequipped"));
    }
  }
  await equipRemovalFixture(736, 1);
  await openStorage(38);
  storageMark = c.received.length;
  c.send(storageResponse(38, "deposit", 736, 1));
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("storage-untradeable-item"));
  assert.equal(freshStore().loadPlayerState().clothing.back, 736);
  await openStorage(39);
  storageMark = c.received.length;
  c.send(storageResponse(39, "deposit", 736, 1));
  assert.equal(inventoryEntries(await c.waitInventory(storageMark)).has(736), false);
  await c.waitVariant("OnSetClothing", storageMark, (values) => !values.slice(1, 4).flat().includes(736));
  await stopServer();
  c = await connect();
  assert.equal(freshStore().loadPlayerState().clothing.back, 0);
  for (const [x, id, count] of [[38, 156, 2], [39, 736, 1]]) {
    await openStorage(x);
    storageMark = c.received.length;
    c.send(storageResponse(x, "withdraw", id, count));
    assert.equal(inventoryEntries(await c.waitInventory(storageMark)).get(id), count);
    assert.equal(freshStore().loadPlayerState().clothing.back, 0);
  }
  assert.deepEqual(freshStore().loadPlayerState().profile, profileBeforeStorageClothes);
  assert.equal(freshStore().loadPlayerState().gems, 218);
  checks.push("storage of worn clothing keeps partial stacks equipped, unequips last copies with native appearance/power updates, preserves rejected untradeables, commits Untrade-a-Box equipment removal across restart, and does not auto-equip withdrawals");
  const protectedLock = worldLockTile(freshStore().loadWorld("HEADLESS"));
  assert.ok(protectedLock);
  const beforeProtectedWorld = freshStore().loadWorld("HEADLESS").toJSON();
  c.send(TankPacket.from({ type: 0, xPos: protectedLock.x * 32, yPos: Math.max(0, protectedLock.y - 1) * 32 }));
  storageMark = c.received.length;
  c.tile(18, protectedLock.x, protectedLock.y);
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("Remove every Untrade-a-Box"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), beforeProtectedWorld);
  for (const command of [
    `/place 2 ${protectedLock.x} ${protectedLock.y}`,
    `/fill 2 ${protectedLock.x} ${protectedLock.y} ${protectedLock.x} ${protectedLock.y}`,
    `/clear ${protectedLock.x} ${protectedLock.y} ${protectedLock.x} ${protectedLock.y}`,
  ]) {
    storageMark = c.received.length;
    c.chat(command);
    await c.waitVariant("OnConsoleMessage", storageMark, (values) => /Untrade-a-Box|untrade-a-box-lock-protected/.test(values[1]));
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(), beforeProtectedWorld);
  }
  storageMark = c.received.length;
  c.chat("/place 2 38 3");
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("Withdraw every stored item"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(38, 3).extra.contents, [{ itemID: 2, amount: 4 }]);
  // Save an undo while contents are unchanged, withdraw, then attempt to
  // replay the old contents through undo. Only the withdrawal may take effect.
  storageMark = c.received.length;
  c.chat("/fill 14 38 3 38 3");
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("Filled 1 changed tiles"));
  await openStorage(38);
  storageMark = c.received.length;
  c.send(storageResponse(38, "withdraw", 2, 4));
  assert.equal(inventoryEntries(await c.waitInventory(storageMark)).get(2), 20);
  storageMark = c.received.length;
  c.chat("/undo");
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("undo would change stored items"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(38, 3).extra.contents, []);
  assert.equal(freshStore().loadPlayerState().inventory.get(2), 20);
  await stopServer();
  c = await connect();
  c.send(TankPacket.from({ type: 0, xPos: protectedLock.x * 32, yPos: Math.max(0, protectedLock.y - 1) * 32 }));
  storageMark = c.received.length;
  c.tile(18, protectedLock.x, protectedLock.y);
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("Remove every Untrade-a-Box"));
  c.send(TankPacket.from({ type: 0, xPos: 39 * 32, yPos: 2 * 32 }));
  storageMark = c.received.length;
  c.tile(18, 39, 3);
  await c.waitTile(storageMark, 39, 3);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(39, 3).fg, 0);
  c.send(TankPacket.from({ type: 0, xPos: protectedLock.x * 32, yPos: Math.max(0, protectedLock.y - 1) * 32 }));
  storageMark = c.received.length;
  c.tile(18, protectedLock.x, protectedLock.y);
  await c.waitTile(storageMark, protectedLock.x, protectedLock.y);
  assert.equal(worldLockTile(freshStore().loadWorld("HEADLESS")), null);
  checks.push("empty Untrade-a-Box protects World Lock removal across restart and native punch/place/fill/clear; storage replacement and stale-content undo are rejected; removing the final box releases the lock");
  await stopServer();
  const capacityStore = freshStore(), capacityWorld = capacityStore.loadWorld("HEADLESS");
  Object.assign(capacityWorld.tileAt(37, 3), { fg: 242, bg: 0, parent: 0, flags: 0, extra: createWorldLockExtra() });
  for (const [x, id, capacity] of [[34, 6286, 20], [35, 6288, 40], [36, 6290, 90]]) {
    Object.assign(capacityWorld.tileAt(x, 3), { fg: id, bg: 0, parent: 0, flags: 0,
      extra: createStorageExtra({ contents: Array.from({ length: capacity - 1 }, () => ({ itemID: 2, amount: 200 })) }),
    });
  }
  Object.assign(capacityWorld.tileAt(39, 3), { fg: 4516, bg: 0, parent: 0, flags: 0, extra: createStorageExtra({ contents: [{ itemID: 2, amount: 7 }] }) });
  capacityStore.saveWorld(capacityWorld);
  c = await connect();
  for (const [x, capacity] of [[34, 20], [35, 40], [36, 90]]) {
    storageMark = c.received.length;
    c.chat("/item 2 200");
    await c.waitInventory(storageMark);
    assert.match(await openStorage(x), new RegExp(`${capacity - 1}/${capacity} stacks used`));
    storageMark = c.received.length;
    c.send(storageResponse(x, "deposit", 2, 200));
    assert.equal(inventoryEntries(await c.waitInventory(storageMark)).has(2), false);
    await c.waitVariant("OnDialogRequest", storageMark, (values) => values[1].includes(`${capacity}/${capacity} stacks used`));
    storageMark = c.received.length;
    c.chat("/item 2 1");
    await c.waitInventory(storageMark);
    storageMark = c.received.length;
    c.send(storageResponse(x, "deposit", 2, 1));
    await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("storage-slots-full"));
    await openStorage(x);
    storageMark = c.received.length;
    c.send(storageResponse(x, "withdraw", 2, 199));
    assert.equal(inventoryEntries(await c.waitInventory(storageMark)).get(2), 200);
    storageMark = c.received.length;
    c.chat("/item 2 10");
    await c.waitInventory(storageMark);
    storageMark = c.received.length;
    c.send(storageResponse(x, "deposit", 2, 10));
    assert.equal(inventoryEntries(await c.waitInventory(storageMark)).has(2), false);
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(x, 3).extra.contents.length, capacity);
    storageMark = c.received.length;
    c.send(storageResponse(x, "withdraw", 2, 11));
    assert.equal(inventoryEntries(await c.waitInventory(storageMark)).get(2), 11);
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(x, 3).extra.contents.length, capacity - 1);
  }
  await openStorage(39);
  storageMark = c.received.length;
  c.send(storageResponse(39, "deposit", 2, 1));
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("storage-tradeable-item"));
  await openStorage(39);
  storageMark = c.received.length;
  c.send(storageResponse(39, "withdraw", 2, 7));
  assert.equal(inventoryEntries(await c.waitInventory(storageMark)).get(2), 18);
  storageMark = c.received.length;
  c.chat("/item 3000 12");
  await c.waitInventory(storageMark);
  await openStorage(34);
  storageMark = c.received.length;
  c.send(storageResponse(34, "deposit", 3000, 12));
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("storage-live-fish"));
  assert.equal(freshStore().loadPlayerState().inventory.get(3000), 12);
  await stopServer();
  c = await connect();
  for (const [x, capacity] of [[34, 20], [35, 40], [36, 90]]) {
    assert.match(await openStorage(x), new RegExp(`${capacity - 1}/${capacity} stacks used`));
    const contents = freshStore().loadWorld("HEADLESS").tileAt(x, 3).extra.contents;
    assert.equal(contents.length, capacity - 1);
    assert.equal(contents.reduce((n, entry) => n + entry.amount, 0), (capacity - 1) * 200);
  }
  checks.push("storage capacities are 20/40/90 stacks, repeated item stacks survive restart, full boxes can top up partial stacks, withdrawals release slots, Untrade-a-Box rejects tradeable deposits while releasing old contents, and live fish deposits preserve backpack weight");
  const storageUIResponse = (x, dialogName, values) => TextPacket.from(2, `action|dialog_return\ndialog_name|${dialogName}\ntilex|${x}|\ntiley|3|\n${values}`);
  const pickerMenu = await openStorage(34);
  assert.match(pickerMenu, /add_item_picker\|storage_pick\|/);
  assert.doesNotMatch(pickerMenu, /add_text_input\|storage_item_id/);
  storageMark = c.received.length;
  c.send(storageUIResponse(34, "storage_edit", "buttonClicked|storage_stack_1|"));
  const chosenStackDialog = variantValues(await c.waitVariant("OnDialogRequest", storageMark, (values) => values[1].includes("end_dialog|storage_quantity")))[1];
  assert.match(chosenStackDialog, /In this stored stack: 200/);
  const beforeSelectedWithdrawal = freshStore().loadPlayerState().inventory.get(2);
  storageMark = c.received.length;
  c.send(storageUIResponse(34, "storage_quantity", "buttonClicked|storage_withdraw|\nstorage_amount|5|\nstorage_item_id|736|\nstorage_stack_index|0|"));
  assert.equal(inventoryEntries(await c.waitInventory(storageMark)).get(2), beforeSelectedWithdrawal + 5);
  const selectedStacks = freshStore().loadWorld("HEADLESS").tileAt(34, 3).extra.contents;
  assert.equal(selectedStacks[0].amount, 200);
  assert.equal(selectedStacks[1].amount, 195);
  for (const confirmed of [false, true]) {
    await openStorage(34);
    storageMark = c.received.length;
    c.send(storageUIResponse(34, "storage_edit", "storage_pick|156|"));
    await c.waitVariant("OnDialogRequest", storageMark, (values) => values[1].includes("end_dialog|storage_quantity") && values[1].includes("Fairy Wings"));
    storageMark = c.received.length;
    const response = storageUIResponse(34, "storage_quantity", `buttonClicked|${confirmed ? "storage_deposit" : "Cancel"}|\nstorage_amount|1|\nstorage_item_id|2|`);
    c.send(response);
    if (confirmed) {
      assert.equal(inventoryEntries(await c.waitInventory(storageMark)).get(156), 1);
      storageMark = c.received.length;
      c.send(response);
      await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("editor expired"));
      assert.equal(freshStore().loadPlayerState().inventory.get(156), 1);
    } else {
      await syncActions();
      assert.equal(freshStore().loadPlayerState().inventory.get(156), 2);
    }
  }
  await openStorage(34);
  storageMark = c.received.length;
  c.send(storageUIResponse(34, "storage_edit", "buttonClicked|storage_stack_1|"));
  await c.waitVariant("OnDialogRequest", storageMark, (values) => values[1].includes("end_dialog|storage_quantity"));
  await openStorage(35);
  storageMark = c.received.length;
  c.send(storageUIResponse(34, "storage_quantity", "buttonClicked|storage_withdraw|\nstorage_amount|5|"));
  await c.waitVariant("OnConsoleMessage", storageMark, (values) => values[1].includes("editor expired"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(34, 3).extra.contents[1].amount, 195);
  checks.push("storage UI uses native backpack picker and stack icons, confirms quantities against the selected item/stack, ignores forged target fields, preserves Cancel, rejects confirmation replay and expires selection when another box opens");
  await stopServer();
  const activationStore = freshStore(), activationPlayer = activationStore.loadPlayerState();
  for (const id of [4746, 4748, 4750]) activationPlayer.inventory.delete(id);
  activationPlayer.inventory.set(4746, 2);
  activationPlayer.clothing.hat = 0;
  activationStore.savePlayerState(activationPlayer.inventory, activationPlayer.clothing, activationPlayer.controls, activationPlayer.respawn, activationPlayer.profile, activationPlayer.gems);
  c = await connect();
  for (const [sourceID, targetID] of [[4746, 4748], [4748, 4750], [4750, 4746]]) {
    let activationMark = c.received.length;
    c.send(TankPacket.from({ type: 10, info: sourceID }));
    await c.waitVariant("OnSetClothing", activationMark, (values) => values.slice(1, 4).flat().includes(sourceID));
    assert.equal(freshStore().loadPlayerState().inventory.get(sourceID), 2);
    activationMark = c.received.length;
    c.send(TankPacket.from({ type: 10, info: sourceID }));
    const inventory = inventoryEntries(await c.waitInventory(activationMark));
    assert.equal(inventory.has(sourceID), false);
    assert.equal(inventory.get(targetID), 2);
    await c.waitVariant("OnConsoleMessage", activationMark, (values) => values[1].includes("transformed 2 into"));
    assert.equal(freshStore().loadPlayerState().clothing.hat, 0);
  }
  let activationMark = c.received.length;
  c.send(TankPacket.from({ type: 10, info: 4746 }));
  await c.waitVariant("OnSetClothing", activationMark, (values) => values.slice(1, 4).flat().includes(4746));
  activationMark = c.received.length;
  c.chat("/item 4748 199");
  await c.waitInventory(activationMark);
  activationMark = c.received.length;
  c.send(TankPacket.from({ type: 10, info: 4746 }));
  await c.waitVariant("OnConsoleMessage", activationMark, (values) => values[1].includes("transformed stack does not fit"));
  assert.equal(freshStore().loadPlayerState().clothing.hat, 4746);
  assert.equal(freshStore().loadPlayerState().inventory.get(4746), 2);
  activationMark = c.received.length;
  c.chat("/item 4748 198");
  await c.waitInventory(activationMark);
  activationMark = c.received.length;
  c.send(TankPacket.from({ type: 10, info: 4746 }));
  assert.equal(inventoryEntries(await c.waitInventory(activationMark)).get(4748), 200);
  await stopServer();
  c = await connect();
  const transformedPlayer = freshStore().loadPlayerState();
  assert.equal(transformedPlayer.clothing.hat, 0);
  assert.equal(transformedPlayer.inventory.has(4746), false);
  assert.equal(transformedPlayer.inventory.get(4748), 200);
  assert.equal(transformedPlayer.gems, activationPlayer.gems);
  assert.deepEqual(transformedPlayer.profile, activationPlayer.profile);
  checks.push("inventory double-click activation equips Diamond Horn forms, cycles their whole stacks on explicit unequip, retains equipment when the transformed stack cannot fit, and persists merged output across restart");
  await stopServer();
  const radioactiveStore = freshStore(), radioactivePlayer = radioactiveStore.loadPlayerState();
  radioactivePlayer.inventory.delete(5526);
  for (const {sourceID, sourceAmount} of RADIOACTIVE_BIT_RECIPES) radioactivePlayer.inventory.set(sourceID, sourceAmount);
  for (const [slot, id] of Object.entries(HAZMAT_CRAFTING_OUTFIT)) {
    radioactivePlayer.inventory.set(id, 1);
    radioactivePlayer.clothing[slot] = 0;
  }
  radioactiveStore.savePlayerState(radioactivePlayer.inventory, radioactivePlayer.clothing, radioactivePlayer.controls, radioactivePlayer.respawn, radioactivePlayer.profile, radioactivePlayer.gems);
  c = await connect();
  const assertRadioactiveRejection = async () => {
    const before = freshStore().loadPlayerState();
    for (const {sourceID} of RADIOACTIVE_BIT_RECIPES) {
      const mark = c.received.length;
      c.send(TankPacket.from({type: 10, info: sourceID}));
      await c.waitVariant("OnConsoleMessage", mark, values => values[1].includes("Wear the Hazmat Helmet"));
      assert.deepEqual(freshStore().loadPlayerState(), before);
    }
  };
  await assertRadioactiveRejection();
  for (const id of Object.values(HAZMAT_CRAFTING_OUTFIT)) {
    const mark = c.received.length;
    c.send(TankPacket.from({type: 10, info: id}));
    await c.waitVariant("OnSetClothing", mark, values => values.slice(1, 4).flat().includes(id));
  }
  // Every single missing piece must prevent the conversion, even with all four
  // still in the backpack. Restore each piece through normal activation.
  for (const [slot, id] of Object.entries(HAZMAT_CRAFTING_OUTFIT)) {
    let mark = c.received.length;
    c.send(TankPacket.from({type: 10, info: id}));
    await c.waitInventory(mark);
    assert.equal(freshStore().loadPlayerState().clothing[slot], 0);
    await assertRadioactiveRejection();
    mark = c.received.length;
    c.send(TankPacket.from({type: 10, info: id}));
    await c.waitVariant("OnSetClothing", mark, values => values.slice(1, 4).flat().includes(id));
  }
  let radioactiveCount = 0;
  for (const {sourceID} of RADIOACTIVE_BIT_RECIPES) {
    const mark = c.received.length;
    c.send(TankPacket.from({type: 10, info: sourceID}));
    const inventory = inventoryEntries(await c.waitInventory(mark));
    assert.equal(inventory.has(sourceID), false);
    assert.equal(inventory.get(5526), ++radioactiveCount);
  }
  const radioactiveSaved = freshStore().loadPlayerState();
  for (const [slot, id] of Object.entries(HAZMAT_CRAFTING_OUTFIT)) {
    assert.equal(radioactiveSaved.clothing[slot], id);
    assert.equal(radioactiveSaved.inventory.get(id), 1);
  }
  assert.equal(radioactiveSaved.gems, radioactivePlayer.gems);
  assert.deepEqual(radioactiveSaved.profile, radioactivePlayer.profile);
  await stopServer();
  c = await connect();
  assert.equal(inventoryEntries(await c.waitInventory(0)).get(5526), 3);
  assert.deepEqual(freshStore().loadPlayerState(), radioactiveSaved);
  checks.push("all three radioactive-bit batches require the complete worn Hazmat outfit, reject each missing piece without consuming items, retain all equipment, and persist their lure output across restart");
  await stopServer();
  const smithStore = freshStore(), smithPlayer = smithStore.loadPlayerState(), smithWorld = smithStore.loadWorld("HEADLESS");
  for (const [id, count] of [[3174,1],[3178,1],[3180,15],[3612,100],[4542,100],[4334,100],[3762,100],[6838,100],[3420,100],[11656,100],[6330,100],[3302,100],[3186,100],[4172,100],[5282,100],[4178,100],[3242,100],[3194,1],[3176,1],[3196,165]]) smithPlayer.inventory.set(id,count);
  for (const id of [3190,4174,5284,4180,3244,3210,6332,3304,11658,3744,6844,3422,3614,3690,3692,4538,4544,4336]) smithPlayer.inventory.delete(id);
  smithPlayer.clothing.hand=0; smithPlayer.clothing.chest=0;
  for (const x of [35,36]) {Object.assign(smithWorld.tileAt(x,4),{fg:0,bg:0,flags:0});delete smithWorld.tileAt(x,4).extra;}
  smithStore.saveWorldAndPlayerState(smithWorld,smithPlayer);
  c=await connect();
  c.send(TankPacket.from({type:0,xPos:35*32,yPos:3*32}));
  let smithMark=c.received.length;
  c.tile(3194,36,4);
  const coldForge=await c.waitTile(smithMark,36,4);
  assert.equal(coldForge[68],27);assert.equal(coldForge.readUInt32LE(69),0);
  smithMark=c.received.length;c.tile(3176,35,4);await c.waitTile(smithMark,35,4);
  smithMark=c.received.length;c.tile(3186,35,4);
  await c.waitVariant("OnConsoleMessage",smithMark,values=>values[1].includes("Wear the Ring Of Smithing"));
  assert.equal(freshStore().loadPlayerState().inventory.get(3186),100);
  for(const id of [3174,3178]) {
    smithMark=c.received.length;c.send(TankPacket.from({type:10,info:id}));
    await c.waitVariant("OnSetClothing",smithMark,values=>values.slice(1,4).flat().includes(id));
  }
  smithMark=c.received.length;c.tile(3186,35,4);
  await c.waitVariant("OnConsoleMessage",smithMark,values=>values[1].includes("at least 1,000"));
  let fuelRemaining=165;
  for(const [sourceID,targetID] of [[3186,3190],[4172,4174],[5282,5284],[4178,4180],[3242,3244],[6330,6332],[3302,3304],[3762,3744],[6838,6844],[3420,3422],[3612,3614],[3612,3692],[4542,4544],[4334,4336],[11656,11658]]) {
    for(let i=0;i<11;i++) {
      smithMark=c.received.length;c.tile(3196,36,4);
      assert.equal(inventoryEntries(await c.waitInventory(smithMark)).get(3196)??0,--fuelRemaining);
      const heated=await c.waitTile(smithMark,36,4);assert.equal(heated[68],27);
      assert.ok(heated.readUInt32LE(69)>0);
    }
    if (targetID===3692) {
      for(const [id,count] of [[3612,100],[3690,1]]) {
        smithMark=c.received.length;c.chat(`/item ${id} ${count}`);await c.waitInventory(smithMark);
      }
    }
    if (sourceID===4542) {
      const withoutDesign=freshStore().loadPlayerState();
      const heatBefore=freshStore().loadWorld("HEADLESS").tileAt(36,4).extra;
      smithMark=c.received.length;c.tile(sourceID,35,4);
      await c.waitVariant("OnConsoleMessage",smithMark,values=>values[1].includes("also needs 1 Bridle Design"));
      assert.deepEqual(freshStore().loadPlayerState(),withoutDesign);
      assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(36,4).extra,heatBefore);
      smithMark=c.received.length;c.chat("/item 4538 1");await c.waitInventory(smithMark);
    }
    if (sourceID===11656) {
      const outsideSeason=freshStore().loadPlayerState(), heatBefore=freshStore().loadWorld("HEADLESS").tileAt(36,4).extra;
      smithMark=c.received.length;c.tile(sourceID,35,4);
      await c.waitVariant("OnConsoleMessage",smithMark,values=>values[1].includes("only be forged during Lunar New Year"));
      assert.deepEqual(freshStore().loadPlayerState(),outsideSeason);
      assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(36,4).extra,heatBefore);
      smithMark=c.received.length;c.chat("/event lunarnewyear start 1");
      await c.waitVariant("OnConsoleMessage",smithMark,values=>values[1].includes("Lunar New Year (scheduled): active"));
      assert.equal(freshStore().loadLocalEvents().events.lunarnewyear.mode,"scheduled");
    }
    if (sourceID===3242) {
      const withoutHeart=freshStore().loadPlayerState();
      const beforeHeat=freshStore().loadWorld("HEADLESS").tileAt(36,4).extra;
      smithMark=c.received.length;c.tile(sourceID,35,4);
      await c.waitVariant("OnConsoleMessage",smithMark,values=>values[1].includes("also needs 1 Icy Heart Of Winter"));
      assert.deepEqual(freshStore().loadPlayerState(),withoutHeart);
      assert.deepEqual(freshStore().loadWorld("HEADLESS").tileAt(36,4).extra,beforeHeat);
      smithMark=c.received.length;c.chat("/item 3210 1");
      assert.equal(inventoryEntries(await c.waitInventory(smithMark)).get(3210),1);
    }
    if (sourceID===3186) {
      smithMark=c.received.length;c.chat("/fill 14 36 4 36 4");
      await c.waitVariant("OnConsoleMessage",smithMark,values=>values[1].includes("Filled 1 changed tiles"));
    }
    smithMark=c.received.length;c.tile(sourceID,35,4);
    const forged=inventoryEntries(await c.waitInventory(smithMark));
    assert.equal(forged.has(sourceID),false);assert.equal(forged.get(targetID),1);
    const resetForge=await c.waitTile(smithMark,36,4);assert.equal(resetForge.readUInt32LE(69),0);
    await c.waitVariant("OnConsoleMessage",smithMark,values=>values[1].includes("One Crystal Smithing Tools used"));
    if (sourceID===3186) {
      smithMark=c.received.length;c.chat("/undo");
      assert.equal((await c.waitTile(smithMark,36,4)).readUInt32LE(69),0,"Undo must not refund spent forge heat");
      assert.equal(freshStore().loadWorld("HEADLESS").tileAt(36,4).bg,0);
    }
  }
  const smithSaved=freshStore().loadPlayerState();
  assert.equal(smithSaved.inventory.has(3180),false);
  assert.equal(smithSaved.inventory.has(3210),false);
  assert.equal(smithSaved.inventory.has(3690),false);
  assert.equal(smithSaved.inventory.has(4538),false);
  for(const id of [3614,3692,4544,4336]) assert.equal(smithSaved.inventory.get(id),1);
  assert.equal(smithSaved.clothing.hand,3174);assert.equal(smithSaved.clothing.chest,3178);
  assert.equal(smithSaved.gems,smithPlayer.gems);assert.deepEqual(smithSaved.profile,smithPlayer.profile);
  const lunarSaved=freshStore().loadLocalEvents().events.lunarnewyear;
  await stopServer();c=await connect();
  await c.waitInventory(0);
  assert.deepEqual(freshStore().loadPlayerState(),smithSaved);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(36,4).extra.temperature,0);
  assert.deepEqual(freshStore().loadLocalEvents().events.lunarnewyear,lunarSaved);
  smithMark=c.received.length;c.chat("/event lunarnewyear stop");
  await c.waitVariant("OnConsoleMessage",smithMark,values=>values[1].includes("Lunar New Year (off): inactive"));
  smithMark=c.received.length;c.chat("/item 11656 100");await c.waitInventory(smithMark);
  const stoppedSeasonPlayer=freshStore().loadPlayerState();
  c.send(TankPacket.from({type:0,xPos:35*32,yPos:3*32}));
  smithMark=c.received.length;c.tile(11656,35,4);
  await c.waitVariant("OnConsoleMessage",smithMark,values=>values[1].includes("only be forged during Lunar New Year"));
  assert.deepEqual(freshStore().loadPlayerState(),stoppedSeasonPlayer);
  checks.push("Lunar New Year start persists its deadline across restart, enables Lucky Golden Crest smithing, and stopping rejects another craft without consuming items");
  checks.push("native Forge placement emits discriminator 27; fuel heats it, smithing rejects missing outfit/cold forge, fifteen recipe outcomes consume 100 ingredients and one tool, Icy Axe also requires and consumes an Icy Heart, reset heat, and persist inventory/outfit across restart");
  await stopServer();
  const heartStore=freshStore(), heartWorld=heartStore.loadWorld("HEADLESS");
  heartWorld.tileAt(33,4).fg=3212;
  heartWorld.tileAt(33,4).extra=null;
  heartStore.saveWorld(heartWorld);
  c=await connect();await c.waitInventory(0);
  let heartMark=c.received.length;
  c.send(TankPacket.from({type:0,state:0,xPos:33*32-20,yPos:4*32}));
  await syncActions();
  assert.equal(freshStore().loadPlayerState().inventory.has(3210),false,"touching the boundary is not overlap");
  heartMark=c.received.length;
  c.send(TankPacket.from({type:0,state:0,xPos:33*32,yPos:4*32}));
  assert.equal(inventoryEntries(await c.waitInventory(heartMark)).get(3210),1);
  await c.waitVariant("OnConsoleMessage",heartMark,values=>values[1].includes("Collected 1 Icy Heart Of Winter"));
  const heartSaved=freshStore().loadPlayerState();
  for(let i=0;i<3;i++) c.send(TankPacket.from({type:0,state:0,xPos:33*32,yPos:4*32}));
  await syncActions();
  assert.deepEqual(freshStore().loadPlayerState(),heartSaved);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(33,4).fg,3212);
  await stopServer();c=await connect();
  assert.equal(inventoryEntries(await c.waitInventory(0)).get(3210),1);
  c.send(TankPacket.from({type:0,state:0,xPos:33*32,yPos:4*32}));
  await syncActions();
  assert.deepEqual(freshStore().loadPlayerState(),heartSaved);
  checks.push("Icy Heart marker grants one persisted heart on avatar overlap, remains in world, and rejects duplicate contact before and after restart");
  await stopServer();
  const candyStore=freshStore(), candyPlayer=candyStore.loadPlayerState();
  candyPlayer.inventory.set(5256,200);candyPlayer.inventory.delete(5234);
  for(const {itemID} of PUMPKIN_CANDY_REQUIREMENTS) candyPlayer.inventory.set(itemID,1);
  candyPlayer.inventory.delete(5224);
  candyStore.savePlayerState(candyPlayer.inventory,candyPlayer.clothing,candyPlayer.controls,candyPlayer.respawn,candyPlayer.profile,candyPlayer.gems);
  c=await connect();await c.waitInventory(0);
  let candyMark=c.received.length;
  c.send(TankPacket.from({type:10,info:5256}));
  await c.waitVariant("OnConsoleMessage",candyMark,values=>values[1].includes("Missing: Neon Voodoo Mask - Pure White"));
  assert.deepEqual(freshStore().loadPlayerState(),candyPlayer);
  candyMark=c.received.length;c.chat("/item 5224 1");await c.waitInventory(candyMark);
  const candyBefore=freshStore().loadPlayerState();
  candyMark=c.received.length;
  c.send(TankPacket.from({type:10,info:5256}));c.send(TankPacket.from({type:10,info:5256}));
  const candyAfter=inventoryEntries(await c.waitInventory(candyMark));
  assert.equal(candyAfter.get(5256),100);assert.equal(candyAfter.get(5234),1);
  await syncActions();
  const candySaved=freshStore().loadPlayerState();
  assert.equal(candySaved.inventory.get(5256),100);assert.equal(candySaved.inventory.get(5234),1);
  for(const {itemID} of PUMPKIN_CANDY_REQUIREMENTS) assert.equal(candySaved.inventory.get(itemID),candyBefore.inventory.get(itemID));
  assert.deepEqual(candySaved.clothing,candyBefore.clothing);assert.deepEqual(candySaved.profile,candyBefore.profile);
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadPlayerState(),candySaved);
  checks.push("Pumpkin Candy requires the complete twelve-item backpack collection, consumes only 100 candy, rejects duplicate activation and preserves the cowl and collection through restart");
  await stopServer();
  const shadowStore=freshStore(), shadowWorld=shadowStore.loadWorld("HEADLESS");
  for(let y=3;y<=5;y++) for(let x=30;x<=32;x++) {Object.assign(shadowWorld.tileAt(x,y),{fg:0,bg:0,flags:0});delete shadowWorld.tileAt(x,y).extra;}
  shadowWorld.tileAt(31,4).fg=5238;shadowStore.saveWorld(shadowWorld);
  c=await connect();await c.waitInventory(0);
  let shadowMark=c.received.length;
  c.send(TankPacket.from({type:0,state:0,xPos:31*32,yPos:4*32}));
  await c.waitVariant("OnKilled",shadowMark);
  await c.waitVariant("OnSetPos",shadowMark);
  shadowMark=c.received.length;c.send(TankPacket.from({type:10,info:5234}));
  await c.waitVariant("OnSetClothing",shadowMark,values=>values.slice(1,4).flat().includes(5234));
  shadowMark=c.received.length;
  c.send(TankPacket.from({type:0,state:0,xPos:31*32,yPos:4*32}));
  await delay(3200);await syncActions();
  assert.equal(c.received.slice(shadowMark).some(packet=>variantValues(packet)?.[0]==="OnKilled"),false);
  shadowMark=c.received.length;c.send(TankPacket.from({type:10,info:5234}));
  await c.waitVariant("OnSetClothing",shadowMark,values=>!values.slice(1,4).flat().includes(5234));
  await c.waitVariant("OnKilled",shadowMark);
  checks.push("Looming Shadows kills a stationary avatar during its delayed danger phase, owned equipped Cowl prevents death, and unequipping restores danger");
  await stopServer();
  const noStackStore=freshStore(), noStackWorld=noStackStore.loadWorld("HEADLESS");
  for (let x=9;x<=11;x++) {Object.assign(noStackWorld.tileAt(x,0),{fg:0,bg:0,flags:0});delete noStackWorld.tileAt(x,0).extra;}
  noStackWorld.droppedObjects=noStackWorld.droppedObjects.filter(o=>Math.floor((o.x+8)/32)!==10 || Math.floor((o.y+8)/32)!==0);
  const noStackSpawn=stageCreativeDroppedObject(noStackWorld,itemLookup.byID.get(2),20,{x:324,y:7,flags:4});
  assert.equal(noStackSpawn.accepted,true);
  noStackWorld.droppedObjects=noStackSpawn.droppedObjects;noStackWorld.lastDroppedObjectUID=noStackSpawn.lastDroppedObjectUID;
  noStackStore.saveWorld(noStackWorld);
  c=await connect({randomModule:edgeEntropyModule});await c.waitInventory(0);
  let noStackMark=c.received.length;c.chat("/item 2 20");await c.waitInventory(noStackMark);
  c.send(TankPacket.from({type:0,state:0,xPos:304,yPos:0}));
  await inventoryDialog("drop",2);
  noStackMark=c.received.length;c.send(inventoryResponse("drop",7));
  assert.equal(inventoryEntries(await c.waitInventory(noStackMark)).get(2),13);
  const separateObjects=freshStore().loadWorld("HEADLESS").droppedObjects.filter(o=>Math.floor((o.x+8)/32)===10 && Math.floor((o.y+8)/32)===0);
  assert.deepEqual(separateObjects.map(o=>[o.count,o.flags]),[[20,4],[7,0]]);
  await stopServer();c=await connect();await c.waitInventory(0);
  const noStackMap=await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===4,"non-stacking object map");
  const noStackSaved=freshStore().loadWorld("HEADLESS");
  const noStackFooter=serializeDroppedObjectFooter(noStackSaved.droppedObjects,noStackSaved.lastDroppedObjectUID);
  const noStackEnd=60+noStackMap.readUInt32LE(56);
  assert.deepEqual(noStackMap.subarray(noStackEnd-noStackFooter.length,noStackEnd),noStackFooter);
  assert.equal(noStackSaved.droppedObjects.find(o=>o.uid===noStackSpawn.object.uid).flags,4);
  c.send(TankPacket.from({type:0,state:0,xPos:324,yPos:7}));
  noStackMark=c.received.length;
  c.send(TankPacket.from({type:11,state:0,info:noStackSpawn.object.uid,xPos:324,yPos:7,xPunch:droppedObjectPickupToken(324,7)}));
  assert.equal(inventoryEntries(await c.waitInventory(noStackMark)).get(2),33);
  assert.equal(freshStore().loadWorld("HEADLESS").droppedObjects.some(o=>o.uid===noStackSpawn.object.uid),false);
  checks.push("non-stacking object flags survive saved-world loading, reject merging with an inventory drop, appear in the native map after restart and permit ordinary collection");
  await stopServer();
  const lootMergeStore=freshStore(), lootMergeWorld=lootMergeStore.loadWorld("HEADLESS");
  Object.assign(lootMergeWorld.tileAt(12,0),{fg:3,bg:0,flags:0,extra:{kind:"seed",placedAtMs:Date.now()-1_000_000,fruitCount:3,willSpawnSeed:true}});
  Object.assign(lootMergeWorld.tileAt(13,0),{fg:2,bg:0,flags:0});delete lootMergeWorld.tileAt(13,0).extra;
  lootMergeWorld.droppedObjects=lootMergeWorld.droppedObjects.filter(o=>Math.floor((o.y+8)/32)!==0 || ![12,13].includes(Math.floor((o.x+8)/32)));
  const lootMergeInputs=[];
  for(const [id,count,x,flags] of [[2,190,12,0],[2,5,12,0],[2,20,12,4],[3,199,12,0],[2,199,13,0]]) {
    const staged=stageCreativeDroppedObject(lootMergeWorld,itemLookup.byID.get(id),count,{x:x*32+8,y:8,flags});
    lootMergeWorld.droppedObjects=staged.droppedObjects;lootMergeWorld.lastDroppedObjectUID=staged.lastDroppedObjectUID;lootMergeInputs.push(staged.object);
  }
  lootMergeStore.saveWorld(lootMergeWorld);
  const lootMergeEntropy=join(root,"loot-merge-entropy.mjs");writeFileSync(lootMergeEntropy,"Math.random = () => 0;\n");
  c=await connect({randomModule:lootMergeEntropy});await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:12*32,yPos:0}));
  let lootMergeMark=c.received.length;c.tile(18,12,0);await c.waitTile(lootMergeMark,12,0);
  for(const [index,count] of [[0,198],[3,200]]) {
    const modified=await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===14 && p.readInt32LE(8)===-3 && p.readInt32LE(12)===lootMergeInputs[index].uid,"merged harvest object",lootMergeMark);
    assert.equal(modified.readFloatLE(20),count);
  }
  await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===14 && p.readInt32LE(8)===0 && p.readInt32LE(24)===lootMergeInputs[1].uid,"absorbed harvest object",lootMergeMark);
  lootMergeMark=c.received.length;c.tile(18,13,0);await c.waitTile(lootMergeMark,13,0);
  const blockMergePacket=await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===14 && p.readInt32LE(8)===-3 && p.readInt32LE(12)===lootMergeInputs[4].uid,"merged block drop",lootMergeMark);
  assert.equal(blockMergePacket.readFloatLE(20),200);
  const mergedLootSaved=freshStore().loadWorld("HEADLESS");
  assert.equal(mergedLootSaved.lastDroppedObjectUID,lootMergeWorld.lastDroppedObjectUID);
  assert.equal(mergedLootSaved.droppedObjects.find(o=>o.uid===lootMergeInputs[2].uid).count,20);
  assert.equal(mergedLootSaved.droppedObjects.some(o=>o.uid===lootMergeInputs[1].uid),false);
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),mergedLootSaved.toJSON());
  const mergedLootMap=await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===4,"merged loot map");
  const mergedLootFooter=serializeDroppedObjectFooter(mergedLootSaved.droppedObjects,mergedLootSaved.lastDroppedObjectUID);
  const mergedLootEnd=60+mergedLootMap.readUInt32LE(56);
  assert.deepEqual(mergedLootMap.subarray(mergedLootEnd-mergedLootFooter.length,mergedLootEnd),mergedLootFooter);
  checks.push("tree and block loot merge into existing stacks, send native modify/delete packets, retain non-stacking objects, allocate no unnecessary UIDs and persist the complete world across restart");
  await stopServer();
  const eggStore=freshStore(), eggWorld=eggStore.loadWorld("HEADLESS");
  Object.assign(eggWorld.tileAt(14,0),{fg:0,bg:0,flags:0});delete eggWorld.tileAt(14,0).extra;
  Object.assign(eggWorld.tileAt(14,1),{fg:2,bg:0,flags:0});delete eggWorld.tileAt(14,1).extra;
  eggStore.saveWorld(eggWorld);
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:14*32,yPos:0}));
  let eggMark=c.received.length;c.chat("/item 611 2");await c.waitInventory(eggMark);
  for(const [count,held] of [[0,1],[1,undefined]]) {
    eggMark=c.received.length;c.tile(611,14,0);
    assert.equal(inventoryEntries(await c.waitInventory(eggMark)).get(611),held);
    const update=await c.waitTile(eggMark,14,0);
    assert.equal(update.readUInt16LE(60),610);assert.equal(update[68],15);assert.equal(update.readUInt32LE(69),count);
    const growthParticle=await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===17 && p.readFloatLE(40)===67,"Magic Egg growth particle",eggMark);
    assert.equal(growthParticle.readFloatLE(28),14*32+16);assert.equal(growthParticle.readFloatLE(32),16);
    assert.ok(c.received.indexOf(growthParticle)>c.received.indexOf(update));
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(14,0).extra.eggCount,count);
  }
  eggMark=c.received.length;c.tile(611,14,0);
  await c.waitVariant("OnConsoleMessage",eggMark,v=>v[1].includes("need a Magic Egg"));
  assert.equal(c.received.slice(eggMark).some(p=>p.readUInt32LE(0)===4 && p[4]===17 && p.readFloatLE(40)===67),false);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(14,0).extra.eggCount,1);
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(14,0).extra.eggCount,1);
  c.send(TankPacket.from({type:0,xPos:14*32,yPos:0}));
  eggMark=c.received.length;c.tile(18,14,0);
  await c.waitVariant("OnConsoleMessage",eggMark,v=>v[1].includes("egg and its size are preserved"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(14,0).fg,610);
  await stopServer();
  const fullEggStore=freshStore(), fullEggWorld=fullEggStore.loadWorld("HEADLESS");
  fullEggWorld.tileAt(14,0).extra.eggCount=1999;fullEggStore.saveWorld(fullEggWorld);
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:14*32,yPos:0}));
  eggMark=c.received.length;c.chat("/item 611 2");await c.waitInventory(eggMark);
  eggMark=c.received.length;c.tile(611,14,0);assert.equal(inventoryEntries(await c.waitInventory(eggMark)).get(611),1);
  const fullEggUpdate=await c.waitTile(eggMark,14,0);assert.equal(fullEggUpdate.readUInt32LE(69),2000);
  await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===17 && p.readFloatLE(40)===67,"full-size egg growth particle",eggMark);
  eggMark=c.received.length;c.tile(611,14,0);await c.waitVariant("OnConsoleMessage",eggMark,v=>v[1].includes("can't get any bigger"));
  assert.equal(freshStore().loadPlayerState().inventory.get(611),1);
  assert.equal(c.received.slice(eggMark).some(p=>p.readUInt32LE(0)===4 && p[4]===17 && p.readFloatLE(40)===67),false);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(14,0).extra.eggCount,2000);
  checks.push("owned Magic Eggs plant a native Bunny Egg, grow its zero-based count, consume exactly one egg, emit the native growth particle after saving, survive restart, reject missing inventory/200-percent overflow without effects and preserve unsupported break rewards");
  await stopServer();
  const eggRewardStore=freshStore(), eggRewardWorld=eggRewardStore.loadWorld("HEADLESS");
  eggRewardWorld.droppedObjects=eggRewardWorld.droppedObjects.filter(o=>Math.floor((o.y+8)/32)!==0 || Math.floor((o.x+8)/32)<15 || Math.floor((o.x+8)/32)>26);
  for(const [index,row] of BUNNY_EGG_FIXED_REWARDS.entries())Object.assign(eggRewardWorld.tileAt(15+index,0),{fg:610,bg:0,flags:0,extra:{kind:"bunny-egg",eggCount:row.min}});
  eggRewardStore.saveWorld(eggRewardWorld);
  const eggRewardInventory=eggRewardStore.loadPlayerState().inventory;
  c=await connect();await c.waitInventory(0);
  for(const [index,row] of BUNNY_EGG_FIXED_REWARDS.entries()) {
    const x=15+index;
    c.send(TankPacket.from({type:0,xPos:x*32,yPos:0}));
    const mark=c.received.length;c.tile(18,x,0);
    const changed=await c.waitTile(mark,x,0);assert.equal(changed.readUInt16LE(60),0);
    const rewardPacket=await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===14 && p.readInt32LE(8)===-1 && p.readInt32LE(24)===row.itemID,"Bunny Egg fixed reward",mark);
    assert.equal(rewardPacket.readFloatLE(20),row.amount);
    await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===17 && p.readFloatLE(40)===67,"Bunny Egg hatch effect",mark);
    const saved=freshStore().loadWorld("HEADLESS");assert.equal(saved.tileAt(x,0).fg,0);
    const object=saved.droppedObjects.find(o=>o.itemID===row.itemID && Math.floor((o.x+8)/32)===x && Math.floor((o.y+8)/32)===0);
    assert.equal(object.count,row.amount);
    c.tile(18,x,0);await syncActions();assert.equal(freshStore().loadWorld("HEADLESS").lastDroppedObjectUID,saved.lastDroppedObjectUID);
  }
  const eggRewardsSaved=freshStore().loadWorld("HEADLESS");
  assert.deepEqual(freshStore().loadPlayerState().inventory,eggRewardInventory);
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),eggRewardsSaved.toJSON());
  const eggRewardsMap=await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===4,"Bunny Egg reward map");
  const eggRewardsFooter=serializeDroppedObjectFooter(eggRewardsSaved.droppedObjects,eggRewardsSaved.lastDroppedObjectUID);
  const eggRewardsEnd=60+eggRewardsMap.readUInt32LE(56);
  assert.deepEqual(eggRewardsMap.subarray(eggRewardsEnd-eggRewardsFooter.length,eggRewardsEnd),eggRewardsFooter);
  checks.push("twelve confirmed Bunny Egg reward ranges remove eggs and spawn exact item quantities with hatch effects, reject replay, preserve backpack contents and survive native map/restart");
  await stopServer();
  const pastelStore=freshStore(),pastelWorld=pastelStore.loadWorld("HEADLESS");
  Object.assign(pastelWorld.tileAt(27,0),{fg:610,bg:0,flags:0,extra:{kind:"bunny-egg",eggCount:100}});
  pastelWorld.droppedObjects=pastelWorld.droppedObjects.filter(o=>Math.floor((o.x+8)/32)!==27 || Math.floor((o.y+8)/32)!==0);
  const pastelBase=stageCreativeDroppedObject(pastelWorld,itemLookup.byID.get(516),197,{x:27*32+8,y:8});
  pastelWorld.droppedObjects=pastelBase.droppedObjects;pastelWorld.lastDroppedObjectUID=pastelBase.lastDroppedObjectUID;pastelStore.saveWorld(pastelWorld);
  const pastelEntropy=join(root,"pastel-egg-entropy.mjs");writeFileSync(pastelEntropy,"Math.random = () => 0.5;\n");
  c=await connect({randomModule:pastelEntropy});await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:27*32,yPos:0}));
  const pastelMark=c.received.length;c.tile(18,27,0);await c.waitTile(pastelMark,27,0);
  const pastelModified=await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===14 && p.readInt32LE(8)===-3 && p.readInt32LE(12)===pastelBase.object.uid,"pastel reward fills existing stack",pastelMark);
  assert.equal(pastelModified.readFloatLE(20),200);
  const pastelSpawn=await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===14 && p.readInt32LE(8)===-1 && p.readInt32LE(24)===516,"pastel reward overflow",pastelMark);
  assert.equal(pastelSpawn.readFloatLE(20),2);
  const pastelSaved=freshStore().loadWorld("HEADLESS");assert.equal(pastelSaved.tileAt(27,0).fg,0);
  assert.deepEqual(pastelSaved.droppedObjects.filter(o=>o.itemID===516 && Math.floor((o.x+8)/32)===27 && Math.floor((o.y+8)/32)===0).map(o=>o.count),[200,2]);
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),pastelSaved.toJSON());
  checks.push("10-percent Bunny Egg chooses a pastel color from reference entropy, credits exactly five blocks by merge and overflow, and preserves the result after restart");
  await stopServer();
  const hatStore=freshStore(),hatWorld=hatStore.loadWorld("HEADLESS");
  hatWorld.droppedObjects=hatWorld.droppedObjects.filter(o=>Math.floor((o.y+8)/32)!==0 || ![28,29].includes(Math.floor((o.x+8)/32)));
  for(const [x,count] of [[28,400],[29,499]])Object.assign(hatWorld.tileAt(x,0),{fg:610,bg:0,flags:0,extra:{kind:"bunny-egg",eggCount:count}});
  hatStore.saveWorld(hatWorld);
  const hatOutfit=hatStore.loadPlayerState().clothing;
  const hatDrops=[];
  for(const [x,itemID,sample] of [[28,8044,0],[29,1548,0.5]]) {
    const hatEntropy=join(root,`egg-hat-${itemID}.mjs`);writeFileSync(hatEntropy,`Math.random = () => ${sample};\n`);
    c=await connect({randomModule:hatEntropy});await c.waitInventory(0);
    c.send(TankPacket.from({type:0,xPos:x*32,yPos:0}));
    const mark=c.received.length;c.tile(18,x,0);await c.waitTile(mark,x,0);
    const packet=await c.waitPacket(p=>p.readUInt32LE(0)===4 && p[4]===14 && p.readInt32LE(8)===-1 && p.readInt32LE(24)===itemID,"Bunny Egg hat reward",mark);
    assert.equal(packet.readFloatLE(20),1);
    hatDrops.push(freshStore().loadWorld("HEADLESS").droppedObjects.find(o=>o.itemID===itemID && Math.floor((o.x+8)/32)===x && Math.floor((o.y+8)/32)===0));
    await stopServer();
  }
  c=await connect();await c.waitInventory(0);
  for(const object of hatDrops) {
    const x=Math.max(0,object.x),y=Math.max(0,object.y),held=freshStore().loadPlayerState().inventory.get(object.itemID)??0;
    c.send(TankPacket.from({type:0,state:0,xPos:x,yPos:y}));const mark=c.received.length;
    c.send(TankPacket.from({type:11,state:0,info:object.uid,xPos:x,yPos:y,xPunch:droppedObjectPickupToken(x,y)}));
    assert.equal(inventoryEntries(await c.waitInventory(mark)).get(object.itemID),held+1);
    assert.deepEqual(freshStore().loadPlayerState().clothing,hatOutfit);
  }
  for(const itemID of [8044,1548]) {
    const mark=c.received.length;c.send(TankPacket.from({type:10,info:itemID}));
    await c.waitVariant("OnSetClothing",mark,v=>v.slice(1,4).flat().includes(itemID));
    assert.equal(freshStore().loadPlayerState().clothing.hat,itemID);
  }
  const hatPlayer=freshStore().loadPlayerState();await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadPlayerState(),hatPlayer);
  checks.push("40-percent Bunny Eggs select both hat outcomes from reference entropy, preserve rewards across restart, collect without equipping and support native double-click wear with persistent outfit");
  await stopServer();
  const eggSpliceStore=freshStore(),eggSpliceWorld=eggSpliceStore.loadWorld("HEADLESS");
  Object.assign(eggSpliceWorld.tileAt(30,0),{fg:437,bg:0,flags:0,extra:{kind:"seed",placedAtMs:Date.now(),fruitCount:3,willSpawnSeed:false}});
  Object.assign(eggSpliceWorld.tileAt(30,1),{fg:2,bg:0,flags:0});delete eggSpliceWorld.tileAt(30,1).extra;
  Object.assign(eggSpliceWorld.tileAt(31,0),{fg:437,bg:0,flags:0,extra:{kind:"seed",placedAtMs:Date.now(),fruitCount:3,willSpawnSeed:false}});
  Object.assign(eggSpliceWorld.tileAt(31,1),{fg:0,bg:0,flags:0});delete eggSpliceWorld.tileAt(31,1).extra;
  eggSpliceStore.saveWorld(eggSpliceWorld);
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:30*32,yPos:0}));
  let eggSpliceMark=c.received.length;c.chat("/item 611 1");await c.waitInventory(eggSpliceMark);
  eggSpliceMark=c.received.length;c.tile(611,31,0);
  await c.waitVariant("OnConsoleMessage",eggSpliceMark,v=>v[1].includes("solid supporting tile"));
  assert.equal(freshStore().loadPlayerState().inventory.get(611),1);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(31,0).fg,437);
  assert.equal(c.received.slice(eggSpliceMark).some(p=>variantValues(p)[0]==="OnPlayPositioned"),false);
  eggSpliceMark=c.received.length;c.tile(611,30,0);
  assert.equal(inventoryEntries(await c.waitInventory(eggSpliceMark)).has(611),false);
  await c.waitTile(eggSpliceMark,30,0);
  await c.waitVariant("OnConsoleMessage",eggSpliceMark,v=>v[1].includes("one Magic Egg was consumed"));
  await c.waitVariant("OnPlayPositioned",eggSpliceMark,v=>v[1]==="audio/success.wav");
  const eggSpliceSaved=freshStore().loadWorld("HEADLESS").toJSON();
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(30,0).fg,499);
  eggSpliceMark=c.received.length;c.tile(611,30,0);
  await c.waitVariant("OnConsoleMessage",eggSpliceMark,v=>v[1].includes("need a Magic Egg"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),eggSpliceSaved);
  await stopServer();c=await connect();
  assert.equal(inventoryEntries(await c.waitInventory(0)).has(611),false);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),eggSpliceSaved);
  checks.push("Magic Egg seed splicing requires support, atomically consumes the last owned egg, sends success sound only on success, rejects unowned replay and persists the result tree and debit after restart");
  await stopServer();
  c=await connect();await c.waitInventory(0);
  const emotePlayer=freshStore().loadPlayerState();
  for (const command of ["love","dance2","wave"]) {
    const mark=c.received.length;c.chat(`/${command}`);
    const packet=await c.waitVariant("OnAction",mark,v=>v[1]===`/${command}`);
    assert.equal(packet.readInt32LE(8),1);
    await new Promise(resolve=>setTimeout(resolve,220));
  }
  assert.deepEqual(freshStore().loadPlayerState(),emotePlayer);
  checks.push("love, dance2 and wave chat commands emit slash-prefixed native OnAction packets for the local avatar without changing saved player state");
  await stopServer();
  const cuddlyStore=freshStore(),cuddlyWorld=cuddlyStore.loadWorld("HEADLESS");
  for(const x of [32,33]) {Object.assign(cuddlyWorld.tileAt(x,0),{fg:0,bg:0,flags:0});delete cuddlyWorld.tileAt(x,0).extra;}
  Object.assign(cuddlyWorld.tileAt(34,0),{fg:3616,bg:0,flags:0x40});delete cuddlyWorld.tileAt(34,0).extra;
  const cuddlyPlayer = cuddlyStore.loadPlayerState();
  cuddlyStore.saveWorldAndPlayerState(cuddlyWorld, { ...cuddlyPlayer, controls: { ...cuddlyPlayer.controls, instantBreak: false }, clothing: Object.fromEntries(Object.keys(cuddlyPlayer.clothing).map(slot => [slot, 0])) });
  c=await connect();await c.waitInventory(0);
  let cuddlyMark=c.received.length;c.chat("/item 616 1");await c.waitInventory(cuddlyMark);
  c.send(TankPacket.from({type:0,state:0,xPos:1024,yPos:0}));
  cuddlyMark=c.received.length;c.tile(616,32,0);
  await c.waitVariant("OnConsoleMessage",cuddlyMark,v=>v[1].includes("Can't use consumables"));
  assert.equal(freshStore().loadPlayerState().inventory.get(616),1);
  cuddlyMark=c.received.length;c.tile(18,34,0);await waitPunchDamage(c,cuddlyMark,34,0);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(34,0).flags & 0x40,0);
  await stopServer();
  c=await connect();await c.waitInventory(0);c.send(TankPacket.from({type:0,state:0,xPos:1024,yPos:0}));
  cuddlyMark=c.received.length;c.tile(616,33,0);
  await c.waitVariant("OnConsoleMessage",cuddlyMark,v=>v[1].includes("Must be used on a person"));
  assert.equal(freshStore().loadPlayerState().inventory.get(616),1);
  assert.equal(c.received.slice(cuddlyMark).some(p=>variantValues(p)[0]==="OnAction"),false);
  cuddlyMark=c.received.length;c.tile(616,32,0);
  assert.equal(inventoryEntries(await c.waitInventory(cuddlyMark)).has(616),false);
  await c.waitVariant("OnTalkBubble",cuddlyMark,v=>v[1]===1 && v[2]==="`4'Awwwww!'``");
  await c.waitVariant("OnAction",cuddlyMark,v=>v[1]==="/love");
  cuddlyMark=c.received.length;c.tile(616,32,0);
  await c.waitVariant("OnConsoleMessage",cuddlyMark,v=>v[1].includes("need a Cuddly Bunny"));
  assert.equal(c.received.slice(cuddlyMark).some(p=>variantValues(p)[0]==="OnAction"),false);
  await stopServer();c=await connect();assert.equal(inventoryEntries(await c.waitInventory(0)).has(616),false);
  checks.push("Cuddly Bunny rejects active Guardian and empty targets, consumes the last owned bunny on the local avatar, sends Awwww and love feedback, rejects unowned replay and preserves the debit after restart");
  await stopServer();
  const guardianStore=freshStore(),guardianWorld=guardianStore.loadWorld("HEADLESS");
  Object.assign(guardianWorld.tileAt(35,0),{fg:10,bg:0,flags:0});delete guardianWorld.tileAt(35,0).extra;
  guardianStore.saveWorld(guardianWorld);
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:34*32,yPos:0}));
  let guardianMark=c.received.length;c.tile(18,34,0);
  await waitPunchDamage(c,guardianMark,34,0);
  for (const id of [196,3400]) {guardianMark=c.received.length;c.chat(`/item ${id} 2`);await c.waitInventory(guardianMark);}
  const guardedPlayer=freshStore().loadPlayerState(),guardedEffects=freshStore().loadTemporaryEffects(),guardedWorld=freshStore().loadWorld("HEADLESS").toJSON();
  for (const activate of [()=>c.send(TankPacket.from({type:10,info:196})),()=>c.tile(3400,35,0)]) {
    guardianMark=c.received.length;activate();
    await c.waitVariant("OnConsoleMessage",guardianMark,v=>v[1].includes("Can't use consumables"));
    assert.deepEqual(freshStore().loadPlayerState(),guardedPlayer);
    assert.deepEqual(freshStore().loadTemporaryEffects(),guardedEffects);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),guardedWorld);
    assert.equal(c.received.slice(guardianMark).some(p=>variantValues(p)[0]==="OnPlayPositioned"),false);
  }
  await delay(4050); // A damaged Guardian cannot toggle before Restore.
  guardianMark=c.received.length;c.tile(18,34,0);
  await waitPunchDamage(c,guardianMark,34,0);
  guardianMark=c.received.length;c.tile(3400,35,0);
  assert.equal(inventoryEntries(await c.waitInventory(guardianMark)).get(3400),1);
  await c.waitTile(guardianMark,35,0);assert.equal(freshStore().loadWorld("HEADLESS").tileAt(35,0).fg,392);
  guardianMark=c.received.length;c.send(TankPacket.from({type:10,info:196}));
  assert.equal(inventoryEntries(await c.waitInventory(guardianMark)).get(196),1);
  await c.waitVariant("OnPlayPositioned",guardianMark,v=>v[1]==="audio/eat.wav");
  checks.push("Guardian Pineapple blocks inventory and tile consumable actions without changing items, effects or world, while deactivation restores Blueberry and Love Potion use");
  await stopServer();
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:35*32,yPos:0}));
  const uniqueGuardianWorld=freshStore().loadWorld("HEADLESS").toJSON();
  let uniqueMark=c.received.length;c.chat("/item 3616 2");await c.waitInventory(uniqueMark);
  const uniqueGuardianPlayer=freshStore().loadPlayerState();
  uniqueMark=c.received.length;c.tile(3616,35,0);
  await c.waitVariant("OnConsoleMessage",uniqueMark,v=>v[1].includes("already has a Guardian Pineapple"));
  await c.waitTile(uniqueMark,35,0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),uniqueGuardianWorld);
  assert.deepEqual(freshStore().loadPlayerState(),uniqueGuardianPlayer);
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),uniqueGuardianWorld);
  checks.push("a second Guardian Pineapple is rejected before changing its target or inventory, and the original world survives restart");
  await stopServer();
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:36*32,yPos:0}));
  let guardianUndoMark=c.received.length;c.chat("/clear 34 0 34 0");
  await c.waitVariant("OnConsoleMessage",guardianUndoMark,v=>v[1].includes("Cleared 1 changed tiles"));
  guardianUndoMark=c.received.length;c.tile(3616,36,0);await c.waitTile(guardianUndoMark,36,0);
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(36,0).fg,3616);
  const guardianUndoWorld=freshStore().loadWorld("HEADLESS").toJSON(),guardianUndoPlayer=freshStore().loadPlayerState();
  guardianUndoMark=c.received.length;c.chat("/undo");
  await c.waitVariant("OnConsoleMessage",guardianUndoMark,v=>v[1].includes("undo would install a second Guardian"));
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),guardianUndoWorld);
  assert.deepEqual(freshStore().loadPlayerState(),guardianUndoPlayer);
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),guardianUndoWorld);
  checks.push("undo rejects restoring an old Guardian after another was placed elsewhere, preserving the complete world and player across restart");
  await stopServer();
  const ownedLockStore=freshStore(),ownedLockWorld=ownedLockStore.loadWorld("HEADLESS");
  let existingOwnedLock=worldLockTile(ownedLockWorld);
  while(existingOwnedLock) {Object.assign(existingOwnedLock.tile,{fg:0,flags:0,parent:0});delete existingOwnedLock.tile.extra;existingOwnedLock=worldLockTile(ownedLockWorld);}
  for(const x of [37,38]) {Object.assign(ownedLockWorld.tileAt(x,0),{fg:0,bg:0,flags:0,parent:0});delete ownedLockWorld.tileAt(x,0).extra;}
  const ownedLockInventory=new Map(ownedLockStore.loadPlayerState().inventory);ownedLockInventory.delete(242);ownedLockInventory.delete(202);
  ownedLockStore.saveWorldAndPlayerState(ownedLockWorld,{inventory:ownedLockInventory});
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:37*32,yPos:0}));
  let ownedLockMark=c.received.length;c.tile(242,37,0);
  await c.waitVariant("OnConsoleMessage",ownedLockMark,v=>v[1].includes("lock in your backpack"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(37,0).fg,0);
  ownedLockMark=c.received.length;c.chat("/item 242 2");await c.waitInventory(ownedLockMark);
  ownedLockMark=c.received.length;c.tile(242,37,0);
  assert.equal(inventoryEntries(await c.waitInventory(ownedLockMark)).get(242),1);
  await c.waitTile(ownedLockMark,37,0);
  await c.waitVariant("OnPlayPositioned",ownedLockMark,v=>v[1]==="audio/use_lock.wav");
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(37,0).extra.ownerUserID,1);
  ownedLockMark=c.received.length;c.tile(242,38,0);
  await c.waitVariant("OnConsoleMessage",ownedLockMark,v=>v[1].includes("already has a World Lock"));
  assert.equal(freshStore().loadPlayerState().inventory.get(242),1);
  ownedLockMark=c.received.length;c.chat("/item 202 1");await c.waitInventory(ownedLockMark);
  ownedLockMark=c.received.length;c.tile(202,38,0);
  assert.equal(inventoryEntries(await c.waitInventory(ownedLockMark)).has(202),false);
  await c.waitTile(ownedLockMark,38,0);
  await c.waitVariant("OnConsoleMessage",ownedLockMark,v=>v[1].includes("Area Locked"));
  const placedOwnedLocks=freshStore().loadWorld("HEADLESS").toJSON(),placedOwnedLockPlayer=freshStore().loadPlayerState();
  assert.ok(placedOwnedLocks.tiles.some(tile=>tile.parent===38));
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),placedOwnedLocks);
  assert.deepEqual(freshStore().loadPlayerState(),placedOwnedLockPlayer);
  checks.push("normal World Lock and Small Lock placement consumes owned locks atomically with ownership and area coverage, rejects unowned and duplicate placement, emits lock feedback and persists across restart");
  await stopServer();
  const placementStore=freshStore(),placementWorld=placementStore.loadWorld("HEADLESS"),placementInventory=new Map(placementStore.loadPlayerState().inventory);
  for (const id of [2,14,3])placementInventory.delete(id);
  for (const x of [2,3,4,5]) {Object.assign(placementWorld.tileAt(x,1),{fg:0,bg:0,flags:0,parent:0});delete placementWorld.tileAt(x,1).extra;}
  Object.assign(placementWorld.tileAt(4,2),{fg:2,bg:0,flags:0,parent:0});delete placementWorld.tileAt(4,2).extra;
  placementStore.saveWorldAndPlayerState(placementWorld,{inventory:placementInventory});
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:3*32,yPos:0}));
  let placementMark=c.received.length;c.tile(2,2,1);
  await c.waitVariant("OnConsoleMessage",placementMark,v=>v[1].includes("item in your backpack"));
  assert.equal(freshStore().loadWorld("HEADLESS").tileAt(2,1).fg,0);
  for(const [id,x] of [[2,2],[14,3],[3,4]]) {
    placementMark=c.received.length;c.chat(`/item ${id} 1`);await c.waitInventory(placementMark);
    placementMark=c.received.length;c.tile(id,x,1);
    assert.equal(inventoryEntries(await c.waitInventory(placementMark)).has(id),false);
    await c.waitTile(placementMark,x,1);
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(x,1)[id===14?"bg":"fg"],id);
    placementMark=c.received.length;c.tile(id,5,1);
    await c.waitVariant("OnConsoleMessage",placementMark,v=>v[1].includes("item in your backpack"));
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(5,1).fg,0);
  }
  const placedWorld=freshStore().loadWorld("HEADLESS").toJSON(),placedPlayer=freshStore().loadPlayerState();
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),placedWorld);
  assert.deepEqual(freshStore().loadPlayerState(),placedPlayer);
  checks.push("normal foreground, background and seed placement requires owned inventory, consumes the final item, rejects further unowned placements and persists tiles and debits after restart");
  await stopServer();
  const seedStore=freshStore(),seedWorld=seedStore.loadWorld("HEADLESS"),seedInventory=new Map(seedStore.loadPlayerState().inventory);
  for(const id of [3,15])seedInventory.set(id,1);
  for(const [x,id] of [[6,3],[7,15],[8,3],[9,3]]) {
    Object.assign(seedWorld.tileAt(x,0),{fg:id,bg:0,parent:0,flags:0,extra:{kind:"seed",placedAtMs:x===9?0:Date.now(),fruitCount:3,willSpawnSeed:false}});
    Object.assign(seedWorld.tileAt(x,1),{fg:2,bg:0,parent:0,flags:0});delete seedWorld.tileAt(x,1).extra;
  }
  seedStore.saveWorldAndPlayerState(seedWorld,{inventory:seedInventory});
  c=await connect();await c.waitInventory(0);
  c.send(TankPacket.from({type:0,xPos:7*32,yPos:0}));
  for(const [x,id] of [[6,15],[7,3]]) {
    const mark=c.received.length;c.tile(id,x,0);
    assert.equal(inventoryEntries(await c.waitInventory(mark)).has(id),false);
    await c.waitTile(mark,x,0);
    await c.waitVariant("OnPlayPositioned",mark,v=>v[1]==="audio/success.wav");
    assert.equal(freshStore().loadWorld("HEADLESS").tileAt(x,0).fg,13);
  }
  let seedMark=c.received.length;c.tile(15,8,0);
  await c.waitVariant("OnConsoleMessage",seedMark,v=>v[1].includes("seed in your backpack"));
  for(const id of [3,15]) {seedMark=c.received.length;c.chat(`/item ${id} 1`);await c.waitInventory(seedMark);}
  const splicedWorld=freshStore().loadWorld("HEADLESS").toJSON(),splicedPlayer=freshStore().loadPlayerState();
  for(const [x,id,message] of [[6,15,"mix three seeds"],[8,3,"cannot be spliced"],[9,15,"already too big"]]) {
    seedMark=c.received.length;c.tile(id,x,0);
    await c.waitVariant("OnConsoleMessage",seedMark,v=>v[1].includes(message));
    assert.equal(c.received.slice(seedMark).some(p=>variantValues(p)[0]==="OnPlayPositioned"),false);
    assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),splicedWorld);
    assert.deepEqual(freshStore().loadPlayerState(),splicedPlayer);
  }
  await stopServer();c=await connect();await c.waitInventory(0);
  assert.deepEqual(freshStore().loadWorld("HEADLESS").toJSON(),splicedWorld);
  assert.deepEqual(freshStore().loadPlayerState(),splicedPlayer);
  checks.push("ordinary seed splicing consumes owned ingredients in both orders, rejects exhausted stacks, invalid recipes, mature trees and third seeds without debit or sound, and preserves trees and inventory across restart");
  await stopServer();
  await runItemRecoveryChecks();
  await runPlacementTargetChecks();
  await runGrowSprayChecks();
  await runTileFinishChecks();
  await runDoorMoverChecks();
  await runWaterBucketChecks();
  await runSeedSupportChecks();
  await runLockPermissionChecks();
  await runUnaccessChecks();
  await runNameColorChecks();
  await runIgnoreAirChecks();
  await runBuilderChecks();
  await runMannequinChecks();
  await runDisplayBlockChecks();
  await runTextTileAccessChecks();
  await runDoorAccessChecks();
  await runPasswordDoorChecks();
  await runVendingOwnerChecks();
  await runVendingPurchaseChecks();
  await runVendingUpgradeChecks();
  await runDisplayShelfChecks();
  await runPhoneBoothChecks();
  await runProviderPunchChecks();
  await runGrowthUndoChecks();
  await runImmatureTreeChecks();
  await runChestChecks();
  await runPickupAccessChecks();
  await runMechanicalInteractionChecks();
  await runWeatherPunchChecks();
  await runWeatherDefaultChecks();
  await runCheckpointChecks();
  await runRandomBlockChecks();
  await runGuardianChecks();
  await runLocalIdentityChecks();
  await runWorldChatChecks();
  await runWorldPowerChecks();
  await runSharedResetChecks();
  await runSharedCheckpointChecks();
  await runCheckpointRecoveryChecks();
  await runGameRecoveryChecks();
  await runTradeRecoveryChecks();
  await runPlayerTradingChecks();
  await runPrivateMessageChecks();
  await runFriendRequestChecks();
  await runFriendMenuChecks();
  await runFriendNotificationChecks();
  await runFriendBatchChecks();
  await runWorldDiscoveryChecks();
  await runPersonalNavigationChecks();
  await runHomeWorldChecks();
  await runEmoteAliasChecks();
  await runWideInventoryChecks();
  await runProfileSharingChecks();
  await runFireXPChecks();
  await runProviderXPChecks();
  await runFarmingXPChecks();
  await runAcidChecks();
  await runEvilEyeChecks();
  await runSilkwormChecks();
  await runLuckyCloverChecks();
  await runTreasureChecks();
  await runAdventureChecks();
  await runSungateChecks();
  await runCombiningChecks();
  await runVIPEntranceChecks();
  await runSecurityCameraChecks();
  await runPortraitChecks();
  await runSteamChecks();
  await runHeartMonitorChecks();
  await runHowlerChecks();
  await runConsumableXPChecks();
  await runExperiencePotionChecks();
  await runOrdinaryFoodChecks();
  await runPlayerPullChecks();
  await runPlayerKickChecks();
  await runWorldBanChecks();
  await runKickAllChecks();
  await runPlayerActivityChecks();
  await runActivityCheckpointChecks();
  await runLockInvitationChecks();
  await runSharedDamageChecks();
  await runGrowIDLoginChecks();
  await runLaunchProfileChecks();
  await runRecyclingChecks();
  await runGemFeedbackChecks();
  await runBuildRangeEquipmentChecks();
  await runPunchRangeEquipmentChecks();
  await runPunchDamageEquipmentChecks();
  await runGameplayFeedbackChecks();
  await runProbeLoggingChecks();
  await runNativePortChecks();
  console.log(JSON.stringify({ passed: true, checks, guiVerified: false, audioPlaybackVerified: false }, null, 2));
}

try {
  await main();
} catch (error) {
  console.error(error);
  console.error(`Completed native regression groups before failure: ${checks.length}`);
  process.exitCode = 1;
} finally {
  await stopServer();
  if (process.exitCode) console.error(`Failed native fixture preserved at ${root}`);
  else rmSync(root, { recursive: true, force: true });
}
// The native ENet callback retains a libuv reference; all children and service
// timers are already stopped and temporary state is removed before exiting.
process.exit(process.exitCode ?? 0);
