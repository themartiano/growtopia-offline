import assert from "node:assert/strict";
import test from "node:test";
import { LocalWorld } from "../src/local-sandbox.mjs";
import {
  AREA_LOCK_CAPACITY,
  applyAreaLockOwnership,
  buildDiamondLockConversionDialog,
  convertLockCurrency,
  isAreaLockItemID,
  isWorldLockItemID,
  LOCK_CURRENCY_ACTION,
  lockPlacementKind,
  ownerForTile,
  releaseAreaLockOwnership,
  repairLockOwnership,
} from "../src/lock-behavior.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import {
  createWorldLockExtra,
  LOCK_ITEM_IDS,
  TILE_FLAG_HAS_PARENT,
  WORLD_LOCK_STYLE_ITEM_IDS,
} from "../src/tile-extra.mjs";

const WORLD_LOCK_IDS = [
  242, 1796, 2408, 2950, 4428, 4802, 5260, 5980, 7188, 8470, 9640,
  10410, 11550, 11586, 11902, 12654, 13200, 13636, 14296, 14536, 14538,
];

function installAreaLock(world, itemID, x = 20, y = 10) {
  const tile = world.tileAt(x, y);
  Object.assign(tile, {
    fg: itemID,
    parent: 0,
    flags: 0,
    extra: createWorldLockExtra({ ownerUserID: 1 }),
  });
  return {
    index: x + y * world.width,
    tile,
    result: applyAreaLockOwnership(world, x, y),
  };
}

test("all four area-lock families claim exactly their audited capacities", () => {
  assert.deepEqual([...AREA_LOCK_CAPACITY], [
    [202, 10],
    [204, 48],
    [206, 200],
    [4994, 200],
  ]);

  for (const [itemID, capacity] of AREA_LOCK_CAPACITY) {
    const world = LocalWorld.create(`AREA${itemID}`);
    const { index, tile, result } = installAreaLock(world, itemID);
    assert.equal(result.accepted, true, `lock ${itemID}`);
    assert.equal(result.reason, "area-locked", `lock ${itemID}`);
    assert.equal(result.lockedTileIndices.length, capacity, `lock ${itemID}`);
    assert.equal(new Set(result.lockedTileIndices).size, capacity, `lock ${itemID}`);
    assert.equal(result.lockedTileIndices.includes(index), false, `lock ${itemID}`);
    assert.equal(tile.parent, 0, `lock ${itemID}`);
    assert.ok(
      result.lockedTileIndices.every(
        (childIndex) => world.tiles[childIndex].parent === index,
      ),
      `lock ${itemID}`,
    );
    assert.ok(
      result.lockedTileIndices.every(
        (childIndex) => ownerForTile(world, world.tiles[childIndex]) === 1,
      ),
      `lock ${itemID}`,
    );
  }
});

test("area-lock parents survive schema-3 JSON and use exact duplicated parent framing", () => {
  const world = LocalWorld.create("PARENTWIRE");
  const { index, result } = installAreaLock(world, 202, 5, 5);
  const childIndex = result.lockedTileIndices[0];
  const childX = childIndex % world.width;
  const childY = Math.floor(childIndex / world.width);
  const wire = world.serializeTile(childX, childY);

  assert.equal(wire.length, 10);
  assert.equal(wire.readUInt16LE(4), index);
  assert.equal(wire.readUInt16LE(6) & TILE_FLAG_HAS_PARENT, TILE_FLAG_HAS_PARENT);
  assert.equal(wire.readUInt16LE(8), index);

  const restored = LocalWorld.fromJSON(world.toJSON());
  assert.equal(restored.tiles[childIndex].parent, index);
  assert.ok(restored.serializeTile(childX, childY).equals(wire));
  assert.equal(restored.tiles[index].extra.ownerUserID, 1);
});

test("area-lock ownership can be released and deterministically repaired", () => {
  const world = LocalWorld.create("REAPPLY");
  const { index, result } = installAreaLock(world, 204, 10, 6);
  const expected = result.lockedTileIndices;
  assert.equal(expected.length, 48);

  assert.deepEqual(releaseAreaLockOwnership(world, index), [...expected].sort((a, b) => a - b));
  assert.ok(expected.every((childIndex) => world.tiles[childIndex].parent === 0));

  const staleIndex = world.tiles.length - 1;
  world.tiles[staleIndex].parent = index;
  const repaired = repairLockOwnership(world);
  const repairedArea = repaired.areaLocks.find((entry) => entry.index === index);
  assert.ok(repairedArea);
  assert.deepEqual(repairedArea.lockedTileIndices, expected);
  assert.equal(world.tiles[staleIndex].parent, 0);
  assert.ok(expected.every((childIndex) => world.tiles[childIndex].parent === index));

  const releasedAgain = releaseAreaLockOwnership(world, index);
  assert.equal(releasedAgain.length, 48);
  assert.ok(world.tiles.every((tile) => tile.parent !== index));
});

test("the 21 world-lock styles are unique, disjoint from area locks, and mutually exclusive", () => {
  assert.equal(new Set(WORLD_LOCK_IDS).size, 21);
  assert.deepEqual([...WORLD_LOCK_STYLE_ITEM_IDS].sort((a, b) => a - b), [...WORLD_LOCK_IDS].sort((a, b) => a - b));
  assert.equal(LOCK_ITEM_IDS.size, WORLD_LOCK_IDS.length + AREA_LOCK_CAPACITY.size);

  for (let position = 0; position < WORLD_LOCK_IDS.length; position += 1) {
    const itemID = WORLD_LOCK_IDS[position];
    assert.equal(isWorldLockItemID(itemID), true);
    assert.equal(isAreaLockItemID(itemID), false);
    assert.equal(lockPlacementKind(itemID), "world");

    const world = LocalWorld.create(`WORLDLOCK${position}`);
    const first = world.tileAt(4, 4);
    const second = world.tileAt(6, 4);
    const firstResult = applyBasicTileAction(first, { id: itemID, type: 3 }, { world });
    assert.equal(firstResult.reason, "world-lock", `lock ${itemID}`);
    assert.equal(first.extra.ownerUserID, 1, `lock ${itemID}`);
    assert.equal(ownerForTile(world, second), 1, `lock ${itemID}`);

    const nextID = WORLD_LOCK_IDS[(position + 1) % WORLD_LOCK_IDS.length];
    assert.deepEqual(
      applyBasicTileAction(second, { id: nextID, type: 3 }, { world }),
      { changed: false, supported: false, reason: "world-lock-exists" },
      `existing ${itemID}, attempted ${nextID}`,
    );
  }

  for (const itemID of AREA_LOCK_CAPACITY.keys()) {
    assert.equal(isAreaLockItemID(itemID), true);
    assert.equal(isWorldLockItemID(itemID), false);
    assert.equal(lockPlacementKind(itemID), "area");
  }
});

test("explicit lock conversions cover WL, DL, and BGL in both directions", () => {
  const cases = [
    {
      initial: [[242, 100]],
      action: LOCK_CURRENCY_ACTION.COMPRESS_WORLD_LOCKS,
      expected: [[1796, 1]],
      sourceID: 242,
      sourceAmount: 100,
      targetID: 1796,
      targetAmount: 1,
    },
    {
      initial: [[1796, 1]],
      action: LOCK_CURRENCY_ACTION.SHATTER_DIAMOND_LOCK,
      expected: [[242, 100]],
      sourceID: 1796,
      sourceAmount: 1,
      targetID: 242,
      targetAmount: 100,
    },
    {
      initial: [[1796, 100]],
      action: LOCK_CURRENCY_ACTION.COMPRESS_DIAMOND_LOCKS,
      expected: [[7188, 1]],
      sourceID: 1796,
      sourceAmount: 100,
      targetID: 7188,
      targetAmount: 1,
    },
    {
      initial: [[7188, 1]],
      action: LOCK_CURRENCY_ACTION.SHATTER_BLUE_GEM_LOCK,
      expected: [[1796, 100]],
      sourceID: 7188,
      sourceAmount: 1,
      targetID: 1796,
      targetAmount: 100,
    },
  ];

  for (const conversion of cases) {
    const inventory = new Map(conversion.initial);
    const result = convertLockCurrency(inventory, conversion.action);
    assert.deepEqual(result, {
      handled: true,
      changed: true,
      sourceID: conversion.sourceID,
      sourceAmount: conversion.sourceAmount,
      targetID: conversion.targetID,
      targetAmount: conversion.targetAmount,
      reason: "lock-currency-converted",
    });
    assert.deepEqual([...inventory], conversion.expected);
  }
});

test("lock conversions are atomic on insufficient input or a full destination stack", () => {
  const insufficient = new Map([[242, 99]]);
  assert.deepEqual(
    convertLockCurrency(insufficient, LOCK_CURRENCY_ACTION.COMPRESS_WORLD_LOCKS),
    { handled: true, changed: false, reason: "not-enough-locks" },
  );
  assert.deepEqual([...insufficient], [[242, 99]]);

  const fullDestination = new Map([
    [7188, 1],
    [1796, 150],
  ]);
  assert.deepEqual(
    convertLockCurrency(fullDestination, LOCK_CURRENCY_ACTION.SHATTER_BLUE_GEM_LOCK),
    { handled: true, changed: false, reason: "target-stack-full" },
  );
  assert.deepEqual([...fullDestination], [
    [7188, 1],
    [1796, 150],
  ]);

  assert.deepEqual(convertLockCurrency(new Map(), "not-an-action"), {
    handled: false,
    changed: false,
    reason: "unknown-lock-conversion",
  });
  const dialog = buildDiamondLockConversionDialog(100);
  assert.match(dialog, /compress_diamond_locks/);
  assert.match(dialog, /shatter_diamond_lock/);
});
