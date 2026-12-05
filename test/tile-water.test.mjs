import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, applyTimedTilePunch, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import { applyWaterBucket, TILE_FLAG_IS_WET } from "../src/tile-water.mjs";
import { applyTileFinish } from "../src/tile-finishes.mjs";
import { stageDoorMove } from "../src/door-mover.mjs";
import { findDoorArrival } from "../src/interactive-tiles.mjs";
import { buildSeedSpliceRecipeLookup, SEED_SPLICE_RECIPES } from "../src/seed-splice-recipes.mjs";
import { applySeedSplice } from "../src/seed-splicing.mjs";
import { REFERENCE_APP } from "./fixtures.mjs";

const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const item = (id) => lookup.byID.get(id);
const water = (tile) => applyWaterBucket(tile, item(822));

test("Water Bucket toggles water on empty/occupied tiles and extinguishes fire without altering contents", () => {
  assert.equal(item(822).name, "Water Bucket");
  assert.match(item(822).description, /make things wet/u);
  assert.match(item(822).description, /scoop up water/u);
  for (const fg of [0, 2, 3, 20, 8]) {
    const tile = { fg, bg: 14, parent: 5, flags: 0xa8a0, extra: { text: "Keep me" } };
    const before = structuredClone(tile);
    assert.equal(water(tile).reason, "water-added");
    assert.deepEqual(tile, { ...before, flags: 0xaca0 });
    assert.equal(water(tile).reason, "water-removed");
    assert.deepEqual(tile, before);
  }
  const empty = { fg: 0, bg: 0, parent: 0, flags: 0 };
  assert.equal(water(empty).reason, "water-added");
  assert.equal(empty.flags, 0x400);
  for (const flags of [0x1000, 0x1400]) {
    const burning = { fg: 2, bg: 14, parent: 9, flags };
    assert.equal(water(burning).reason, "fire-extinguished");
    assert.deepEqual(burning, { fg: 2, bg: 14, parent: 9, flags: flags & ~0x1000 });
  }
  for (const invalid of [{ fg: -1, bg: 0, flags: 0 }, { fg: 0, bg: 0, flags: 65536 }, { fg: 0, bg: NaN, flags: 0 }]) {
    const before = structuredClone(invalid);
    assert.equal(water(invalid).changed, false);
    assert.deepEqual(invalid, before);
  }
  assert.equal(applyWaterBucket(empty, { ...item(822), type: 17 }).handled, false);
});

test("water remains through foreground/background placement, removal, glue and paint", () => {
  for (const id of [2, 3, 6, 8, 14, 20, 242, 866, 3200]) {
    const world = LocalWorld.create("WATER", 20, 20, { itemLookup: lookup });
    const tile = world.tileAt(3, 3);
    water(tile);
    assert.equal(applyBasicTileAction(tile, item(id), { world }).supported, true);
    assert.ok(tile.flags & TILE_FLAG_IS_WET, `placement ${id} retains water`);
    assert.equal(sanitizeBasicWorld(world, lookup), 0);
    assert.equal(applyBasicTileAction(tile, item(18), { world, allowProtectedEdits: true }).supported, true);
    assert.ok(tile.flags & TILE_FLAG_IS_WET, `removal ${id} retains water`);
  }
  const tile = { fg: 2, bg: 14, parent: 0, flags: 0x400 };
  applyTileFinish(tile, item(1866));
  applyTileFinish(tile, item(3478), { equippedHandItem: item(3494) });
  assert.equal(tile.flags, 0x2c00);
  water(tile);
  assert.equal(tile.flags, 0x2800);
  water(tile);
  applyBasicTileAction(tile, item(18));
  assert.equal(tile.fg, 0);
  assert.equal(tile.bg, 14);
  assert.equal(tile.flags, 0x400);
  applyBasicTileAction(tile, item(18));
  assert.equal(tile.bg, 0);
  assert.equal(tile.flags, 0x400);
});

test("splicing and mature tree harvesting keep the water at its original coordinate", () => {
  const nowMs = 1_000_000;
  const world = LocalWorld.create("WATERTREE", 20, 20, { itemLookup: lookup });
  const tile = world.tileAt(3, 3);
  const { ingredientSeedID1: first, ingredientSeedID2: second, resultSeedID: result } = SEED_SPLICE_RECIPES[0];
  water(tile);
  applyBasicTileAction(tile, item(first), { world, nowMs });
  const splice = applySeedSplice(tile, item(second), { itemLookup: lookup, recipeLookup: buildSeedSpliceRecipeLookup(lookup), nowMs });
  assert.equal(splice.changed, true);
  assert.equal(tile.fg, result);
  assert.ok(tile.flags & TILE_FLAG_IS_WET);
  const harvest = applyTimedTilePunch(tile, item(result), { nowMs: nowMs + item(result).growTime * 1000 + 1, acceptSeedReward: () => ({ accepted: true }) });
  assert.equal(harvest.changed, true);
  assert.equal(tile.fg, 0);
  assert.equal(tile.flags, 0x400);
});

test("Door Mover moves only the door and footing; source and destination water stay put", () => {
  const world = LocalWorld.create("WATERDOOR", 20, 20, { itemLookup: lookup });
  applyBasicTileAction(world.tileAt(3, 3), item(242), { world });
  const old = findDoorArrival(world);
  for (const [x, y] of [[old.x, old.y], [old.x, old.y + 1], [7, 3], [7, 4]]) water(world.tileAt(x, y));
  const move = stageDoorMove(world, item(1404), 7, 3);
  assert.equal(move.accepted, true);
  assert.equal(sanitizeBasicWorld(move.world, lookup), 0);
  for (const [x, y] of [[old.x, old.y], [old.x, old.y + 1], [7, 3], [7, 4]]) assert.equal(move.world.tileAt(x, y).flags, 0x400);
});

test("empty water tiles persist with exact wire flags, and failed saves leave live and saved water unchanged", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-water-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup: lookup });
    const world = store.loadWorld("WATER");
    const after = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup: lookup });
    water(after.tileAt(3, 3));
    assert.equal(sanitizeBasicWorld(after, lookup), 0);
    assert.equal(after.serializeTile(3, 3).toString("hex"), "0000000000000004");
    const blocked = `${store.worldPath(world.name)}.tmp`;
    mkdirSync(blocked);
    assert.throws(() => store.saveWorld(after));
    assert.equal(world.tileAt(3, 3).flags, 0);
    assert.equal(new LocalSandboxStore(directory, { itemLookup: lookup }).loadWorld("WATER").tileAt(3, 3).flags, 0);
    rmSync(blocked, { recursive: true });
    store.saveWorld(after);
    const restored = new LocalSandboxStore(directory, { itemLookup: lookup }).loadWorld("WATER");
    assert.equal(sanitizeBasicWorld(restored, lookup), 0);
    assert.equal(restored.serializeTile(3, 3).toString("hex"), "0000000000000004");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

const EXECUTABLE = `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test("private client pins water/fire flags, wet-tile branch, and client-owned bucket splash", { skip: !existsSync(EXECUTABLE) }, () => {
  const binary = readFileSync(EXECUTABLE);
  assert.equal(createHash("sha256").update(binary).digest("hex"), "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4");
  let arm;
  for (let i = 0; i < binary.readUInt32BE(4); i++) {
    const offset = 8 + i * 20;
    if (binary.readUInt32BE(offset) === 0x0100000c) arm = binary.subarray(binary.readUInt32BE(offset + 8), binary.readUInt32BE(offset + 8) + binary.readUInt32BE(offset + 12));
  }
  assert.ok(arm);
  for (const [address, bytes, stringOffset, name] of [
    [0x72464, "08808052", 0x13419f4, "TILE_FLAG_IS_WET"],
    [0x724a0, "08008252", 0x1341a15, "TILE_FLAG_ON_FIRE"],
  ]) {
    assert.equal(arm.subarray(address, address + 4).toString("hex"), bytes);
    assert.equal(arm.subarray(stringOffset, stringOffset + name.length + 1).toString("ascii"), `${name}\0`);
  }
  // Native tile+0x52 wet bit selects entry/exit water effects at 0x100322f2c.
  assert.equal(arm.subarray(0x9b40e0, 0x9b40ec).toString("hex"), "89a640796826463949015037");
  // Bucket ID 822 (0x336) selects effect 0x24 and audio/splash.wav.
  assert.equal(arm.subarray(0x321728, 0x321730).toString("hex"), "1fd90c7121040054");
  assert.equal(arm.subarray(0x321768, 0x32176c).toString("hex"), "81048052");
  assert.equal(arm.subarray(0x321780, 0x321788).toString("hex"), "218100d021a80091");
  assert.equal(arm.subarray(0x134702a, 0x134702a + 17).toString("ascii"), "audio/splash.wav\0");
});
