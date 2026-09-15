import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildItemLookup,
  decodeItemCatalog,
} from "../src/item-catalog.mjs";
import {
  LocalSandboxStore,
  LocalWorld,
} from "../src/local-sandbox.mjs";
import {
  applyBasicTileAction,
  applyTimedTilePunch,
  sanitizeBasicWorld,
} from "../src/sandbox-protocol.mjs";
import {
  buildSeedSpliceRecipeLookup,
  EXCLUDED_SEED_SPLICE_RESULT_IDS,
  SEED_SPLICE_RECIPE_COUNT,
  SEED_SPLICE_RECIPE_SHA256,
  SEED_SPLICE_RECIPE_SOURCE,
  SEED_SPLICE_RECIPES,
  seedSpliceRecipeKey,
} from "../src/seed-splice-recipes.mjs";
import { applySeedSplice, stageOwnedSeedSplice } from "../src/seed-splicing.mjs";
import {
  TILE_FLAG_HAS_PARENT,
  TILE_FLAG_WAS_SPLICED,
} from "../src/tile-extra.mjs";
import { TILE_FLAG_FLIPPED_X } from "../src/placement-facing.mjs";
import { RING_OF_NATURE_ITEM_ID } from "../src/seed-growth-modifiers.mjs";

const pinnedCatalog = decodeItemCatalog(
  readFileSync(
    new URL("../runtime/items-v5.33-osx.dat", import.meta.url),
  ),
);
const itemLookup = buildItemLookup(pinnedCatalog.items);
const recipeLookup = buildSeedSpliceRecipeLookup(itemLookup);
const NOW_MS = 1_000_000;

function plantedSeed(
  seedID,
  {
    ageSeconds = 0,
    bg = 14,
    parent = 0,
    flags = 0,
    fruitCount = 4,
    willSpawnSeed = true,
  } = {},
) {
  return {
    fg: seedID,
    bg,
    parent,
    flags,
    extra: {
      kind: "seed",
      placedAtMs: NOW_MS - ageSeconds * 1000,
      fruitCount,
      willSpawnSeed,
    },
  };
}

function splice(tile, heldSeedID, nowMs = NOW_MS, equippedHandItem = null) {
  return applySeedSplice(tile, itemLookup.byID.get(heldSeedID), {
    itemLookup,
    recipeLookup,
    nowMs,
    equippedHandItem,
  });
}

test("pins the compact 951-recipe stable intersection and all pinned IDs", () => {
  assert.equal(SEED_SPLICE_RECIPE_COUNT, 951);
  assert.equal(SEED_SPLICE_RECIPES.length, 951);
  assert.equal(recipeLookup.size, 951);
  assert.equal(
    SEED_SPLICE_RECIPE_SOURCE.archiveCommit,
    "5815d9af08d5457609df426afe38e763d730b304",
  );
  assert.equal(
    SEED_SPLICE_RECIPE_SOURCE.pinnedCatalogSha256,
    "399595bd7a8f14025497a2920e6e2d1125587b370c3bd9976c675e32c1ac546d",
  );

  const packed = Buffer.alloc(SEED_SPLICE_RECIPES.length * 6);
  const results = new Set();
  const pairs = new Set();
  for (let index = 0; index < SEED_SPLICE_RECIPES.length; index += 1) {
    const recipe = SEED_SPLICE_RECIPES[index];
    packed.writeUInt16LE(recipe.resultSeedID, index * 6);
    packed.writeUInt16LE(recipe.ingredientSeedID1, index * 6 + 2);
    packed.writeUInt16LE(recipe.ingredientSeedID2, index * 6 + 4);
    for (const itemID of [
      recipe.resultSeedID,
      recipe.ingredientSeedID1,
      recipe.ingredientSeedID2,
    ]) {
      assert.ok(itemID > 0 && itemID % 2 === 1, `seed ${itemID} is odd`);
      assert.equal(itemLookup.byID.get(itemID)?.type, 19, `seed ${itemID}`);
    }
    assert.notEqual(recipe.ingredientSeedID1, recipe.ingredientSeedID2);
    assert.equal(results.has(recipe.resultSeedID), false);
    results.add(recipe.resultSeedID);
    const key = seedSpliceRecipeKey(
      recipe.ingredientSeedID1,
      recipe.ingredientSeedID2,
    );
    assert.equal(pairs.has(key), false);
    pairs.add(key);
  }
  assert.equal(
    createHash("sha256").update(packed).digest("hex"),
    SEED_SPLICE_RECIPE_SHA256,
  );
  assert.equal(
    SEED_SPLICE_RECIPE_SHA256,
    "b3c56a185b8a2d9d3877fa74adc4cfe8fc377e139a07a502225ee7e0d6caef9e",
  );

  const anchors = [
    [3, 15, 13],
    [3, 11, 17],
    [15, 11, 21],
    [17, 3, 23],
    [13, 21, 25],
  ];
  for (const [first, second, result] of anchors) {
    assert.equal(recipeLookup.get(seedSpliceRecipeKey(first, second)), result);
    assert.equal(recipeLookup.get(seedSpliceRecipeKey(second, first)), result);
  }
  for (const excluded of EXCLUDED_SEED_SPLICE_RESULT_IDS) {
    assert.equal(results.has(excluded), false, `excluded result ${excluded}`);
  }
});

test("resolves either ingredient order in the tile-only splice planner", () => {
  const inventory = new Map([
    [3, 200],
    [15, 200],
  ]);
  const beforeInventory = [...inventory];

  const dirtFirst = plantedSeed(3);
  const first = splice(dirtFirst, 15);
  assert.equal(first.reason, "seed-spliced");
  assert.equal(first.resultSeedID, 13);
  assert.deepEqual(dirtFirst.extra, {
    kind: "seed",
    placedAtMs: NOW_MS,
    fruitCount: 3,
    willSpawnSeed: false,
  });

  const caveFirst = plantedSeed(15);
  const second = splice(caveFirst, 3);
  assert.equal(second.reason, "seed-spliced");
  assert.equal(caveFirst.fg, 13);
  assert.deepEqual([...inventory], beforeInventory);
});

test("Ring of Nature gives only the fresh splice result its exact initial age", () => {
  const ring = itemLookup.byID.get(RING_OF_NATURE_ITEM_ID);
  const tile = plantedSeed(3, { ageSeconds: 10 });
  const result = splice(tile, 15, NOW_MS, ring);
  const resultSeed = itemLookup.byID.get(result.resultSeedID);
  assert.equal(result.reason, "seed-spliced");
  assert.equal(result.growthModifierItemID, RING_OF_NATURE_ITEM_ID);
  assert.equal(result.growthReductionMs, resultSeed.growTime * 20);
  assert.equal(
    tile.extra.placedAtMs,
    NOW_MS - resultSeed.growTime * 20,
  );
  assert.equal(
    result.ageSeconds,
    Math.floor(resultSeed.growTime * 20 / 1_000),
  );
  assert.equal(tile.extra.willSpawnSeed, false);

  const wrongHand = plantedSeed(3, { ageSeconds: 10 });
  const unmodified = splice(
    wrongHand,
    15,
    NOW_MS,
    itemLookup.byID.get(2952),
  );
  assert.equal(unmodified.growthModifierItemID, undefined);
  assert.equal(wrongHand.extra.placedAtMs, NOW_MS);
});

test("preserves background, parent, and shared orientation while resetting state", () => {
  const tile = plantedSeed(3, {
    bg: 1872, // audited flippable background keeps the shared facing semantic
    parent: 47,
    flags: TILE_FLAG_FLIPPED_X | 0x0018,
  });
  const result = splice(tile, 15);
  assert.equal(result.changed, true);
  assert.equal(tile.fg, 13);
  assert.equal(tile.bg, 1872);
  assert.equal(tile.parent, 47);
  assert.equal(tile.flags, TILE_FLAG_FLIPPED_X | TILE_FLAG_WAS_SPLICED);
  assert.deepEqual(tile.extra, {
    kind: "seed",
    placedAtMs: NOW_MS,
    fruitCount: 3,
    willSpawnSeed: false,
  });
});

test("uses an exact immature boundary and leaves every rejection untouched", () => {
  const target = itemLookup.byID.get(3);
  assert.ok(target.growTime > 0);

  const justImmature = plantedSeed(3, {
    ageSeconds: target.growTime - 1,
  });
  assert.equal(splice(justImmature, 15).reason, "seed-spliced");

  const mature = plantedSeed(3, { ageSeconds: target.growTime });
  const matureBefore = structuredClone(mature);
  assert.equal(splice(mature, 15).reason, "splice-tree-mature");
  assert.deepEqual(mature, matureBefore);

  const third = plantedSeed(3, {
    ageSeconds: target.growTime,
    flags: TILE_FLAG_WAS_SPLICED,
  });
  const thirdBefore = structuredClone(third);
  assert.equal(splice(third, 3).reason, "splice-third-seed");
  assert.deepEqual(third, thirdBefore);

  const invalidPair = plantedSeed(3);
  const invalidBefore = structuredClone(invalidPair);
  assert.equal(splice(invalidPair, 3).reason, "splice-no-recipe");
  assert.deepEqual(invalidPair, invalidBefore);

  const invalidState = plantedSeed(3);
  delete invalidState.extra;
  const stateBefore = structuredClone(invalidState);
  assert.equal(splice(invalidState, 15).reason, "splice-invalid-seed-state");
  assert.deepEqual(invalidState, stateBefore);
});

test("serializes exact fresh spliced-seed records with and without a parent", () => {
  const world = LocalWorld.create("SPLICEWIRE", 10, 10, { itemLookup });
  Object.assign(world.tileAt(2, 2), plantedSeed(3));
  assert.equal(splice(world.tileAt(2, 2), 15).reason, "seed-spliced");
  assert.equal(
    world.serializeTile(2, 2, { nowMs: NOW_MS }).toString("hex"),
    "0d000e0000001500040000000003",
  );

  Object.assign(world.tileAt(3, 2), plantedSeed(3, { parent: 7 }));
  assert.equal(splice(world.tileAt(3, 2), 15).reason, "seed-spliced");
  const parentRecord = world.serializeTile(3, 2, { nowMs: NOW_MS });
  assert.equal(parentRecord.readUInt16LE(6), 0x0017);
  assert.equal(parentRecord.readUInt16LE(8), 7);
  assert.equal(
    parentRecord.toString("hex"),
    "0d000e00070017000700040000000003",
  );
  assert.equal(parentRecord.readUInt16LE(6) & TILE_FLAG_HAS_PARENT, 2);
});

test("persists and sanitizes the semantic splice bit, then rejects a third seed", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-splice-test-"));
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("SPLICEKEEP");
    Object.assign(
      world.tileAt(2, 2),
      plantedSeed(3, { bg: 1872, flags: TILE_FLAG_FLIPPED_X }),
    );
    assert.equal(splice(world.tileAt(2, 2), 15).reason, "seed-spliced");
    Object.assign(world.tileAt(3, 2), {
      fg: 2,
      bg: 14,
      parent: 0,
      flags: TILE_FLAG_WAS_SPLICED,
    });
    delete world.tileAt(3, 2).extra;
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup });
    const restored = secondStore.loadWorld("SPLICEKEEP");
    assert.equal(
      restored.tileAt(2, 2).flags,
      TILE_FLAG_FLIPPED_X | TILE_FLAG_WAS_SPLICED,
    );
    Object.assign(restored.tileAt(4, 2), {
      fg: 3,
      bg: 14,
      parent: 0,
      flags: TILE_FLAG_WAS_SPLICED,
    });
    delete restored.tileAt(4, 2).extra;
    sanitizeBasicWorld(restored, itemLookup, { nowMs: NOW_MS });
    assert.equal(
      restored.tileAt(2, 2).flags,
      TILE_FLAG_FLIPPED_X | TILE_FLAG_WAS_SPLICED,
    );
    assert.equal(restored.tileAt(3, 2).flags & TILE_FLAG_WAS_SPLICED, 0);
    assert.equal(restored.tileAt(4, 2).flags & TILE_FLAG_WAS_SPLICED, 0);
    assert.equal(restored.tileAt(4, 2).extra?.kind, "seed");
    const beforeThird = structuredClone(restored.tileAt(2, 2));
    assert.equal(splice(restored.tileAt(2, 2), 3).reason, "splice-third-seed");
    assert.deepEqual(restored.tileAt(2, 2), beforeThird);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("spliced results mature and harvest as their result item", () => {
  const tile = plantedSeed(3, { flags: TILE_FLAG_FLIPPED_X });
  assert.equal(splice(tile, 15).resultSeedID, 13);
  const resultSeed = itemLookup.byID.get(13);
  const harvested = applyTimedTilePunch(tile, resultSeed, {
    nowMs: NOW_MS + resultSeed.growTime * 1000,
    acceptSeedReward: () => ({ accepted: true, changed: true }),
  });
  assert.equal(harvested.reason, "seed-harvested");
  assert.equal(harvested.rewardItemID, 12);
  assert.equal(harvested.rewardAmount, 3);
  assert.equal(tile.fg, 0);
  assert.equal(tile.flags, TILE_FLAG_FLIPPED_X);
  assert.equal(tile.extra, undefined);
});

test("ordinary replacement clears splice history but keeps shared facing", () => {
  const tile = plantedSeed(3, { flags: TILE_FLAG_FLIPPED_X });
  assert.equal(splice(tile, 15).reason, "seed-spliced");
  const replaced = applyBasicTileAction(tile, itemLookup.byID.get(2));
  assert.equal(replaced.reason, "foreground");
  assert.equal(tile.fg, 2);
  assert.equal(tile.flags, TILE_FLAG_FLIPPED_X);
  assert.equal(tile.flags & TILE_FLAG_WAS_SPLICED, 0);
});

test("server handles splices before generic placement and saves before resync", () => {
  const source = readFileSync(
    new URL("../src/server.mjs", import.meta.url),
    "utf8",
  );
  const spliceStart = source.indexOf("const spliceOptions =");
  const nextHandler = source.indexOf("if (\n    item?.id === 18", spliceStart);
  const spliceBlock = source.slice(spliceStart, nextHandler);
  const genericPlacementStart = source.indexOf(
    "const ownedPlacement =",
    spliceStart,
  );
  assert.ok(spliceStart > 0);
  assert.ok(genericPlacementStart > spliceStart);
  assert.ok(spliceBlock.indexOf("session.store.saveWorld") >= 0);
  assert.ok(
    spliceBlock.indexOf("session.store.saveWorld") <
      spliceBlock.indexOf("sendTileUpdate"),
  );
  assert.match(spliceBlock, /success\.wav/);
  assert.match(spliceBlock, /stageMagicEggSplice/);
  assert.match(spliceBlock, /stageOwnedSeedSplice/);
  assert.ok(spliceBlock.indexOf("saveWorldAndPlayerState") < spliceBlock.indexOf("session.inventory = splice.inventory"));
  assert.doesNotMatch(spliceBlock, /removeCreativeStack|removeItem|inventory\.(?:set|delete)/);
});


test("owned splicing consumes the last seed in either order without mutating live inputs", () => {
  for (const [targetID, heldID] of [[3, 15], [15, 3]]) {
    const world = LocalWorld.create("SPLICE", 40, 24, { itemLookup });
    world.tileAt(3,1).fg=2;
    Object.assign(world.tileAt(3, 0), plantedSeed(targetID));
    const inventory = new Map([[heldID, 1]]), before = structuredClone(world.toJSON());
    const options = { itemLookup, recipeLookup, nowMs: NOW_MS };
    const result = stageOwnedSeedSplice(world, inventory, itemLookup.byID.get(heldID), 3, 0, options);
    assert.equal(result.changed, true);
    assert.equal(result.world.tileAt(3, 0).fg, 13);
    assert.equal(result.inventory.has(heldID), false);
    assert.deepEqual(world.toJSON(), before);
    assert.equal(inventory.get(heldID), 1);
    const empty = stageOwnedSeedSplice(world, result.inventory, itemLookup.byID.get(heldID), 3, 0, options);
    assert.equal(empty.handled, true);
    assert.equal(empty.reason, "item-not-owned");
    assert.equal(empty.world, undefined);
  }
});

test("owned splicing rejects invalid recipes, mature trees and third seeds without debit", () => {
  const options = { itemLookup, recipeLookup, nowMs: NOW_MS };
  for (const [tile, heldID, reason] of [
    [plantedSeed(3), 3, "splice-no-recipe"],
    [plantedSeed(3, { ageSeconds: itemLookup.byID.get(3).growTime }), 15, "splice-tree-mature"],
    [plantedSeed(13, { flags: TILE_FLAG_WAS_SPLICED }), 3, "splice-third-seed"],
  ]) {
    const world = LocalWorld.create("SPLICE", 40, 24, { itemLookup });
    world.tileAt(3,1).fg=2;
    Object.assign(world.tileAt(3, 0), tile);
    const inventory = new Map([[heldID, 2]]), before = structuredClone(world.toJSON());
    const result = stageOwnedSeedSplice(world, inventory, itemLookup.byID.get(heldID), 3, 0, options);
    assert.equal(result.handled, true);
    assert.equal(result.reason, reason);
    assert.equal(result.changed, false);
    assert.equal(result.inventory, undefined);
    assert.deepEqual(world.toJSON(), before);
    assert.equal(inventory.get(heldID), 2);
  }
  const world = LocalWorld.create("SPLICE", 40, 24, { itemLookup });
  assert.equal(stageOwnedSeedSplice(world, new Map(), itemLookup.byID.get(3), 3, 0, options).handled, false);
});
