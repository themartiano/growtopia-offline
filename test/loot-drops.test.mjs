import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  isSafeDroppedObjectItem,
  MAX_DROPPED_OBJECTS,
  MAX_DROPPED_OBJECT_UID,
  maximumDroppedObjectCount,
} from "../src/dropped-objects.mjs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import {
  CATALOG_ITEM_FLAG_2_GEMLESS,
  CATALOG_ITEM_FLAG_AUTOPICKUP,
  CATALOG_ITEM_FLAG_DROPLESS,
  CATALOG_ITEM_FLAG_MOD,
  CATALOG_ITEM_FLAG_PERMANENT,
  CATALOG_ITEM_FLAG_SEEDLESS,
  CATALOG_ITEM_FLAG_UNTRADEABLE,
  decideTreeWillSpawnSeed,
  DESTROYED_TILE_BLOCK_DROP_CHANCE,
  DESTROYED_TILE_SEED_DROP_CHANCE,
  DESTROYED_TILE_SEED_DROP_UPPER_BOUND,
  planDestroyedTileLoot,
  planPersistedTreeLoot,
  safeAdjacentSeedFor,
  SEED_ITEM_TYPE,
  stageDroppedObjectBatch,
  treeSeedDropSpec,
} from "../src/loot-drops.mjs";
import { TILE_FLAG_WAS_SPLICED } from "../src/tile-extra.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const itemLookup = buildItemLookup(catalogue.items);

const item = (id) => itemLookup.byID.get(id);
const dirt = item(2);
const dirtSeed = item(3);

function emptyWorld(overrides = {}) {
  return {
    width: 40,
    height: 24,
    lastDroppedObjectUID: 0,
    droppedObjects: [],
    ...overrides,
  };
}

function seedTile(
  seedItemID,
  { fruitCount = 3, willSpawnSeed = false, flags = 0 } = {},
) {
  return {
    fg: seedItemID,
    bg: 14,
    parent: 0,
    flags,
    extra: {
      kind: "seed",
      placedAtMs: 1_000,
      fruitCount,
      willSpawnSeed,
    },
  };
}

function assertSafeRewards(rewards) {
  assert.equal(Object.isFrozen(rewards), true);
  for (const reward of rewards) {
    const rewardItem = item(reward.itemID);
    assert.equal(Object.isFrozen(reward), true);
    assert.equal(isSafeDroppedObjectItem(rewardItem), true, rewardItem?.name);
    assert.equal(Number.isSafeInteger(reward.amount), true);
    assert.ok(reward.amount > 0);
  }
}

test("pins the catalogue flag and probability constants used by loot policy", () => {
  assert.equal(CATALOG_ITEM_FLAG_SEEDLESS, 0x0004);
  assert.equal(CATALOG_ITEM_FLAG_PERMANENT, 0x0008);
  assert.equal(CATALOG_ITEM_FLAG_DROPLESS, 0x0010);
  assert.equal(CATALOG_ITEM_FLAG_AUTOPICKUP, 0x0200);
  assert.equal(CATALOG_ITEM_FLAG_MOD, 0x0400);
  assert.equal(CATALOG_ITEM_FLAG_UNTRADEABLE, 0x8000);
  assert.equal(CATALOG_ITEM_FLAG_2_GEMLESS, 0x0002_0000);
  assert.equal(SEED_ITEM_TYPE, 19);
  assert.equal(DESTROYED_TILE_BLOCK_DROP_CHANCE, 1 / 12);
  assert.equal(DESTROYED_TILE_SEED_DROP_CHANCE, 1 / 4);
  assert.equal(DESTROYED_TILE_SEED_DROP_UPPER_BOUND, 1 / 3);

  assert.ok((item(578).flags & CATALOG_ITEM_FLAG_SEEDLESS) !== 0);
  assert.ok((item(202).flags & CATALOG_ITEM_FLAG_PERMANENT) !== 0);
  assert.ok((item(390).flags & CATALOG_ITEM_FLAG_DROPLESS) !== 0);
  assert.ok((item(202).flags & CATALOG_ITEM_FLAG_AUTOPICKUP) !== 0);
  assert.ok((item(8).flags & CATALOG_ITEM_FLAG_MOD) !== 0);
  assert.ok((item(18).flags & CATALOG_ITEM_FLAG_UNTRADEABLE) !== 0);
  assert.ok((item(8_622).flags2 & CATALOG_ITEM_FLAG_2_GEMLESS) !== 0);
});

test("maps every injected block-loot boundary without hidden entropy", () => {
  const justBelowBlock = DESTROYED_TILE_BLOCK_DROP_CHANCE - Number.EPSILON;
  const justBelowNoDrop =
    DESTROYED_TILE_SEED_DROP_UPPER_BOUND - Number.EPSILON;

  for (const sample of [0, justBelowBlock]) {
    assert.deepEqual(planDestroyedTileLoot(dirt, itemLookup, { sample }), {
      accepted: true,
      reason: "block-drop",
      rewards: [{ itemID: 2, amount: 1, source: "block-break" }],
    });
  }
  for (const sample of [
    DESTROYED_TILE_BLOCK_DROP_CHANCE,
    justBelowNoDrop,
  ]) {
    assert.deepEqual(planDestroyedTileLoot(dirt, itemLookup, { sample }), {
      accepted: true,
      reason: "seed-drop",
      rewards: [{ itemID: 3, amount: 1, source: "block-seed" }],
    });
  }
  assert.deepEqual(
    planDestroyedTileLoot(dirt, itemLookup, {
      sample: DESTROYED_TILE_SEED_DROP_UPPER_BOUND,
    }),
    { accepted: true, reason: "no-drop", rewards: [] },
  );
  assert.deepEqual(
    planDestroyedTileLoot(dirt, itemLookup, { sample: 0.999_999 }),
    { accepted: true, reason: "no-drop", rewards: [] },
  );
});

test("canonicalizes inputs and fails closed on flags, unsafe pairs, and entropy", () => {
  assert.equal(safeAdjacentSeedFor(dirt, itemLookup), dirtSeed);
  assert.equal(safeAdjacentSeedFor(2, itemLookup), dirtSeed);
  assert.equal(safeAdjacentSeedFor(item(14), itemLookup)?.id, 15);
  assert.equal(safeAdjacentSeedFor(dirtSeed, itemLookup), null);
  assert.equal(safeAdjacentSeedFor(item(578), itemLookup), null);
  assert.equal(safeAdjacentSeedFor(item(5_814), itemLookup), null);

  // Forged caller fields are ignored in favor of the canonical ID record.
  assert.equal(
    planDestroyedTileLoot(
      { id: 2, flags: 0xffff, maxAmount: 0 },
      itemLookup,
      { sample: 0 },
    ).reason,
    "block-drop",
  );
  assert.equal(
    decideTreeWillSpawnSeed(
      { id: 3, flags: CATALOG_ITEM_FLAG_SEEDLESS, rarity: 999 },
      itemLookup,
      { sample: 0 },
    ).willSpawnSeed,
    true,
  );

  assert.equal(
    planDestroyedTileLoot(item(8), itemLookup, { sample: 0 }).reason,
    "block-drop-ineligible",
  );
  assert.equal(
    planDestroyedTileLoot(item(578), itemLookup, {
      sample: DESTROYED_TILE_BLOCK_DROP_CHANCE,
    }).reason,
    "seed-drop-ineligible",
  );
  assert.equal(
    planDestroyedTileLoot(item(202), itemLookup, { sample: 0 }).reason,
    "permanent-item",
  );

  const autoOnly = Object.freeze({
    id: 20_000,
    flags: CATALOG_ITEM_FLAG_AUTOPICKUP,
    type: 17,
    rarity: 1,
    maxAmount: 200,
  });
  const autoSeed = Object.freeze({
    id: 20_001,
    flags: 0,
    type: SEED_ITEM_TYPE,
    rarity: 1,
    maxAmount: 200,
  });
  const autoLookup = { byID: new Map([[autoOnly.id, autoOnly], [autoSeed.id, autoSeed]]) };
  assert.equal(
    planDestroyedTileLoot(autoOnly, autoLookup, { sample: 0 }).reason,
    "creative-autopickup-retained",
  );

  for (const sample of [
    undefined,
    -Number.EPSILON,
    1,
    Number.NaN,
    Number.NEGATIVE_INFINITY,
    Number.POSITIVE_INFINITY,
    "0",
  ]) {
    const result = planDestroyedTileLoot(dirt, itemLookup, { sample });
    assert.deepEqual(result, {
      accepted: false,
      reason: "invalid-entropy",
      rewards: [],
    });
  }
  assert.equal(planDestroyedTileLoot(null, itemLookup, { sample: 0 }).accepted, false);
  assert.equal(planDestroyedTileLoot(dirt, null, { sample: 0 }).accepted, false);
  assert.equal(
    safeAdjacentSeedFor(dirt, {
      byID: new Map([[2, { ...dirt, id: 4 }], [3, dirtSeed]]),
    }),
    null,
  );
});

test("derives normal-tree seed odds from finite canonical rarity", () => {
  assert.deepEqual(treeSeedDropSpec(dirtSeed, itemLookup), {
    seedItemID: 3,
    fruitItemID: 2,
    rarity: 1,
    denominator: 5,
    threshold: 1 / 5,
  });
  assert.deepEqual(treeSeedDropSpec(item(63), itemLookup), {
    seedItemID: 63,
    fruitItemID: 62,
    rarity: 39,
    denominator: 14,
    threshold: 1 / 14,
  });
  assert.equal(treeSeedDropSpec(item(35), itemLookup), null);
  assert.equal(treeSeedDropSpec(item(19), itemLookup), null);
  assert.equal(treeSeedDropSpec(dirt, itemLookup), null);

  for (const [sample, willSpawnSeed] of [
    [0, true],
    [1 / 5 - Number.EPSILON, true],
    [1 / 5, false],
    [0.999_999, false],
  ]) {
    const result = decideTreeWillSpawnSeed(dirtSeed, itemLookup, { sample });
    assert.equal(result.accepted, true);
    assert.equal(result.willSpawnSeed, willSpawnSeed);
    assert.equal(result.denominator, 5);
    assert.equal(result.threshold, 1 / 5);
    assert.equal(Object.isFrozen(result), true);
  }

  for (const sample of [-1, 1, Number.NaN, Number.POSITIVE_INFINITY, "0"]) {
    const result = decideTreeWillSpawnSeed(dirtSeed, itemLookup, { sample });
    assert.equal(result.accepted, false);
    assert.equal(result.reason, "invalid-entropy");
    assert.equal(result.willSpawnSeed, false);
  }
  assert.deepEqual(decideTreeWillSpawnSeed(item(35), itemLookup, { sample: 0 }), {
    accepted: true,
    reason: "tree-seed-drop-ineligible",
    willSpawnSeed: false,
  });
  assert.equal(
    decideTreeWillSpawnSeed(item(19), itemLookup, { sample: 0 }).willSpawnSeed,
    false,
  );
  assert.equal(decideTreeWillSpawnSeed(dirt, itemLookup, { sample: 0 }).accepted, false);
});

test("harvests from the persisted decision without rerolling or mutating the tree", () => {
  const tile = seedTile(3, { fruitCount: 3, willSpawnSeed: true });
  const before = structuredClone(tile);
  const first = planPersistedTreeLoot(tile, itemLookup);
  const second = planPersistedTreeLoot(tile, itemLookup);
  assert.deepEqual(first, {
    accepted: true,
    reason: "tree-loot-planned",
    rewards: [
      { itemID: 2, amount: 3, source: "tree-fruit" },
      { itemID: 3, amount: 1, source: "tree-seed" },
    ],
    seedItemID: 3,
    fruitItemID: 2,
  });
  assert.deepEqual(second, first);
  assert.deepEqual(tile, before);
  assertSafeRewards(first.rewards);

  const fruitOnly = planPersistedTreeLoot(
    seedTile(3, { fruitCount: 4, willSpawnSeed: false }),
    itemLookup,
  );
  assert.deepEqual(fruitOnly.rewards, [
    { itemID: 2, amount: 4, source: "tree-fruit" },
  ]);
  assert.deepEqual(
    planPersistedTreeLoot(
      seedTile(3, { fruitCount: 0, willSpawnSeed: false }),
      itemLookup,
    ).rewards,
    [],
  );
});

test("rejects contradictory or unsafe persisted trees as one unit", () => {
  const invalidTrees = [
    seedTile(3, { fruitCount: -1 }),
    seedTile(3, { fruitCount: 5 }),
    seedTile(3, { willSpawnSeed: "yes" }),
    seedTile(3, {
      willSpawnSeed: true,
      flags: TILE_FLAG_WAS_SPLICED,
    }),
    seedTile(35, { willSpawnSeed: true }),
    seedTile(1),
    seedTile(981),
    seedTile(1_627),
    seedTile(5_815),
    seedTile(5_997),
    { ...seedTile(3), flags: -1 },
    { ...seedTile(3), fg: 2 },
    { ...seedTile(3), extra: { kind: "provider", fruitCount: 3, willSpawnSeed: false } },
  ];
  for (const tile of invalidTrees) {
    const before = structuredClone(tile);
    const result = planPersistedTreeLoot(tile, itemLookup);
    assert.equal(result.accepted, false);
    assert.deepEqual(result.rewards, []);
    assert.deepEqual(tile, before);
  }

  // Seedless/special trees may still return safe fruit when their persisted
  // seed decision is false; no unavailable farmability rule is invented.
  assert.deepEqual(
    planPersistedTreeLoot(
      seedTile(1_663, { fruitCount: 3, willSpawnSeed: false }),
      itemLookup,
    ).rewards,
    [{ itemID: 1_662, amount: 3, source: "tree-fruit" }],
  );
});

test("stages mixed rewards immutably with sequential object UIDs", () => {
  const world = emptyWorld();
  const rewards = planPersistedTreeLoot(
    seedTile(3, { fruitCount: 3, willSpawnSeed: true }),
    itemLookup,
  ).rewards;
  const worldBefore = structuredClone(world);
  const rewardsBefore = structuredClone(rewards);
  const result = stageDroppedObjectBatch(world, rewards, itemLookup, {
    x: 96.25,
    y: 128.5,
  });

  assert.equal(result.accepted, true);
  assert.equal(result.changed, true);
  assert.equal(result.reason, "object-batch-staged");
  assert.equal(result.lastDroppedObjectUID, 2);
  assert.deepEqual(result.objects, [
    { uid: 1, itemID: 2, count: 3, x: 96.25, y: 128.5, flags: 0 },
    { uid: 2, itemID: 3, count: 1, x: 96.25, y: 128.5, flags: 0 },
  ]);
  assert.deepEqual(result.droppedObjects, result.objects);
  assert.deepEqual(world, worldBefore);
  assert.deepEqual(rewards, rewardsBefore);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.objects), true);
  assert.equal(Object.isFrozen(result.droppedObjects), true);
  assert.equal(result.objects.every(Object.isFrozen), true);
});

test("splits aggregate counts by catalogue maximum before staging", () => {
  const result = stageDroppedObjectBatch(
    emptyWorld(),
    [{ itemID: 1_662, amount: 3, source: "tree-fruit" }],
    itemLookup,
    { x: 64, y: 64 },
  );
  assert.equal(maximumDroppedObjectCount(item(1_662)), 1);
  assert.equal(result.accepted, true);
  assert.deepEqual(
    result.objects.map(({ uid, itemID, count }) => ({ uid, itemID, count })),
    [
      { uid: 1, itemID: 1_662, count: 1 },
      { uid: 2, itemID: 1_662, count: 1 },
      { uid: 3, itemID: 1_662, count: 1 },
    ],
  );

  const stacked = stageDroppedObjectBatch(
    emptyWorld(),
    [{ itemID: 2, amount: 401 }],
    itemLookup,
    { x: 64, y: 64 },
  );
  assert.deepEqual(stacked.objects.map((object) => object.count), [200, 200, 1]);
});

test("preflights object capacity and UID space with no partial after-image", () => {
  const existing = Array.from({ length: MAX_DROPPED_OBJECTS - 1 }, (_, index) => ({
    uid: index + 1,
    itemID: 2,
    count: 1,
    x: 0,
    y: 0,
    flags: 0,
  }));
  const nearlyFull = emptyWorld({
    lastDroppedObjectUID: existing.length,
    droppedObjects: existing,
  });
  const before = structuredClone(nearlyFull);
  const capacity = stageDroppedObjectBatch(
    nearlyFull,
    [{ itemID: 2, amount: 1 }, { itemID: 3, amount: 1 }],
    itemLookup,
    { x: 64, y: 64 },
  );
  assert.deepEqual(capacity, {
    accepted: false,
    changed: false,
    reason: "object-limit",
    requiredObjects: 2,
    availableObjects: 1,
  });
  assert.equal("objects" in capacity, false);
  assert.equal("droppedObjects" in capacity, false);
  assert.deepEqual(nearlyFull, before);

  const uid = stageDroppedObjectBatch(
    emptyWorld({ lastDroppedObjectUID: MAX_DROPPED_OBJECT_UID - 1 }),
    [{ itemID: 2, amount: 1 }, { itemID: 3, amount: 1 }],
    itemLookup,
    { x: 64, y: 64 },
  );
  assert.deepEqual(uid, {
    accepted: false,
    changed: false,
    reason: "uid-exhausted",
    requiredObjects: 2,
    availableUIDs: 1,
  });
  assert.equal("objects" in uid, false);
});

test("batch staging rejects malformed state, rewards, and positions before mutation", () => {
  const world = emptyWorld();
  const before = structuredClone(world);
  const cases = [
    [null, [{ itemID: 2, amount: 1 }], itemLookup, { x: 64, y: 64 }, "invalid-world"],
    [world, null, itemLookup, { x: 64, y: 64 }, "invalid-rewards"],
    [world, [{ itemID: 2, amount: 1 }], null, { x: 64, y: 64 }, "invalid-catalogue"],
    [world, [{ itemID: 0, amount: 1 }], itemLookup, { x: 64, y: 64 }, "invalid-reward"],
    [world, [{ itemID: 5_814, amount: 1 }], itemLookup, { x: 64, y: 64 }, "invalid-reward"],
    [world, [{ itemID: 2, amount: 0 }], itemLookup, { x: 64, y: 64 }, "invalid-reward"],
    [world, [{ itemID: 2, amount: 1.5 }], itemLookup, { x: 64, y: 64 }, "invalid-reward"],
    [world, [{ itemID: 2, amount: 1 }, { itemID: -1, amount: 1 }], itemLookup, { x: 64, y: 64 }, "invalid-reward"],
    [world, [{ itemID: 2, amount: Number.MAX_SAFE_INTEGER }], itemLookup, { x: 64, y: 64 }, "object-limit"],
    [world, [{ itemID: 2, amount: 1 }], itemLookup, { x: -9, y: 64 }, "invalid-position"],
    [world, [{ itemID: 2, amount: 1 }], itemLookup, { x: 64, y: 24 * 32 }, "invalid-position"],
  ];
  for (const [target, rewards, lookup, position, reason] of cases) {
    const result = stageDroppedObjectBatch(target, rewards, lookup, position);
    assert.equal(result.accepted, false);
    assert.equal(result.changed, false);
    assert.equal(result.reason, reason);
    assert.equal("objects" in result, false);
    assert.deepEqual(world, before);
  }

  const empty = stageDroppedObjectBatch(world, [], itemLookup);
  assert.deepEqual(empty, {
    accepted: true,
    changed: false,
    reason: "empty-object-batch",
    objects: [],
    lastDroppedObjectUID: 0,
    droppedObjects: [],
  });
});

test("exhaustively pins safe loot coverage for the bundled v22 catalogue", () => {
  assert.equal(catalogue.version, 22);
  assert.equal(catalogue.itemCount, 15_796);

  let safeAdjacentSeedCount = 0;
  let normalTreeSeedSpecCount = 0;
  let blockRewardCount = 0;
  let seedRewardCount = 0;
  let immatureSeedRewardCount = 0;
  let safeHarvestPairCount = 0;
  const unsafeHarvestSeedIDs = [];

  for (const catalogueItem of catalogue.items) {
    const adjacent = safeAdjacentSeedFor(catalogueItem, itemLookup);
    if (adjacent) {
      safeAdjacentSeedCount += 1;
      assert.equal(adjacent.id, catalogueItem.id + 1);
      assert.equal(adjacent.type, SEED_ITEM_TYPE);
      assert.equal(isSafeDroppedObjectItem(catalogueItem), true);
      assert.equal(isSafeDroppedObjectItem(adjacent), true);
    }

    const treeSpec = treeSeedDropSpec(catalogueItem, itemLookup);
    if (treeSpec) {
      normalTreeSeedSpecCount += 1;
      assert.equal(catalogueItem.type, SEED_ITEM_TYPE);
      assert.equal(isSafeDroppedObjectItem(catalogueItem), true);
      assert.equal(isSafeDroppedObjectItem(item(treeSpec.fruitItemID)), true);
      assert.ok(treeSpec.denominator >= 5);
      assert.ok(treeSpec.threshold > 0 && treeSpec.threshold <= 1 / 5);
    }

    const block = planDestroyedTileLoot(catalogueItem, itemLookup, { sample: 0 });
    const seed = planDestroyedTileLoot(catalogueItem, itemLookup, {
      sample: DESTROYED_TILE_BLOCK_DROP_CHANCE,
    });
    assert.equal(block.accepted, true);
    assert.equal(seed.accepted, true);
    assertSafeRewards(block.rewards);
    assertSafeRewards(seed.rewards);
    blockRewardCount += block.rewards.filter(r => r.source === "block-break").length;
    seedRewardCount += seed.rewards.filter(r => r.source === "block-seed").length;
    immatureSeedRewardCount += block.rewards.filter(r => r.source === "immature-tree-seed").length;

    if (catalogueItem.type === SEED_ITEM_TYPE) {
      const harvest = planPersistedTreeLoot(
        seedTile(catalogueItem.id, {
          fruitCount: 3,
          willSpawnSeed: false,
        }),
        itemLookup,
      );
      if (harvest.accepted) {
        safeHarvestPairCount += 1;
        assertSafeRewards(harvest.rewards);
      } else {
        unsafeHarvestSeedIDs.push(catalogueItem.id);
      }
    }
  }

  // These counts intentionally fail when a catalogue update changes the
  // proven-safe surface; the new records then need an explicit audit.
  assert.equal(safeAdjacentSeedCount, 903);
  assert.equal(normalTreeSeedSpecCount, 805);
  assert.equal(blockRewardCount, 1_401);
  assert.equal(seedRewardCount, 875);
  assert.equal(immatureSeedRewardCount, 1_199);
  assert.equal(safeHarvestPairCount, 7_893);
  assert.deepEqual(unsafeHarvestSeedIDs, [1, 981, 1_627, 5_815, 5_997]);
});

test("merged rewards can fill existing objects with no free slot or UID", () => {
  const world = emptyWorld();
  world.droppedObjects = Array.from({length: MAX_DROPPED_OBJECTS}, (_, index) => ({
    uid: index + 1, itemID: 2, count: index === 0 ? 199 : 200, x: 64, y: 64, flags: index === 0 ? 0 : 4,
  }));
  world.lastDroppedObjectUID = MAX_DROPPED_OBJECT_UID;
  const before = structuredClone(world);
  const result = stageDroppedObjectBatch(world, [{itemID:2,amount:1}], itemLookup, {x:64,y:64,merge:true});
  assert.equal(result.accepted,true);
  assert.equal(result.changed,true);
  assert.equal(result.objects.length,0);
  assert.equal(result.modifiedObjects.length,1);
  assert.equal(result.modifiedObjects[0].count,200);
  assert.equal(result.lastDroppedObjectUID,MAX_DROPPED_OBJECT_UID);
  const rejected = stageDroppedObjectBatch(world, [{itemID:2,amount:2}], itemLookup, {x:64,y:64,merge:true});
  assert.equal(rejected.accepted,false);
  assert.equal(rejected.reason,"object-limit");
  assert.equal(rejected.droppedObjects,undefined);
  assert.deepEqual(world,before);
});
