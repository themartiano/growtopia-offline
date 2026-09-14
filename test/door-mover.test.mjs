import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import { findDoorArrival, resolveDoorActivation } from "../src/interactive-tiles.mjs";
import { stageDoorMove } from "../src/door-mover.mjs";

const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const item = (id) => lookup.byID.get(id);
const move = (world, x = 10, y = 10) => stageDoorMove(world, item(1404), x, y);
function fixture(lockID = 242) {
  const world = LocalWorld.create("DOORMOVE", 100, 60, { itemLookup: lookup });
  if (lockID) applyBasicTileAction(world.tileAt(3, 3), item(lockID), { world });
  return world;
}

test("Door Mover catalogue requires an owned world and two vertical spaces", () => {
  assert.equal(item(1404).name, "Door Mover");
  assert.equal(item(1404).type, 8);
  assert.match(item(1404).description, /world-locked/u);
  assert.match(item(1404).description, /empty space below/u);
  for (const id of [0, 202, 204, 206]) assert.equal(move(fixture(id)).reason, "world-lock-required");
  const world = fixture();
  world.tileAt(3, 3).extra.ownerUserID = 2;
  const before = structuredClone(world.toJSON());
  assert.equal(move(world).reason, "world-lock-required");
  assert.deepEqual(world.toJSON(), before);
});

test("a move preserves backgrounds and unrelated world data and relocates the entry", () => {
  const world = fixture();
  const old = findDoorArrival(world);
  for (const [x, y] of [[old.x, old.y], [old.x, old.y + 1], [10, 10], [10, 11]]) world.tileAt(x, y).bg = 14;
  applyBasicTileAction(world.tileAt(20, 10), item(20), { world });
  world.tileAt(20, 10).extra.text = "Preserve me";
  const before = structuredClone(world.toJSON());
  const result = move(world);
  assert.equal(result.accepted, true);
  assert.deepEqual(world.toJSON(), before);
  assert.deepEqual(findDoorArrival(result.world), { x: 10, y: 10, source: "main-door" });
  assert.equal(result.world.tileAt(old.x, old.y).fg, 0);
  assert.equal(result.world.tileAt(old.x, old.y + 1).fg, 0);
  assert.equal(result.world.tileAt(10, 11).fg, 8);
  assert.equal(result.world.tileAt(10, 10).extra.destination, "EXIT");
  assert.deepEqual(resolveDoorActivation(result.world, 10, 10), { kind: "exit" });
  for (const [x, y] of [[old.x, old.y], [old.x, old.y + 1], [10, 10], [10, 11]]) assert.equal(result.world.tileAt(x, y).bg, 14);
  const changed = world.tiles.flatMap((tile, index) => JSON.stringify(tile) === JSON.stringify(result.world.tiles[index]) ? [] : [index]);
  assert.equal(changed.length, 4);
  result.world.tileAt(20, 10).extra.text = "Independent staged object";
  assert.equal(world.tileAt(20, 10).extra.text, "Preserve me");
  assert.equal(sanitizeBasicWorld(result.world, lookup), 0);
  const second = move(result.world, 11, 10);
  assert.equal(second.accepted, true);
  assert.equal(second.world.tileAt(10, 10).fg, 0);
  assert.equal(second.world.tileAt(10, 11).fg, 0);
});

test("occupied, invalid, and duplicate requests cannot overwrite a tile", () => {
  for (const [x, y] of [[-1, 1], [100, 2], [1, 59], [1.5, 2], [NaN, 2]]) {
    const world = fixture();
    const before = structuredClone(world.toJSON());
    assert.equal(move(world, x, y).accepted, false);
    assert.deepEqual(world.toJSON(), before);
  }
  for (const offset of [0, 1]) {
    const world = fixture();
    applyBasicTileAction(world.tileAt(10, 10 + offset), item(2), { world });
    const before = structuredClone(world.toJSON());
    assert.equal(move(world).reason, "door-needs-two-empty-cells");
    assert.deepEqual(world.toJSON(), before);
  }
  const moved = move(fixture()).world;
  const before = structuredClone(moved.toJSON());
  assert.equal(move(moved).reason, "door-needs-two-empty-cells");
  assert.deepEqual(moved.toJSON(), before);
});

test("missing, alternate, duplicated entrances and changed footings fail without erasing blocks", () => {
  for (const change of [
    (world, old) => { world.tileAt(old.x, old.y).fg = 0; },
    (world, old) => { world.tileAt(old.x, old.y).fg = 6548; },
    (world) => applyBasicTileAction(world.tileAt(15, 5), item(6), { world }),
    (world, old) => { world.tileAt(old.x, old.y + 1).fg = 2; },
  ]) {
    const world = fixture();
    change(world, findDoorArrival(world));
    const before = structuredClone(world.toJSON());
    assert.equal(move(world).accepted, false);
    assert.deepEqual(world.toJSON(), before);
  }
});

test("staged door moves survive disk reload and failed writes leave live and saved entrances intact", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-door-mover-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup: lookup });
    const world = fixture();
    store.saveWorld(world);
    const before = structuredClone(world.toJSON());
    const result = move(world);
    const blocked = `${store.worldPath(world.name)}.tmp`;
    mkdirSync(blocked);
    assert.throws(() => store.saveWorld(result.world));
    assert.deepEqual(world.toJSON(), before);
    assert.deepEqual(new LocalSandboxStore(directory, { itemLookup: lookup }).loadWorld(world.name).toJSON(), before);
    rmSync(blocked, { recursive: true });
    store.saveWorld(result.world);
    const restored = new LocalSandboxStore(directory, { itemLookup: lookup }).loadWorld(world.name);
    assert.deepEqual(findDoorArrival(restored), { x: 10, y: 10, source: "main-door" });
    assert.equal(sanitizeBasicWorld(restored, lookup), 0);
    assert.equal(restored.serializeTile(10, 10).toString("hex"), "06000000000001000104004558495400");
    assert.equal(restored.serializeTile(10, 11).toString("hex"), "0800000000000000");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
