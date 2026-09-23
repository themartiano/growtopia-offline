import assert from "node:assert/strict";
import test from "node:test";
import { LocalWorld } from "../src/local-sandbox.mjs";
import {
  applyRectangleEdit,
  createWorldEditSnapshot,
  MAX_RECTANGLE_EDIT_TILES,
  parseClearArguments,
  parseFillArguments,
  repairCanonicalMainDoor,
  restoreWorldEditSnapshot,
} from "../src/world-edit.mjs";
import { RING_OF_NATURE_ITEM_ID } from "../src/seed-growth-modifiers.mjs";

const FIST = { id: 18, name: "Fist", type: 0 };
const DIRT = { id: 2, name: "Dirt", type: 17 };
const CAVE = { id: 14, name: "Cave Background", type: 18 };
const BEDROCK = { id: 8, name: "Bedrock", type: 15 };
const WINTER_WIND = { id: 3232, name: "Winter Wind", type: 60 };
const DIRT_SEED = { id: 3, name: "Dirt Seed", type: 19 };
const GROWING_DIRT_SEED = { ...DIRT_SEED, growTime: 31 };
const RING_OF_NATURE = {
  id: RING_OF_NATURE_ITEM_ID,
  name: "Ring of Nature",
  type: 20,
  bodyPart: 5,
};
const MAIN_DOOR = { id: 6, name: "Main Door", type: 13 };

test("partial undo cannot restore a second Guardian or mutate other tiles on rejection",()=>{
  const world=LocalWorld.create("EDIT",10,10);
  world.tileAt(2,0).fg=3616;world.tileAt(2,0).flags=0x40;
  const snapshot=createWorldEditSnapshot(world);snapshot.tileIndices=[2,3];
  world.tileAt(2,0).fg=0;world.tileAt(2,0).flags=0;
  world.tileAt(3,0).fg=2;world.tileAt(4,0).fg=3616;
  const before=structuredClone(world.toJSON());
  assert.equal(restoreWorldEditSnapshot(world,snapshot).reason,"guardian-pineapple-exists");
  assert.deepEqual(world.toJSON(),before);
  world.tileAt(4,0).fg=0;
  assert.equal(restoreWorldEditSnapshot(world,snapshot).accepted,true);
  assert.equal(world.tileAt(2,0).fg,3616);assert.equal(world.tileAt(2,0).flags & 0x40,0x40);
});

test("undo preserves legacy duplicate Guardians during unrelated edits without permitting more",()=>{
  const world=LocalWorld.create("EDIT",10,10);
  for(const x of [2,3])world.tileAt(x,0).fg=3616;
  const snapshot=createWorldEditSnapshot(world);snapshot.tileIndices=[4];
  world.tileAt(4,0).fg=2;
  assert.equal(restoreWorldEditSnapshot(world,snapshot).accepted,true);
  snapshot.tiles[4].fg=3616;
  assert.equal(restoreWorldEditSnapshot(world,snapshot).reason,"guardian-pineapple-exists");
  assert.equal(world.tiles.filter(tile=>tile.fg===3616).length,2);
});

test("rectangle command parsers normalize corners and enforce the area limit", () => {
  const world = LocalWorld.create("EDIT", 40, 24);
  assert.deepEqual(parseFillArguments(world, "2 4 6 2 5"), {
    accepted: true,
    itemID: 2,
    x1: 2,
    y1: 5,
    x2: 4,
    y2: 6,
    tileCount: 6,
  });
  assert.equal(parseClearArguments(world, "0 0 39 23").reason, "rectangle-too-large");
  assert.equal(parseFillArguments(world, "2 0 0 40 0").reason, "coordinates-out-of-bounds");
  assert.equal(MAX_RECTANGLE_EDIT_TILES, 200);
});

test("rectangle edits use audited tile actions and preserve permanent bedrock", () => {
  const world = LocalWorld.create("EDIT", 10, 10);
  const fill = parseFillArguments(world, "2 1 1 3 2");
  const placed = applyRectangleEdit(world, fill, DIRT);
  assert.equal(placed.accepted, true);
  assert.equal(placed.changedTileIndices.length, 6);
  assert.equal(world.tileAt(2, 2).fg, 2);

  const cave = applyRectangleEdit(world, fill, CAVE);
  assert.equal(cave.changedTileIndices.length, 6);
  assert.equal(world.tileAt(2, 2).bg, 14);

  const bottom = parseClearArguments(world, "0 9 9 9");
  const cleared = applyRectangleEdit(world, bottom, null, {
    clear: true,
    fistItem: FIST,
  });
  assert.equal(cleared.changedTileIndices.length, 0);
  assert.equal(cleared.unsupportedReasons.get("bedrock-permanent"), 10);
  assert.ok(world.tiles.slice(-10).every((tile) => tile.fg === 8 && tile.bg === 14));

  const overwritten = applyRectangleEdit(
    world,
    parseFillArguments(world, "2 0 9 9 9"),
    DIRT,
  );
  assert.equal(overwritten.changedTileIndices.length, 0);
  assert.equal(overwritten.unsupportedReasons.get("bedrock-permanent"), 10);
  assert.ok(world.tiles.slice(-10).every((tile) => tile.fg === 8));

  const creativeBedrock = parseFillArguments(world, "8 5 3 5 3");
  assert.equal(
    applyRectangleEdit(world, creativeBedrock, BEDROCK).changedTileIndices.length,
    1,
  );
  assert.equal(world.tileAt(5, 3).fg, 8);
  const clearedCreative = applyRectangleEdit(
    world,
    parseClearArguments(world, "5 3 5 3"),
    null,
    { clear: true, fistItem: FIST },
  );
  assert.deepEqual(clearedCreative.changedTileIndices, []);
  assert.equal(clearedCreative.unsupportedReasons.get("bedrock-permanent"), 1);
  const adminCleared = applyRectangleEdit(
    world,
    parseClearArguments(world, "5 3 5 3"),
    null,
    { clear: true, fistItem: FIST, allowProtectedEdits: true },
  );
  assert.deepEqual(adminCleared.changedTileIndices, [35]);
  assert.equal(world.tileAt(5, 3).fg, 0);
});

test("rectangle wind placement is intentionally unflipped by default", () => {
  const world = LocalWorld.create("WINDEDIT", 10, 10);
  const fill = parseFillArguments(world, "3232 1 1 3 2");
  const placed = applyRectangleEdit(world, fill, WINTER_WIND);
  assert.equal(placed.accepted, true);
  assert.equal(placed.changedTileIndices.length, 6);
  for (let y = 1; y <= 2; y += 1) {
    for (let x = 1; x <= 3; x += 1) {
      assert.deepEqual(world.tileAt(x, y), {
        fg: 3232,
        bg: 0,
        parent: 0,
        flags: 0,
      });
    }
  }
});

test("rectangle seed placement accepts one explicit persisted decision per tile", () => {
  const world = LocalWorld.create("SEEDFILL", 10, 10);
  const fill = parseFillArguments(world, "3 1 1 3 1");
  const samples = [true, false, null];
  const placed = applyRectangleEdit(world, fill, DIRT_SEED, {
    nowMs: 12_345,
    seedWillSpawnSeedFor: () => samples.shift(),
  });
  assert.deepEqual(placed.changedTileIndices, [11, 12]);
  assert.equal(placed.unsupportedReasons.get("invalid-seed-drop-decision"), 1);
  assert.equal(world.tileAt(1, 1).extra.willSpawnSeed, true);
  assert.equal(world.tileAt(2, 1).extra.willSpawnSeed, false);
  assert.equal(world.tileAt(3, 1).fg, 0);
});

test("rectangle seed planting applies one exact Ring timestamp per changed tile", () => {
  const world = LocalWorld.create("NATUREFILL", 10, 10);
  const fill = parseFillArguments(world, "3 1 1 3 1");
  const nowMs = 12_345;
  const placed = applyRectangleEdit(world, fill, GROWING_DIRT_SEED, {
    nowMs,
    equippedHandItem: RING_OF_NATURE,
    seedWillSpawnSeedFor: () => false,
  });
  assert.deepEqual(placed.changedTileIndices, [11, 12, 13]);
  assert.equal(placed.seedGrowthModifiedTileCount, 3);
  for (let x = 1; x <= 3; x += 1) {
    assert.equal(
      world.tileAt(x, 1).extra.placedAtMs,
      nowMs - GROWING_DIRT_SEED.growTime * 20,
    );
    assert.equal(world.tileAt(x, 1).extra.willSpawnSeed, false);
  }

  const bareWorld = LocalWorld.create("BAREFILL", 10, 10);
  const bare = applyRectangleEdit(bareWorld, fill, GROWING_DIRT_SEED, {
    nowMs,
    seedWillSpawnSeedFor: () => false,
  });
  assert.equal(bare.seedGrowthModifiedTileCount, 0);
  assert.equal(bareWorld.tileAt(1, 1).extra.placedAtMs, nowMs);
});

test("one-level snapshots restore every touched tile and persistent weather", () => {
  const world = LocalWorld.create("UNDO", 10, 10);
  world.weatherID = 11;
  const snapshot = createWorldEditSnapshot(world);
  const rectangle = parseClearArguments(world, "0 5 4 6");
  const edited = applyRectangleEdit(world, rectangle, null, {
    clear: true,
    fistItem: FIST,
  });
  assert.ok(edited.changedTileIndices.length > 0);
  world.weatherID = 41;
  const restored = restoreWorldEditSnapshot(world, snapshot);
  assert.equal(restored.accepted, true);
  assert.equal(world.weatherID, 11);
  assert.equal(world.tileAt(0, 5).fg, 2);
  assert.equal(world.tileAt(0, 5).bg, 14);
  assert.equal(restoreWorldEditSnapshot(LocalWorld.create("OTHER", 10, 10), snapshot).accepted, false);
});

test("rectangle undo restores only its own tiles and preserves later edits elsewhere", () => {
  const world = LocalWorld.create("SPARSEUNDO", 10, 10);
  const rectangle = parseClearArguments(world, "4 5 6 5");
  const edited = applyRectangleEdit(world, rectangle, null, {
    clear: true,
    fistItem: FIST,
  });
  assert.deepEqual(edited.changedTileIndices, [54, 55, 56]);

  world.tileAt(8, 2).fg = 10;
  const restored = restoreWorldEditSnapshot(world, edited.snapshot);
  assert.deepEqual(restored.changedTileIndices, [54, 55, 56]);
  assert.equal(world.tileAt(4, 5).fg, 2);
  assert.equal(world.tileAt(8, 2).fg, 10);
});

test("explicit Main Door repair restores the canonical entrance and is sparse-undoable", () => {
  const world = LocalWorld.create("REPAIRDOOR", 10, 10);
  const spawn = world.defaultSpawn();
  const doorIndex = spawn.x + spawn.y * world.width;
  const footingIndex = doorIndex + world.width;
  const ownedIndex = footingIndex + 1;
  Object.assign(world.tiles[doorIndex], {
    fg: 202,
    bg: 14,
    parent: 0,
    flags: 0x80,
    extra: { ownerUserID: 1, flags: 0, accessUserIDs: [] },
  });
  Object.assign(world.tiles[footingIndex], {
    fg: 10,
    bg: 14,
    parent: doorIndex,
    flags: 0x40,
    extra: { stale: true },
  });
  world.tiles[ownedIndex].parent = doorIndex;
  world.tileAt(8, 2).fg = 10;

  const repaired = repairCanonicalMainDoor(world, MAIN_DOOR, BEDROCK);
  assert.equal(repaired.accepted, true);
  assert.equal(repaired.reason, "main-door-repaired");
  assert.deepEqual([repaired.x, repaired.y], [spawn.x, spawn.y]);
  assert.ok(repaired.changedTileIndices.includes(doorIndex));
  assert.ok(repaired.changedTileIndices.includes(footingIndex));
  assert.deepEqual(world.tiles[doorIndex], {
    fg: 6,
    bg: 0,
    parent: 0,
    flags: 0,
    extra: { label: "", destination: "EXIT", id: "", flags: 0 },
  });
  assert.deepEqual(world.tiles[footingIndex], {
    fg: 8,
    bg: 14,
    parent: 0,
    flags: 0,
  });
  assert.equal(world.tiles[ownedIndex].parent, 0);
  assert.equal(world.tileAt(8, 2).fg, 10);

  world.tileAt(9, 2).fg = 12;
  const restored = restoreWorldEditSnapshot(world, repaired.snapshot);
  assert.equal(restored.accepted, true);
  assert.equal(world.tiles[doorIndex].fg, 202);
  assert.equal(world.tiles[footingIndex].fg, 10);
  assert.equal(world.tiles[ownedIndex].parent, doorIndex);
  assert.equal(world.tileAt(9, 2).fg, 12);
});

test("Main Door repair is a no-op for an already canonical entrance", () => {
  const world = LocalWorld.create("GOODDOOR", 10, 10);
  const repaired = repairCanonicalMainDoor(world, MAIN_DOOR, BEDROCK);
  assert.equal(repaired.accepted, true);
  assert.equal(repaired.reason, "canonical-main-door-present");
  assert.deepEqual(repaired.changedTileIndices, []);

  const before = world.toJSON();
  assert.equal(
    repairCanonicalMainDoor(world, { ...MAIN_DOOR, id: 12 }, BEDROCK).reason,
    "invalid-main-door-repair",
  );
  assert.deepEqual(world.toJSON(), before);
});

const DISPLAY_INVENTORIES = [
  [3794, { itemIDs: [2, 0, 0, 0] }, { itemIDs: [0, 0, 0, 0] }],
  [10190, { itemIDs: [0, 2, 0, 0] }, { itemIDs: [0, 0, 0, 0] }],
  [10552, { itemIDs: [0, 0, 2, 0] }, { itemIDs: [0, 0, 0, 0] }],
  [14962, { itemIDs: [0, 0, 0, 242] }, { itemIDs: [0, 0, 0, 0] }],
  [2946, { displayedItemID: 2 }, { displayedItemID: 0 }],
  [1420, { label: "Outfit", clothing: [48, 0, 0, 0, 0, 0, 0, 0, 0] }, { label: "Outfit", clothing: Array(9).fill(0) }],
  [2978, { itemID: 2, stock: 5, price: -10, worldLockCount: 0 }, { itemID: 0, stock: 0, price: 0, worldLockCount: 0 }],
  [9268, { itemID: 0, stock: 0, price: 0, worldLockCount: 100 }, { itemID: 0, stock: 0, price: 0, worldLockCount: 0 }],
];

test("construction undo cannot restore withdrawn items or erase later deposits in any display inventory", () => {
  for (const [fg, full, empty] of DISPLAY_INVENTORIES) for (const direction of ["withdraw", "deposit"]) {
    const world = LocalWorld.create("EDIT", 40, 24);
    Object.assign(world.tileAt(3, 0), { fg, extra: structuredClone(direction === "withdraw" ? full : empty) });
    const snapshot = createWorldEditSnapshot(world); snapshot.tileIndices = [2, 3];
    world.tileAt(2, 0).fg = 2;
    world.tileAt(3, 0).extra = structuredClone(direction === "withdraw" ? empty : full);
    const before = structuredClone(world.toJSON());
    assert.equal(restoreWorldEditSnapshot(world, snapshot).reason, "stored-inventory-changed", `${fg} ${direction}`);
    assert.deepEqual(world.toJSON(), before, "rejection preserves the entire rectangle");
  }
});

test("construction undo preserves slot swaps, changed stock and collected earnings", () => {
  for (const [fg, beforeExtra, afterExtra] of [
    [3794, { itemIDs: [2, 14, 0, 0] }, { itemIDs: [14, 2, 0, 0] }],
    [2946, { displayedItemID: 2 }, { displayedItemID: 14 }],
    [1420, { clothing: [48] }, { clothing: [50] }],
    [2978, { itemID: 2, stock: 10, worldLockCount: 0 }, { itemID: 2, stock: 9, worldLockCount: 1 }],
    [9268, { itemID: 2, stock: 10, worldLockCount: 100 }, { itemID: 2, stock: 10, worldLockCount: 0 }],
  ]) {
    const world = LocalWorld.create("EDIT", 40, 24);
    Object.assign(world.tileAt(2, 0), { fg, extra: beforeExtra });
    const snapshot = createWorldEditSnapshot(world); snapshot.tileIndices = [2];
    world.tileAt(2, 0).extra = afterExtra;
    assert.equal(restoreWorldEditSnapshot(world, snapshot).reason, "stored-inventory-changed");
    assert.deepEqual(world.tileAt(2, 0).extra, afterExtra);
  }
});

test("unchanged stored contents allow background undo, but restoring a removed full container is rejected", () => {
  for (const [fg, full] of DISPLAY_INVENTORIES) {
    const world = LocalWorld.create("EDIT", 40, 24);
    Object.assign(world.tileAt(2, 0), { fg, extra: structuredClone(full) });
    const snapshot = createWorldEditSnapshot(world); snapshot.tileIndices = [2];
    world.tileAt(2, 0).bg = 14;
    assert.equal(restoreWorldEditSnapshot(world, snapshot).accepted, true);
    assert.equal(world.tileAt(2, 0).bg, 0); assert.deepEqual(world.tileAt(2, 0).extra, full);
    Object.assign(world.tileAt(2, 0), { fg: 0, extra: undefined });
    assert.equal(restoreWorldEditSnapshot(world, snapshot).reason, "stored-inventory-changed");
    assert.equal(world.tileAt(2, 0).fg, 0);
  }
});
