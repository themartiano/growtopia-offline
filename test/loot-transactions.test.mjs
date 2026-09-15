import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import {
  MAX_DROPPED_OBJECTS,
  MAX_DROPPED_OBJECT_UID,
} from "../src/dropped-objects.mjs";
import {
  applyOrdinarySeedPlacement,
  stageMatureTreeHarvest,
  stageOrdinaryFistBreak,
  autoPickupPunchNeedsSpace,
  stageProviderHarvest,
} from "../src/loot-transactions.mjs";
import {
  createWorldLockExtra,
  TILE_FLAG_WAS_SPLICED,
  TILE_FLAG_WILL_SPAWN_SEEDS_TOO,
} from "../src/tile-extra.mjs";
import { createStorageExtra } from "../src/storage-extra.mjs";
import {
  RING_OF_NATURE_ITEM_ID,
} from "../src/seed-growth-modifiers.mjs";
import {
  DREAMCATCHER_STAFF_ITEM_ID,
  FUEL_PACK_ITEM_ID,
  HAND_SCYTHE_ITEM_ID,
  HARVESTER_ITEM_IDS,
  TEA_BASKET_BODY_PART,
  TEA_BASKET_ITEM_ID,
} from "../src/tree-harvest-modifiers.mjs";
import {
  isClientInventorySafeItem,
  MAX_LEGACY_INVENTORY_ENTRIES,
} from "../src/sandbox-protocol.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const itemLookup = buildItemLookup(catalogue.items);
const item = (id) => itemLookup.byID.get(id);

function world(name = "LOOTTX") {
  return LocalWorld.create(name, 10, 10, { itemLookup });
}

test("provider harvest stages a complete reward without changing live inventory or charge", () => {
  const target = world("PROVIDERTX");
  Object.assign(target.tileAt(2, 2), {
    fg: 3888, bg: 14, parent: 0, flags: 1,
    extra: { kind: "provider", placedAtMs: 1_000 },
  });
  const inventory = new Map([[3890, 198]]);
  const before = target.toJSON();
  const nowMs = 1_000 + 259_200_000;
  const staged = stageProviderHarvest(target, 2, 2, itemLookup, {
    inventory, nowMs, equippedHandItem: item(3914),
  });
  assert.equal(staged.changed, true);
  assert.equal(staged.inventory.get(3890), 198);
  assert.equal(staged.objects.length, 1);
  assert.equal(staged.objects[0].itemID, 3890);
  assert.equal(staged.objects[0].count, 2);
  assert.equal(staged.afterWorld.tileAt(2, 2).extra.placedAtMs, nowMs);
  assert.equal(inventory.get(3890), 198);
  assert.deepEqual(target.toJSON(), before);
  assert.equal(stageProviderHarvest(staged.afterWorld, 2, 2, itemLookup, {
    inventory: staged.inventory, nowMs: nowMs + 1,
  }).reason, "provider-charging");
  target.lastDroppedObjectUID = MAX_DROPPED_OBJECT_UID;
  const exhaustedBefore = target.toJSON();
  inventory.set(3890, 199);
  const rejected = stageProviderHarvest(target, 2, 2, itemLookup, {
    inventory, nowMs, equippedHandItem: item(3914),
  });
  assert.equal(rejected.changed, false);
  assert.equal(rejected.reason, "provider-reward-rejected");
  assert.equal(inventory.get(3890), 199);
  assert.equal(rejected.rewardReason, "uid-exhausted");
  assert.deepEqual(target.toJSON(), exhaustedBefore);
});

test("all eight supported providers drop collectible rewards even with full reward stacks", () => {
  for (const [providerID, rewardID] of [[866, 868], [872, 874], [1044, 868], [1632, 1634],
    [2798, 822], [3888, 3890], [5116, 5114], [928, 918]]) {
    const target = world();
    Object.assign(target.tileAt(2, 2), {
      fg: providerID, extra: { kind: "provider", placedAtMs: 1_000 },
    });
    const inventory = new Map([[rewardID, 200]]);
    const before = target.toJSON();
    const result = stageProviderHarvest(target, 2, 2, itemLookup, {
      inventory, nowMs: 1_000 + item(providerID).growTime * 1000,
      rewardSample: 0, positionSamples: [0, 0.999],
    });
    assert.equal(result.changed, true, item(providerID).name);
    assert.deepEqual(result.inventory, inventory);
    assert.equal(result.objects.length, 1);
    assert.deepEqual([result.objects[0].itemID, result.objects[0].count,
      result.objects[0].x, result.objects[0].y], [rewardID, 1, 64, 79]);
    assert.deepEqual(target.toJSON(), before);
  }
});

test("provider drops merge into world stacks, with no new UID needed when the reward fits", () => {
  const target = world();
  Object.assign(target.tileAt(2, 2), {
    fg: 3888, extra: { kind: "provider", placedAtMs: 1_000 },
  });
  target.lastDroppedObjectUID = MAX_DROPPED_OBJECT_UID;
  target.droppedObjects = [{ uid: 1, itemID: 3890, count: 198, x: 68, y: 68, flags: 0 }];
  const before = target.toJSON();
  const result = stageProviderHarvest(target, 2, 2, itemLookup, {
    inventory: new Map([[3890, 200]]), nowMs: 259_201_000, equippedHandItem: item(3914),
  });
  assert.equal(result.changed, true);
  assert.equal(result.objects.length, 0);
  assert.equal(result.modifiedObjects[0].count, 200);
  assert.equal(result.afterWorld.lastDroppedObjectUID, MAX_DROPPED_OBJECT_UID);
  assert.deepEqual(target.toJSON(), before);
  target.droppedObjects[0].count = 199;
  const overflowBefore = target.toJSON();
  const overflow = stageProviderHarvest(target, 2, 2, itemLookup, {
    inventory: new Map(), nowMs: 259_201_000, equippedHandItem: item(3914),
  });
  assert.equal(overflow.changed, false);
  assert.equal(overflow.rewardReason, "uid-exhausted");
  assert.deepEqual(target.toJSON(), overflowBefore);
});

test("unsupported provider harvests and invalid coordinates preserve their source state", () => {
  const target = world("PROVIDERNO");
  Object.assign(target.tileAt(2, 2), {
    fg: 1008, flags: 0, extra: { kind: "provider", placedAtMs: 1_000 },
  });
  const before = target.toJSON();
  const inventory = new Map();
  assert.equal(stageProviderHarvest(target, 2, 2, itemLookup, {
    inventory, nowMs: 100_000_000,
  }).reason, "provider-reward-unsupported");
  assert.equal(stageProviderHarvest(target, -1, 2, itemLookup, { inventory }).changed, false);
  assert.equal(stageProviderHarvest(target, 2, 2, itemLookup, { inventory: [] }).changed, false);
  assert.deepEqual(target.toJSON(), before);
  assert.equal(inventory.size, 0);
});

test("provider journal failure preserves live state and a later commit survives reload", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-provider-commit-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup });
    const target = store.loadWorld("PROVIDERWRITE");
    Object.assign(target.tileAt(2, 2), {
      fg: 866, bg: 14, parent: 0, flags: 0,
      extra: { kind: "provider", placedAtMs: 1_000 },
    });
    const inventory = new Map([[868, 1]]);
    store.saveWorldAndPlayerState(target, { inventory });
    const nowMs = 1_000 + 86_400_000;
    const staged = stageProviderHarvest(target, 2, 2, itemLookup, { inventory, nowMs });
    assert.equal(staged.changed, true);
    const blockedWrite = `${store.transactionJournalPath()}.tmp`;
    mkdirSync(blockedWrite);
    assert.throws(() => store.saveWorldAndPlayerState(staged.afterWorld, { inventory: staged.inventory }));
    assert.equal(store.loadWorld("PROVIDERWRITE").tileAt(2, 2).extra.placedAtMs, 1_000);
    assert.equal(inventory.get(868), 1);
    assert.equal(store.loadPlayerState([]).inventory.get(868), 1);
    rmSync(blockedWrite, { recursive: true });
    store.saveWorldAndPlayerState(staged.afterWorld, { inventory: staged.inventory });
    const restored = new LocalSandboxStore(directory, { itemLookup });
    assert.equal(restored.loadWorld("PROVIDERWRITE").tileAt(2, 2).extra.placedAtMs, nowMs);
    assert.equal(restored.loadPlayerState([]).inventory.get(868), 1);
    assert.equal(restored.loadWorld("PROVIDERWRITE").droppedObjects.find(object => object.itemID === 868)?.count, 1);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("provider drop and timer recover together after either durable after-image write fails", () => {
  for (const phase of ["world", "player"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-provider-recover-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup });
      const target = store.loadWorld("PROVIDERRECOVER");
      Object.assign(target.tileAt(2, 2), {
        fg: 928, extra: { kind: "provider", placedAtMs: 1_000 },
      });
      store.saveWorldAndPlayerState(target, { inventory: new Map([[918, 200]]), gems: 321 });
      const player = store.loadPlayerState(), before = target.toJSON();
      const staged = stageProviderHarvest(target, 2, 2, itemLookup, {
        inventory: player.inventory, nowMs: 43_201_000, rewardSample: 0,
      });
      assert.equal(staged.changed, true);
      const blocked = (phase === "world" ? store.worldPath(target.name) : join(directory, "player.json")) + ".tmp";
      mkdirSync(blocked);
      assert.throws(() => store.saveWorldAndPlayerState(staged.afterWorld, { ...player, inventory: staged.inventory }));
      assert.deepEqual(target.toJSON(), before);
      rmSync(blocked, { recursive: true });
      const reopened = new LocalSandboxStore(directory, { itemLookup });
      assert.equal(reopened.recoverPendingTransaction().recovered, true);
      assert.deepEqual(reopened.loadWorld(target.name).toJSON(), staged.afterWorld.toJSON());
      assert.deepEqual(reopened.loadPlayerState(), player);
      assert.equal(stageProviderHarvest(reopened.loadWorld(target.name), 2, 2, itemLookup, {
        inventory: player.inventory, nowMs: 43_201_001, rewardSample: 0.9,
      }).reason, "provider-charging");
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});

test("ordinary seed placement persists one explicit decision and rejects bad entropy", () => {
  const target = world("SEEDDECISION");
  const first = target.tileAt(2, 2);
  const planted = applyOrdinarySeedPlacement(first, item(3), {
    world: target,
    itemLookup,
    sample: 0,
    nowMs: 10_000,
  });
  assert.equal(planted.accepted, true);
  assert.equal(planted.decision.willSpawnSeed, true);
  assert.equal(first.extra.willSpawnSeed, true);
  assert.ok(
    (target.serializeTile(2, 2).readUInt16LE(6) &
      TILE_FLAG_WILL_SPAWN_SEEDS_TOO) !== 0,
  );

  const restored = LocalWorld.fromJSON(target.toJSON(), { itemLookup });
  assert.equal(restored.tileAt(2, 2).extra.willSpawnSeed, true);

  const second = target.tileAt(3, 2);
  applyOrdinarySeedPlacement(second, item(3), {
    world: target,
    itemLookup,
    sample: 1 / 5,
    nowMs: 10_000,
  });
  assert.equal(second.extra.willSpawnSeed, false);

  const invalid = target.tileAt(4, 2);
  const before = structuredClone(invalid);
  const refused = applyOrdinarySeedPlacement(invalid, item(3), {
    world: target,
    itemLookup,
    sample: 1,
    nowMs: 10_000,
  });
  assert.equal(refused.accepted, false);
  assert.equal(refused.reason, "invalid-seed-drop-decision");
  assert.deepEqual(invalid, before);
});

test("ordinary planting applies Ring of Nature without changing its drop decision", () => {
  const target = world("NATUREPLANT");
  const nowMs = 1_000_000;
  const seed = item(3);
  const ring = item(RING_OF_NATURE_ITEM_ID);
  const withRing = target.tileAt(2, 2);
  const modified = applyOrdinarySeedPlacement(withRing, seed, {
    world: target,
    itemLookup,
    sample: 0,
    nowMs,
    equippedHandItem: ring,
  });
  assert.equal(modified.accepted, true);
  assert.equal(modified.decision.willSpawnSeed, true);
  assert.equal(modified.growthModifierItemID, RING_OF_NATURE_ITEM_ID);
  assert.equal(modified.growthReductionMs, seed.growTime * 20);
  assert.deepEqual(withRing.extra, {
    kind: "seed",
    placedAtMs: nowMs - seed.growTime * 20,
    fruitCount: 3,
    willSpawnSeed: true,
  });
  const restored = LocalWorld.fromJSON(target.toJSON(), { itemLookup });
  assert.deepEqual(restored.tileAt(2, 2).extra, withRing.extra);

  const bare = target.tileAt(3, 2);
  const unmodified = applyOrdinarySeedPlacement(bare, seed, {
    world: target,
    itemLookup,
    sample: 0,
    nowMs,
  });
  assert.equal(unmodified.growthModifierItemID, undefined);
  assert.equal(unmodified.decision.willSpawnSeed, true);
  assert.equal(bare.extra.placedAtMs, nowMs);
  assert.equal(bare.extra.willSpawnSeed, withRing.extra.willSpawnSeed);
});

test("mature tree removal and persisted fruit/seed objects share one after-image", () => {
  const target = world("TREEOBJECTS");
  const nowMs = 5_000_000;
  Object.assign(target.tileAt(2, 2), {
    fg: 3,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs - item(3).growTime * 1_000,
      fruitCount: 3,
      willSpawnSeed: true,
    },
  });
  const before = structuredClone(target.toJSON());
  const harvest = stageMatureTreeHarvest(target, 2, 2, itemLookup, {
    nowMs,
    positionSamples: [0, 0, 0.999, 0.999],
  });

  assert.equal(harvest.accepted, true);
  assert.equal(harvest.changed, true);
  assert.equal(harvest.reason, "tree-harvest-staged");
  assert.deepEqual(target.toJSON(), before, "authoritative input is unchanged");
  assert.equal(harvest.afterWorld.tileAt(2, 2).fg, 0);
  assert.deepEqual(
    harvest.objects.map(({ uid, itemID, count, x, y }) => ({
      uid,
      itemID,
      count,
      x,
      y,
    })),
    [
      { uid: 1, itemID: 2, count: 3, x: 64, y: 64 },
      { uid: 2, itemID: 3, count: 1, x: 79, y: 79 },
    ],
  );
  assert.deepEqual(harvest.afterWorld.droppedObjects, harvest.objects);
});

test("Hand Scythe doubles only fruit while preserving the persisted seed reward", () => {
  const nowMs = 1_100_000_000;
  const scythe = item(HAND_SCYTHE_ITEM_ID);
  const eligibleSeed = item(913);
  assert.equal(eligibleSeed.rarity, 99);
  const eligible = world("SCYTHE99");
  Object.assign(eligible.tileAt(2, 2), {
    fg: eligibleSeed.id,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs - eligibleSeed.growTime * 1_000,
      fruitCount: 3,
      willSpawnSeed: true,
    },
  });
  const doubled = stageMatureTreeHarvest(eligible, 2, 2, itemLookup, {
    nowMs,
    positionSamples: [0, 0, 0, 0],
    equippedHandItem: scythe,
  });
  assert.equal(doubled.changed, true);
  assert.equal(doubled.modifierItemID, HAND_SCYTHE_ITEM_ID);
  assert.equal(doubled.fruitMultiplier, 2);
  assert.deepEqual(doubled.rewards, [
    { itemID: eligibleSeed.id - 1, amount: 6, source: "tree-fruit" },
    { itemID: eligibleSeed.id, amount: 1, source: "tree-seed" },
  ]);

  const boundarySeed = item(263);
  assert.equal(boundarySeed.rarity, 100);
  const boundary = world("SCYTHE100");
  Object.assign(boundary.tileAt(2, 2), {
    fg: boundarySeed.id,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs - boundarySeed.growTime * 1_000,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  });
  const unchanged = stageMatureTreeHarvest(boundary, 2, 2, itemLookup, {
    nowMs,
    equippedHandItem: scythe,
  });
  assert.equal(unchanged.changed, true);
  assert.equal(unchanged.modifierItemID, undefined);
  assert.deepEqual(unchanged.rewards, [
    { itemID: boundarySeed.id - 1, amount: 3, source: "tree-fruit" },
  ]);
});

test("Dreamcatcher Staff adds exactly one fruit only below its two-percent boundary", () => {
  const nowMs = 1_100_000_000;
  const seed = item(913);
  const target = world("DREAMCATCHER");
  Object.assign(target.tileAt(2, 2), {
    fg: seed.id,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs - seed.growTime * 1_000,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  });

  const bonus = stageMatureTreeHarvest(target, 2, 2, itemLookup, {
    nowMs,
    positionSamples: [0, 0],
    equippedHandItem: item(DREAMCATCHER_STAFF_ITEM_ID),
    modifierSample: 0.019999,
  });
  assert.equal(bonus.changed, true);
  assert.equal(bonus.modifierItemID, DREAMCATCHER_STAFF_ITEM_ID);
  assert.equal(bonus.modifierKind, "extra-fruit-chance");
  assert.equal(bonus.fruitBonus, 1);
  assert.deepEqual(bonus.rewards, [
    { itemID: seed.id - 1, amount: 4, source: "tree-fruit" },
  ]);

  const noBonus = stageMatureTreeHarvest(target, 2, 2, itemLookup, {
    nowMs,
    positionSamples: [0, 0],
    equippedHandItem: item(DREAMCATCHER_STAFF_ITEM_ID),
    modifierSample: 0.02,
  });
  assert.equal(noBonus.changed, true);
  assert.equal(noBonus.modifierItemID, undefined);
  assert.deepEqual(noBonus.rewards, [
    { itemID: seed.id - 1, amount: 3, source: "tree-fruit" },
  ]);

  const invalid = stageMatureTreeHarvest(target, 2, 2, itemLookup, {
    nowMs,
    equippedHandItem: item(DREAMCATCHER_STAFF_ITEM_ID),
    modifierSample: Number.NaN,
  });
  assert.equal(invalid.changed, false);
  assert.equal(invalid.reason, "tree-loot-rejected");
  assert.equal(invalid.lootReason, "invalid-dreamcatcher-entropy");
  assert.equal(target.tileAt(2, 2).fg, seed.id);
});

test("Harvester fruit, Fuel Pack consumption, and tree removal share one after-image", () => {
  const nowMs = 1_100_000_000;
  const seed = item(913);
  const target = world("HARVESTER");
  Object.assign(target.tileAt(2, 2), {
    fg: seed.id,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs - seed.growTime * 1_000,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  });
  const inventory = new Map([[FUEL_PACK_ITEM_ID, 2]]);
  const clothing = { shoes: HARVESTER_ITEM_IDS[1], back: FUEL_PACK_ITEM_ID };
  const beforeWorld = structuredClone(target.toJSON());
  const harvested = stageMatureTreeHarvest(target, 2, 2, itemLookup, {
    nowMs,
    positionSamples: [0, 0],
    equippedFeetItem: item(HARVESTER_ITEM_IDS[1]),
    equippedBackItem: item(FUEL_PACK_ITEM_ID),
    inventory,
    clothing,
    harvesterSample: 0.099999,
  });

  assert.equal(harvested.changed, true);
  assert.equal(harvested.modifierKind, "harvester-fruit-multiplier");
  assert.equal(harvested.harvesterModifierItemID, HARVESTER_ITEM_IDS[1]);
  assert.equal(harvested.fruitMultiplier, 2);
  assert.equal(harvested.fuelConsumed, 1);
  assert.equal(harvested.fuelRemaining, 1);
  assert.equal(harvested.inventory.get(FUEL_PACK_ITEM_ID), 1);
  assert.equal(harvested.clothing.back, FUEL_PACK_ITEM_ID);
  assert.deepEqual(harvested.rewards, [
    { itemID: seed.id - 1, amount: 6, source: "tree-fruit" },
  ]);
  assert.equal(harvested.afterWorld.tileAt(2, 2).fg, 0);
  assert.deepEqual(target.toJSON(), beforeWorld);
  assert.deepEqual(inventory, new Map([[FUEL_PACK_ITEM_ID, 2]]));
  assert.deepEqual(clothing, { shoes: HARVESTER_ITEM_IDS[1], back: FUEL_PACK_ITEM_ID });
});

test("last Harvester fuel unequips atomically; Hand Scythe suppresses its roll", () => {
  const nowMs = 1_100_000_000;
  const seed = item(913);
  function mature(name) {
    const target = world(name);
    Object.assign(target.tileAt(2, 2), {
      fg: seed.id,
      bg: 14,
      parent: 0,
      flags: 0,
      extra: {
        kind: "seed",
        placedAtMs: nowMs - seed.growTime * 1_000,
        fruitCount: 3,
        willSpawnSeed: false,
      },
    });
    return target;
  }

  const consumed = stageMatureTreeHarvest(mature("LASTFUEL"), 2, 2, itemLookup, {
    nowMs,
    positionSamples: [0, 0],
    equippedFeetItem: item(HARVESTER_ITEM_IDS[0]),
    equippedBackItem: item(FUEL_PACK_ITEM_ID),
    inventory: new Map([[FUEL_PACK_ITEM_ID, 1]]),
    clothing: { shoes: HARVESTER_ITEM_IDS[0], back: FUEL_PACK_ITEM_ID },
    harvesterSample: 0,
  });
  assert.equal(consumed.inventory.has(FUEL_PACK_ITEM_ID), false);
  assert.equal(consumed.clothing.back, 0);

  const scythe = stageMatureTreeHarvest(mature("SCYTHEBLOCKSHARVESTER"), 2, 2, itemLookup, {
    nowMs,
    positionSamples: [0, 0],
    equippedHandItem: item(HAND_SCYTHE_ITEM_ID),
    equippedFeetItem: item(HARVESTER_ITEM_IDS[0]),
    equippedBackItem: item(FUEL_PACK_ITEM_ID),
    inventory: new Map([[FUEL_PACK_ITEM_ID, 1]]),
    clothing: { hand: HAND_SCYTHE_ITEM_ID, shoes: HARVESTER_ITEM_IDS[0], back: FUEL_PACK_ITEM_ID },
    harvesterSample: Number.NaN,
  });
  assert.equal(scythe.changed, true);
  assert.equal(scythe.modifierItemID, HAND_SCYTHE_ITEM_ID);
  assert.equal(scythe.inventory, undefined);
  assert.equal(scythe.rewards[0].amount, 6);
});

test("Dreamcatcher independently adds one after a successful Harvester double", () => {
  const nowMs = 1_100_000_000;
  const seed = item(913);
  const target = world("HARVESTERDREAM");
  Object.assign(target.tileAt(2, 2), {
    fg: seed.id,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs - seed.growTime * 1_000,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  });
  const combined = stageMatureTreeHarvest(target, 2, 2, itemLookup, {
    nowMs,
    positionSamples: [0, 0],
    equippedHandItem: item(DREAMCATCHER_STAFF_ITEM_ID),
    equippedFeetItem: item(HARVESTER_ITEM_IDS[1]),
    equippedBackItem: item(FUEL_PACK_ITEM_ID),
    inventory: new Map([[FUEL_PACK_ITEM_ID, 2]]),
    clothing: {
      hand: DREAMCATCHER_STAFF_ITEM_ID,
      shoes: HARVESTER_ITEM_IDS[1],
      back: FUEL_PACK_ITEM_ID,
    },
    dreamcatcherSample: 0,
    harvesterSample: 0,
  });
  assert.equal(combined.harvesterModifierItemID, HARVESTER_ITEM_IDS[1]);
  assert.equal(combined.dreamcatcherModifierItemID, DREAMCATCHER_STAFF_ITEM_ID);
  assert.equal(combined.fruitBonus, 1);
  assert.equal(combined.rewards[0].amount, 7);
  assert.equal(combined.inventory.get(FUEL_PACK_ITEM_ID), 1);
});

test("Hand Scythe harvest remains atomic when the second object exceeds capacity", () => {
  const nowMs = 1_100_000_000;
  const seed = item(913);
  const target = world("SCYTHEATOMIC");
  Object.assign(target.tileAt(2, 2), {
    fg: seed.id,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs - seed.growTime * 1_000,
      fruitCount: 3,
      willSpawnSeed: true,
    },
  });
  target.droppedObjects = Array.from(
    { length: MAX_DROPPED_OBJECTS - 1 },
    (_, index) => ({
      uid: index + 1,
      itemID: 2,
      count: 1,
      x: 0,
      y: 0,
      flags: 0,
    }),
  );
  target.lastDroppedObjectUID = target.droppedObjects.length;
  const before = structuredClone(target.toJSON());
  const refused = stageMatureTreeHarvest(target, 2, 2, itemLookup, {
    nowMs,
    positionSamples: [0, 0, 0, 0],
    equippedHandItem: item(HAND_SCYTHE_ITEM_ID),
  });
  assert.equal(refused.changed, false);
  assert.equal(refused.reason, "tree-object-stage-rejected");
  assert.equal(refused.stageReason, "object-limit");
  assert.deepEqual(target.toJSON(), before);
});

test("Tea Basket atomically collects the complete Hand Scythe fruit and persisted seed batch", () => {
  const nowMs = 1_100_000_000;
  const seed = item(913);
  const target = world("BASKETSCYTHE");
  Object.assign(target.tileAt(2, 2), {
    fg: seed.id,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs - seed.growTime * 1_000,
      fruitCount: 3,
      willSpawnSeed: true,
    },
  });
  const inventory = new Map([
    [seed.id - 1, 10],
    [seed.id, 2],
  ]);
  const beforeWorld = structuredClone(target.toJSON());
  const beforeInventory = new Map(inventory);
  const harvested = stageMatureTreeHarvest(target, 2, 2, itemLookup, {
    nowMs,
    equippedHandItem: item(HAND_SCYTHE_ITEM_ID),
    equippedBackItem: item(TEA_BASKET_ITEM_ID),
    inventory,
  });

  assert.equal(harvested.changed, true);
  assert.equal(harvested.modifierItemID, HAND_SCYTHE_ITEM_ID);
  assert.equal(harvested.fruitMultiplier, 2);
  assert.equal(harvested.collectionModifierItemID, TEA_BASKET_ITEM_ID);
  assert.deepEqual(harvested.rewards, [
    { itemID: seed.id - 1, amount: 6, source: "tree-fruit" },
    { itemID: seed.id, amount: 1, source: "tree-seed" },
  ]);
  assert.deepEqual(harvested.objects, []);
  assert.equal(harvested.inventory.get(seed.id - 1), 16);
  assert.equal(harvested.inventory.get(seed.id), 3);
  assert.equal(harvested.afterWorld.tileAt(2, 2).fg, 0);
  assert.deepEqual(target.toJSON(), beforeWorld);
  assert.deepEqual(inventory, beforeInventory);
});

test("Tea Basket collection requires the exact back-slot wearable", () => {
  const nowMs = 1_100_000_000;
  const seed = item(3);
  const target = world("BASKETSLOT");
  Object.assign(target.tileAt(2, 2), {
    fg: seed.id,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs - seed.growTime * 1_000,
      fruitCount: 3,
      willSpawnSeed: true,
    },
  });
  const inventory = new Map();
  const harvested = stageMatureTreeHarvest(target, 2, 2, itemLookup, {
    nowMs,
    positionSamples: [0, 0, 0, 0],
    equippedBackItem: {
      ...item(TEA_BASKET_ITEM_ID),
      bodyPart: TEA_BASKET_BODY_PART - 1,
    },
    inventory,
  });

  assert.equal(harvested.changed, true);
  assert.equal(harvested.collectionModifierItemID, undefined);
  assert.equal(harvested.inventory, undefined);
  assert.deepEqual(harvested.objects.map(({ itemID, count }) => ({ itemID, count })), [
    { itemID: 2, count: 3 },
    { itemID: 3, count: 1 },
  ]);
  assert.deepEqual(inventory, new Map());
});

test("Tea Basket capacity failures roll back every reward and leave the tree intact", async (t) => {
  const nowMs = 1_100_000_000;
  const seed = item(913);
  function targetWorld(name) {
    const target = world(name);
    Object.assign(target.tileAt(2, 2), {
      fg: seed.id,
      bg: 14,
      parent: 0,
      flags: 0,
      extra: {
        kind: "seed",
        placedAtMs: nowMs - seed.growTime * 1_000,
        fruitCount: 3,
        willSpawnSeed: true,
      },
    });
    return target;
  }

  await t.test("a later stack overflow discards an earlier successful credit", () => {
    const target = targetWorld("BASKETSTACKFULL");
    const inventory = new Map([
      [seed.id - 1, 194],
      [seed.id, 200],
    ]);
    const beforeWorld = structuredClone(target.toJSON());
    const beforeInventory = new Map(inventory);
    const refused = stageMatureTreeHarvest(target, 2, 2, itemLookup, {
      nowMs,
      equippedHandItem: item(HAND_SCYTHE_ITEM_ID),
      equippedBackItem: item(TEA_BASKET_ITEM_ID),
      inventory,
    });
    assert.equal(refused.changed, false);
    assert.equal(refused.reason, "tree-inventory-stage-rejected");
    assert.equal(refused.stageReason, "stack-full");
    assert.equal(refused.rewardIndex, 1);
    assert.deepEqual(target.toJSON(), beforeWorld);
    assert.deepEqual(inventory, beforeInventory);
  });

  await t.test("a full distinct-item backpack rejects the complete batch", () => {
    const target = targetWorld("BASKETPACKFULL");
    const entries = catalogue.items
      .filter(
        (candidate) =>
          candidate.id !== seed.id &&
          candidate.id !== seed.id - 1 &&
          isClientInventorySafeItem(candidate),
      )
      .slice(0, MAX_LEGACY_INVENTORY_ENTRIES)
      .map((candidate) => [candidate.id, 1]);
    const inventory = new Map(entries);
    assert.equal(inventory.size, MAX_LEGACY_INVENTORY_ENTRIES);
    const beforeWorld = structuredClone(target.toJSON());
    const beforeInventory = new Map(inventory);
    const refused = stageMatureTreeHarvest(target, 2, 2, itemLookup, {
      nowMs,
      equippedBackItem: item(TEA_BASKET_ITEM_ID),
      inventory,
    });
    assert.equal(refused.changed, false);
    assert.equal(refused.reason, "tree-inventory-stage-rejected");
    assert.equal(refused.stageReason, "inventory-full");
    assert.equal(refused.rewardIndex, 0);
    assert.deepEqual(target.toJSON(), beforeWorld);
    assert.deepEqual(inventory, beforeInventory);
  });
});

test("growing, contradictory, and unstaged tree rewards leave the tree intact", () => {
  const nowMs = 5_000_000;
  const growing = world("TREEGROWING");
  Object.assign(growing.tileAt(2, 2), {
    fg: 3,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  });
  const waiting = stageMatureTreeHarvest(growing, 2, 2, itemLookup, { nowMs });
  assert.equal(waiting.reason, "seed-growing");
  assert.equal(waiting.changed, false);
  assert.equal(growing.tileAt(2, 2).fg, 3);

  const contradictory = LocalWorld.fromJSON(
    structuredClone(growing.toJSON()),
    { itemLookup },
  );
  contradictory.tileAt(2, 2).extra.placedAtMs = 0;
  contradictory.tileAt(2, 2).extra.willSpawnSeed = true;
  contradictory.tileAt(2, 2).flags = TILE_FLAG_WAS_SPLICED;
  const contradiction = stageMatureTreeHarvest(
    contradictory,
    2,
    2,
    itemLookup,
    { nowMs },
  );
  assert.equal(contradiction.reason, "tree-loot-rejected");
  assert.equal(contradictory.tileAt(2, 2).fg, 3);

  const exhausted = LocalWorld.fromJSON(
    structuredClone(growing.toJSON()),
    { itemLookup },
  );
  exhausted.tileAt(2, 2).extra.placedAtMs = 0;
  exhausted.lastDroppedObjectUID = MAX_DROPPED_OBJECT_UID;
  const before = structuredClone(exhausted.toJSON());
  const refused = stageMatureTreeHarvest(exhausted, 2, 2, itemLookup, {
    nowMs,
  });
  assert.equal(refused.reason, "tree-object-stage-rejected");
  assert.equal(refused.stageReason, "uid-exhausted");
  assert.deepEqual(exhausted.toJSON(), before);
});

test("ordinary Fist loot is staged atomically after the shared removal checks", () => {
  const target = world("BLOCKOBJECT");
  const before = structuredClone(target.toJSON());
  const dropped = stageOrdinaryFistBreak(
    target,
    2,
    5,
    item(18),
    itemLookup,
    { sample: 0, positionSamples: [0.5, 0.25] },
  );
  assert.equal(dropped.accepted, true);
  assert.equal(dropped.changed, true);
  assert.equal(dropped.lootReason, "block-drop");
  assert.deepEqual(target.toJSON(), before);
  assert.equal(dropped.afterWorld.tileAt(2, 5).fg, 0);
  assert.equal(dropped.afterWorld.tileAt(2, 5).bg, 14);
  assert.deepEqual(dropped.objects, [
    { uid: 1, itemID: 2, count: 1, x: 72, y: 164, flags: 0 },
  ]);

  const invalidEntropyWorld = world("BLOCKBADPOSITION");
  const invalidEntropyBefore = structuredClone(invalidEntropyWorld.toJSON());
  const invalidEntropy = stageOrdinaryFistBreak(
    invalidEntropyWorld,
    2,
    5,
    item(18),
    itemLookup,
    { sample: 0, positionSamples: [1, 0] },
  );
  assert.equal(invalidEntropy.changed, false);
  assert.equal(invalidEntropy.stageReason, "invalid-position-entropy");
  assert.deepEqual(invalidEntropyWorld.toJSON(), invalidEntropyBefore);

  const noDropWorld = world("BLOCKNODROP");
  const noDrop = stageOrdinaryFistBreak(
    noDropWorld,
    2,
    5,
    item(18),
    itemLookup,
    { sample: 0.9 },
  );
  assert.equal(noDrop.changed, true);
  assert.equal(noDrop.lootReason, "no-drop");
  assert.deepEqual(noDrop.objects, []);
  assert.equal(noDrop.afterWorld.tileAt(2, 5).fg, 0);
});

test("reward capacity, permanent boundary, and nonempty storage all fail closed", () => {
  const exhausted = world("BLOCKFULL");
  exhausted.lastDroppedObjectUID = MAX_DROPPED_OBJECT_UID;
  const before = structuredClone(exhausted.toJSON());
  const rewardRefused = stageOrdinaryFistBreak(
    exhausted,
    2,
    5,
    item(18),
    itemLookup,
    { sample: 0 },
  );
  assert.equal(rewardRefused.reason, "break-object-stage-rejected");
  assert.equal(rewardRefused.stageReason, "uid-exhausted");
  assert.deepEqual(exhausted.toJSON(), before);

  const boundary = stageOrdinaryFistBreak(
    exhausted,
    2,
    9,
    item(18),
    itemLookup,
    { sample: 0 },
  );
  assert.equal(boundary.reason, "bedrock-permanent");
  assert.equal(boundary.changed, false);

  const storage = world("STORAGEBREAK");
  Object.assign(storage.tileAt(2, 2), {
    fg: 6_286,
    extra: createStorageExtra({ contents: [{ itemID: 2, amount: 25 }] }),
  });
  const storageBefore = structuredClone(storage.toJSON());
  const protectedStorage = stageOrdinaryFistBreak(
    storage,
    2,
    2,
    item(18),
    itemLookup,
    { sample: 0 },
  );
  assert.equal(protectedStorage.reason, "storage-not-empty");
  assert.equal(protectedStorage.changed, false);
  assert.deepEqual(storage.toJSON(), storageBefore);
});

test("harvesting compacts existing fruit and seed drops while respecting non-stacking objects", () => {
  const target=world("TREEMERGE"), nowMs=5_000_000;
  Object.assign(target.tileAt(2,2), {fg:3,bg:14,parent:0,flags:0,extra:{kind:"seed",placedAtMs:nowMs-item(3).growTime*1000,fruitCount:3,willSpawnSeed:true}});
  target.droppedObjects=[
    {uid:1,itemID:2,count:190,x:72,y:72,flags:0},
    {uid:2,itemID:2,count:5,x:72,y:72,flags:0},
    {uid:3,itemID:2,count:20,x:72,y:72,flags:4},
    {uid:4,itemID:3,count:199,x:72,y:72,flags:0},
  ];
  target.lastDroppedObjectUID=4;
  const before=structuredClone(target.toJSON());
  const result=stageMatureTreeHarvest(target,2,2,itemLookup,{nowMs,positionSamples:[0,0,0,0]});
  assert.equal(result.accepted,true);
  assert.deepEqual(result.objects,[]);
  assert.deepEqual(result.modifiedObjects.map(o=>[o.uid,o.count]),[[1,198],[4,200]]);
  assert.deepEqual(result.removedObjects.map(o=>o.uid),[2]);
  assert.equal(result.afterWorld.lastDroppedObjectUID,4);
  assert.equal(result.afterWorld.droppedObjects.find(o=>o.uid===3).count,20);
  assert.equal(result.afterWorld.tileAt(2,2).fg,0);
  assert.deepEqual(target.toJSON(),before);
  // Fruit can merge, but the following seed cannot allocate an exhausted UID.
  target.droppedObjects=target.droppedObjects.filter(o=>o.itemID!==3);
  target.lastDroppedObjectUID=MAX_DROPPED_OBJECT_UID;
  const blockedBefore=structuredClone(target.toJSON());
  const blocked=stageMatureTreeHarvest(target,2,2,itemLookup,{nowMs,positionSamples:[0,0,0,0]});
  assert.equal(blocked.changed,false);
  assert.equal(blocked.stageReason,"uid-exhausted");
  assert.equal(blocked.afterWorld,undefined);
  assert.deepEqual(target.toJSON(),blockedBefore);
});

test("breaking blocks merges rewards before allocating an object UID", () => {
  const target=world("BREAKMERGE");
  target.droppedObjects=[{uid:1,itemID:2,count:199,x:72,y:168,flags:0}];
  target.lastDroppedObjectUID=MAX_DROPPED_OBJECT_UID;
  const before=structuredClone(target.toJSON());
  const result=stageOrdinaryFistBreak(target,2,5,item(18),itemLookup,{sample:0});
  assert.equal(result.accepted,true);
  assert.deepEqual(result.objects,[]);
  assert.deepEqual(result.modifiedObjects.map(o=>[o.uid,o.count]),[[1,200]]);
  assert.deepEqual(result.removedObjects,[]);
  assert.equal(result.afterWorld.lastDroppedObjectUID,MAX_DROPPED_OBJECT_UID);
  assert.deepEqual(target.toJSON(),before);
});


test("auto-pickup blocks return directly to inventory, including lock coverage release", () => {
  for (const id of [242, 202, 204, 206, 226, 6286]) {
    const target = world("RECOVERY");
    Object.assign(target.tileAt(2, 2), { fg: id, bg: 0, parent: 0, flags: 0, extra: id === 6286 ? createStorageExtra() : createWorldLockExtra({ ownerUserID: 1 }) });
    if ([202, 204, 206].includes(id)) target.tileAt(3, 2).parent = 22;
    const inventory = new Map([[id, 199]]), before = structuredClone(target.toJSON());
    const result = stageOrdinaryFistBreak(target, 2, 2, item(18), itemLookup, { inventory });
    assert.equal(result.changed, true, `item ${id}`);
    assert.equal(result.inventory.get(id), 200);
    assert.equal(result.afterWorld.tileAt(2, 2).fg, 0);
    assert.equal(result.afterWorld.tileAt(3, 2).parent, 0);
    assert.deepEqual(result.objects, []);
    assert.equal(result.gemAmount, 0);
    assert.deepEqual(target.toJSON(), before);
    assert.equal(inventory.get(id), 199);
    const repeat = stageOrdinaryFistBreak(result.afterWorld, 2, 2, item(18), itemLookup, { inventory: result.inventory });
    assert.equal(repeat.changed, false);
    assert.equal(repeat.inventory, undefined);
  }
});

test("auto-pickup capacity and storage protection leave world and inventory untouched", () => {
  const target = world("RECOVERYFULL");
  Object.assign(target.tileAt(2, 2), { fg: 202, bg: 0, flags: 0, extra: createWorldLockExtra({ ownerUserID: 1 }) });
  target.tileAt(3, 2).parent = 22;
  const full = new Map(catalogue.items.filter(i => i.id !== 202 && isClientInventorySafeItem(i)).slice(0, MAX_LEGACY_INVENTORY_ENTRIES).map(i => [i.id, 1]));
  for (const inventory of [new Map([[202, 200]]), full]) {
    const before = structuredClone(target.toJSON()), held = new Map(inventory);
    const result = stageOrdinaryFistBreak(target, 2, 2, item(18), itemLookup, { inventory });
    assert.equal(result.reason, "break-inventory-full");
    assert.equal(result.changed, false);
    assert.deepEqual(target.toJSON(), before);
    assert.deepEqual(inventory, held);
  }
  assert.equal(stageOrdinaryFistBreak(target, 2, 2, item(18), itemLookup).reason, "break-inventory-required");
  Object.assign(target.tileAt(2, 2), { fg: 6286, extra: createStorageExtra({ contents: [{ itemID: 2, amount: 1 }] }) });
  assert.equal(stageOrdinaryFistBreak(target, 2, 2, item(18), itemLookup, { inventory: new Map() }).reason, "storage-not-empty");
});

test("failed recovery journal write preserves lock and inventory until one successful commit", () => {
  const dir = mkdtempSync(join(tmpdir(), "growtopia-recovery-"));
  try {
    const store = new LocalSandboxStore(dir, { itemLookup }), target = world("RECOVERYTX"), inventory = new Map([[242, 1]]);
    Object.assign(target.tileAt(2, 2), { fg: 242, flags: 0, extra: createWorldLockExtra({ ownerUserID: 1 }) });
    store.saveWorldAndPlayerState(target, { inventory });
    const result = stageOrdinaryFistBreak(target, 2, 2, item(18), itemLookup, { inventory });
    const blocked = store.transactionJournalPath() + ".tmp"; mkdirSync(blocked);
    assert.throws(() => store.saveWorldAndPlayerState(result.afterWorld, { inventory: result.inventory }));
    assert.equal(store.loadWorld(target.name).tileAt(2, 2).fg, 242);
    assert.equal(store.loadPlayerState().inventory.get(242), 1);
    rmSync(blocked, { recursive: true });
    store.saveWorldAndPlayerState(result.afterWorld, { inventory: result.inventory });
    const reopened = new LocalSandboxStore(dir, { itemLookup }); reopened.recoverPendingTransaction();
    assert.equal(reopened.loadWorld(target.name).tileAt(2, 2).fg, 0);
    assert.equal(reopened.loadPlayerState().inventory.get(242), 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("full auto-pickup backpacks block further shared damage without changing its clock or other actors", () => {
  const item = itemLookup.byID.get(1008);
  const full = new Map([[1008, 200]]), available = new Map([[1008, 199]]);
  const previous = { damage: 6, lastHitAtMs: 1000 };
  const before = structuredClone(previous);
  assert.equal(autoPickupPunchNeedsSpace(item, null, full, { nowMs: 1001 }), false);
  assert.equal(autoPickupPunchNeedsSpace(item, previous, full, { nowMs: 1001 }), true);
  assert.equal(autoPickupPunchNeedsSpace(item, previous, available, { nowMs: 1001 }), false);
  assert.equal(autoPickupPunchNeedsSpace(item, previous, full, { nowMs: 1000 + item.restoreTime * 1000 }), false);
  assert.equal(autoPickupPunchNeedsSpace(item, previous, full, { nowMs: 999 }), false);
  assert.equal(autoPickupPunchNeedsSpace(itemLookup.byID.get(2), previous, full, { nowMs: 1001 }), false);
  assert.deepEqual(previous, before); assert.deepEqual([...full], [[1008, 200]]); assert.deepEqual([...available], [[1008, 199]]);
});
