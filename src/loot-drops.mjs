import { isSupportedTreasure, planTreasureItemLoot } from './treasure-rewards.mjs';
import { droppedObjectChanges, stageMergedDroppedObject } from "./dropped-object-merging.mjs";
import {
  isSafeDroppedObjectItem,
  MAX_DROPPED_OBJECTS,
  MAX_DROPPED_OBJECT_UID,
  maximumDroppedObjectCount,
  normalizeDroppedObjectState,
  stageCreativeDroppedObject,
} from "./dropped-objects.mjs";
import { TILE_FLAG_WAS_SPLICED } from "./tile-extra.mjs";
import {
  planDreamcatcherFruitAmount,
  planHarvesterFruitAmount,
  planHandScytheFruitAmount,
} from "./tree-harvest-modifiers.mjs";

// ItemInfo::flags bits used by the local loot boundary. Keep these named and
// separate from tile flags: both fields are 16-bit values, but their meanings
// are unrelated. The constants are pinned to the desktop catalogue schema.
export const CATALOG_ITEM_FLAG_SEEDLESS = 0x0004;
export const CATALOG_ITEM_FLAG_PERMANENT = 0x0008;
export const CATALOG_ITEM_FLAG_DROPLESS = 0x0010;
export const CATALOG_ITEM_FLAG_AUTOPICKUP = 0x0200;
export const CATALOG_ITEM_FLAG_MOD = 0x0400;
export const CATALOG_ITEM_FLAG_UNTRADEABLE = 0x8000;
export const CATALOG_ITEM_FLAG_2_GEMLESS = 0x0002_0000;

export const SEED_ITEM_TYPE = 19;

// Pinned GTPS3 immature-tree recovery policy; the online rate is unverified.
export const IMMATURE_TREE_SEED_RETURN_CHANCE = 1 / 2;

// These are deliberately a local approximation, not a claim about the
// current online service. They preserve the corroborated community-server
// split while making every boundary deterministic and directly testable.
export const DESTROYED_TILE_BLOCK_DROP_CHANCE = 1 / 12;
export const DESTROYED_TILE_SEED_DROP_CHANCE = 1 / 4;
export const DESTROYED_TILE_SEED_DROP_UPPER_BOUND =
  DESTROYED_TILE_BLOCK_DROP_CHANCE + DESTROYED_TILE_SEED_DROP_CHANCE;

const EMPTY_REWARDS = Object.freeze([]);

function validItemFlags(item) {
  return Number.isInteger(item?.flags) && item.flags >= 0 && item.flags <= 0xffff;
}

function validEntropy(sample) {
  return Number.isFinite(sample) && sample >= 0 && sample < 1;
}

function canonicalItem(value, itemLookup) {
  const id = Number.isInteger(value) ? value : value?.id;
  if (!Number.isInteger(id) || !(itemLookup?.byID instanceof Map)) return null;
  const item = itemLookup.byID.get(id);
  return item?.id === id ? item : null;
}

function frozenReward(itemID, amount, source) {
  return Object.freeze({ itemID, amount, source });
}

function policyResult(accepted, reason, rewards = EMPTY_REWARDS, details = {}) {
  return Object.freeze({ accepted, reason, rewards, ...details });
}

/**
 * Resolve the canonical id+1 seed pair used by classic block loot.
 *
 * Caller-supplied flags are never trusted: `item` is reduced to an ID and all
 * policy fields come from `itemLookup`. Odd IDs, SEEDLESS records, unsafe
 * dropped-object items, and broken catalogue pairs fail closed.
 */
export function safeAdjacentSeedFor(item, itemLookup) {
  const base = canonicalItem(item, itemLookup);
  if (
    !base ||
    base.id <= 0 ||
    base.id % 2 !== 0 ||
    !validItemFlags(base) ||
    (base.flags & CATALOG_ITEM_FLAG_SEEDLESS) !== 0 ||
    !isSafeDroppedObjectItem(base)
  ) {
    return null;
  }
  const seed = canonicalItem(base.id + 1, itemLookup);
  if (
    !seed ||
    seed.id !== base.id + 1 ||
    seed.type !== SEED_ITEM_TYPE ||
    !validItemFlags(seed) ||
    !isSafeDroppedObjectItem(seed)
  ) {
    return null;
  }
  return seed;
}

/**
 * Plan item rewards for a successfully destroyed ordinary tile.
 *
 * Protection, lock ownership, durability, and whether destruction succeeded
 * are intentionally outside this function. The caller must pass one explicit
 * entropy sample in [0, 1); there is no hidden Math.random fallback.
 */
export function planDestroyedTileLoot(
  item,
  itemLookup,
  { sample, lucky = false, luckySeedSample = 0.5, cloverActive = false, treasureScarfSample = 0.5 } = {},
) {
  const canonical = canonicalItem(item, itemLookup);
  if (!canonical || !validItemFlags(canonical)) {
    return policyResult(false, "invalid-item");
  }
  if (!validEntropy(sample)) {
    return policyResult(false, "invalid-entropy");
  }
  if (typeof lucky !== 'boolean' || (lucky && !validEntropy(luckySeedSample))) {
    return policyResult(false, 'invalid-luck-entropy');
  }

  // Permanent and auto-pickup records never generate ordinary ground loot.
  // The break transaction handles direct backpack recovery separately.
  if ((canonical.flags & CATALOG_ITEM_FLAG_PERMANENT) !== 0) {
    return policyResult(true, "permanent-item");
  }
  if ((canonical.flags & CATALOG_ITEM_FLAG_AUTOPICKUP) !== 0) {
    return policyResult(true, "creative-autopickup-retained");
  }

  if (isSupportedTreasure(canonical)) return planTreasureItemLoot(canonical, itemLookup, { sample, scarfSample: treasureScarfSample, cloverActive });

  // Mature trees use their persisted harvest plan before ordinary breaking.
  // Removing a growing tree can recover only its own seed, never its fruit.
  if (canonical.type === SEED_ITEM_TYPE) {
    const fruit = canonicalItem(canonical.id - 1, itemLookup);
    if (
      canonical.id % 2 !== 1 || !fruit || !validItemFlags(fruit) ||
      fruit.type === SEED_ITEM_TYPE ||
      fruit.rarity === 999 ||
      (fruit.flags & CATALOG_ITEM_FLAG_DROPLESS) !== 0 ||
      (canonical.flags & CATALOG_ITEM_FLAG_DROPLESS) !== 0 ||
      !isSafeDroppedObjectItem(canonical)
    ) return policyResult(true, "immature-seed-ineligible");
    return sample < IMMATURE_TREE_SEED_RETURN_CHANCE
      ? policyResult(true, "immature-seed-return", Object.freeze([
          frozenReward(canonical.id, 1, "immature-tree-seed"),
        ]))
      : policyResult(true, "no-drop");
  }

  // GTopia GetBlockSpawnInfo: a successful luck roll permits the block and
  // a separate one-in-four seed roll, without suppressing the gem branch.
  if (lucky) {
    const rewards = [];
    if (!(canonical.flags & CATALOG_ITEM_FLAG_DROPLESS) && isSafeDroppedObjectItem(canonical)) {
      rewards.push(frozenReward(canonical.id, 1, 'lucky-block'));
    }
    const seed = safeAdjacentSeedFor(canonical, itemLookup);
    if (seed && luckySeedSample < 0.25) rewards.push(frozenReward(seed.id, 1, 'lucky-seed'));
    return policyResult(true, 'lucky-drop', Object.freeze(rewards));
  }

  if (sample < DESTROYED_TILE_BLOCK_DROP_CHANCE) {
    if (
      (canonical.flags & CATALOG_ITEM_FLAG_DROPLESS) !== 0 ||
      !isSafeDroppedObjectItem(canonical)
    ) {
      return policyResult(true, "block-drop-ineligible");
    }
    const reward = frozenReward(canonical.id, 1, "block-break");
    return policyResult(true, "block-drop", Object.freeze([reward]));
  }

  if (sample < DESTROYED_TILE_SEED_DROP_UPPER_BOUND) {
    const seed = safeAdjacentSeedFor(canonical, itemLookup);
    if (!seed) return policyResult(true, "seed-drop-ineligible");
    const reward = frozenReward(seed.id, 1, "block-seed");
    return policyResult(true, "seed-drop", Object.freeze([reward]));
  }

  return policyResult(true, "no-drop");
}

/**
 * Return the conservative, catalogue-derived normal-tree seed-drop policy.
 * Rarity 999 and SEEDLESS pairs are explicitly unsupported. `maxFruitCount`
 * and farmability are server-only fields absent from the pinned items.dat, so
 * they are deliberately not guessed here.
 */
export function treeSeedDropSpec(seedItem, itemLookup) {
  const seed = canonicalItem(seedItem, itemLookup);
  if (
    !seed ||
    seed.id <= 0 ||
    seed.id % 2 !== 1 ||
    seed.type !== SEED_ITEM_TYPE ||
    !validItemFlags(seed) ||
    !isSafeDroppedObjectItem(seed) ||
    !Number.isInteger(seed.rarity) ||
    seed.rarity <= 0 ||
    seed.rarity >= 999 ||
    (seed.flags & CATALOG_ITEM_FLAG_SEEDLESS) !== 0
  ) {
    return null;
  }
  const fruit = canonicalItem(seed.id - 1, itemLookup);
  if (
    !fruit ||
    fruit.id !== seed.id - 1 ||
    !validItemFlags(fruit) ||
    !isSafeDroppedObjectItem(fruit) ||
    (fruit.flags & CATALOG_ITEM_FLAG_SEEDLESS) !== 0
  ) {
    return null;
  }
  const denominator = Math.floor(seed.rarity / 4) + 5;
  return Object.freeze({
    seedItemID: seed.id,
    fruitItemID: fruit.id,
    rarity: seed.rarity,
    denominator,
    threshold: 1 / denominator,
  });
}

/**
 * Make the one-time normal-tree seed decision at planting time.
 *
 * Persist `willSpawnSeed` in the tree extra and do not call this function at
 * harvest. Spliced trees remain an explicit caller-owned `false` decision.
 */
export function decideTreeWillSpawnSeed(
  seedItem,
  itemLookup,
  { sample } = {},
) {
  const seed = canonicalItem(seedItem, itemLookup);
  if (!seed || seed.type !== SEED_ITEM_TYPE || !validItemFlags(seed)) {
    return Object.freeze({
      accepted: false,
      reason: "invalid-seed-item",
      willSpawnSeed: false,
    });
  }
  const spec = treeSeedDropSpec(seed, itemLookup);
  if (!spec) {
    return Object.freeze({
      accepted: true,
      reason: "tree-seed-drop-ineligible",
      willSpawnSeed: false,
    });
  }
  if (!validEntropy(sample)) {
    return Object.freeze({
      accepted: false,
      reason: "invalid-entropy",
      willSpawnSeed: false,
      denominator: spec.denominator,
      threshold: spec.threshold,
    });
  }
  const willSpawnSeed = sample < spec.threshold;
  return Object.freeze({
    accepted: true,
    reason: willSpawnSeed ? "tree-will-spawn-seed" : "tree-will-not-spawn-seed",
    willSpawnSeed,
    denominator: spec.denominator,
    threshold: spec.threshold,
  });
}

/**
 * Convert one mature persisted tree into aggregate fruit/seed rewards.
 *
 * This function consumes no entropy. It trusts only the strict persisted
 * boolean created at planting, rejects contradictory spliced state, and does
 * not mutate or clear the tile. A caller can therefore stage every object
 * first and delete the tree only after staging succeeds.
 */
export function planPersistedTreeLoot(
  tile,
  itemLookup,
  {
    equippedHandItem = null,
    equippedFeetItem = null,
    equippedBackItem = null,
    fuelPackCount = 0,
    dreamcatcherSample,
    harvesterSample,
    // Retain the old focused-test/API name as a compatibility alias.
    modifierSample = dreamcatcherSample,
  } = {},
) {
  if (
    !tile ||
    !Number.isInteger(tile.fg) ||
    !Number.isInteger(tile.flags) ||
    tile.flags < 0 ||
    tile.flags > 0xffff ||
    tile.extra?.kind !== "seed" ||
    !Number.isInteger(tile.extra.fruitCount) ||
    tile.extra.fruitCount < 0 ||
    tile.extra.fruitCount > 4 ||
    typeof tile.extra.willSpawnSeed !== "boolean"
  ) {
    return policyResult(false, "invalid-tree-state");
  }

  const seed = canonicalItem(tile.fg, itemLookup);
  const fruit = canonicalItem(tile.fg - 1, itemLookup);
  if (
    !seed ||
    seed.type !== SEED_ITEM_TYPE ||
    seed.id <= 0 ||
    seed.id % 2 !== 1 ||
    !validItemFlags(seed) ||
    !isSafeDroppedObjectItem(seed) ||
    !fruit ||
    fruit.id !== seed.id - 1 ||
    !validItemFlags(fruit) ||
    !isSafeDroppedObjectItem(fruit)
  ) {
    return policyResult(false, "unsafe-tree-pair");
  }

  if (
    tile.extra.willSpawnSeed &&
    ((tile.flags & TILE_FLAG_WAS_SPLICED) !== 0 ||
      treeSeedDropSpec(seed, itemLookup) === null)
  ) {
    return policyResult(false, "invalid-persisted-seed-decision");
  }

  const fruitPlan = planHandScytheFruitAmount(
    seed,
    tile.extra.fruitCount,
    equippedHandItem,
  );
  const harvesterPlan = planHarvesterFruitAmount(
    seed,
    fruitPlan.amount,
    // Hand Scythe and Harvester are documented as mutually exclusive.
    fruitPlan.modifierItemID === null ? equippedFeetItem : null,
    equippedBackItem,
    fuelPackCount,
    harvesterSample,
  );
  if (!harvesterPlan.accepted) {
    return policyResult(false, harvesterPlan.reason);
  }
  const dreamcatcherPlan = planDreamcatcherFruitAmount(
    seed,
    harvesterPlan.amount,
    equippedHandItem,
    modifierSample,
  );
  if (!dreamcatcherPlan.accepted) {
    return policyResult(false, dreamcatcherPlan.reason);
  }
  const rewards = [];
  if (tile.extra.fruitCount > 0) {
    rewards.push(
      frozenReward(fruit.id, dreamcatcherPlan.amount, "tree-fruit"),
    );
  }
  if (tile.extra.willSpawnSeed) {
    rewards.push(frozenReward(seed.id, 1, "tree-seed"));
  }
  return policyResult(
    true,
    "tree-loot-planned",
    rewards.length === 0 ? EMPTY_REWARDS : Object.freeze(rewards),
    {
      seedItemID: seed.id,
      fruitItemID: fruit.id,
      ...(fruitPlan.modifierItemID !== null
        ? {
            modifierItemID: fruitPlan.modifierItemID,
            fruitMultiplier: fruitPlan.multiplier,
            modifierKind: "fruit-multiplier",
          }
        : harvesterPlan.modifierItemID !== null
          ? {
              modifierItemID: harvesterPlan.modifierItemID,
              fruitMultiplier: harvesterPlan.multiplier,
              modifierKind: "harvester-fruit-multiplier",
            }
          : dreamcatcherPlan.modifierItemID !== null
          ? {
              modifierItemID: dreamcatcherPlan.modifierItemID,
              fruitBonus: dreamcatcherPlan.bonus,
              modifierKind: "extra-fruit-chance",
            }
          : {}),
      ...(harvesterPlan.modifierItemID === null
        ? {}
        : {
            harvesterModifierItemID: harvesterPlan.modifierItemID,
            fuelConsumed: harvesterPlan.fuelConsumed,
          }),
      ...(dreamcatcherPlan.modifierItemID === null
        ? {}
        : {
            dreamcatcherModifierItemID: dreamcatcherPlan.modifierItemID,
            fruitBonus: dreamcatcherPlan.bonus,
          }),
    },
  );
}

function invalidBatch(reason, details = {}) {
  return Object.freeze({ accepted: false, changed: false, reason, ...details });
}

/**
 * Stage aggregate rewards as one immutable, all-or-nothing object after-image.
 *
 * Counts larger than a catalogue stack are split into client-safe objects.
 * Merge mode checks capacity against the evolving after-image so complete
 * merges need neither a free object slot nor a new UID. A downstream rejection
 * exposes no partial state. Existing world state and reward records are never mutated.
 */
export function stageDroppedObjectBatch(
  world,
  rewards,
  itemLookup,
  { x, y, merge = false } = {},
) {
  if (!(itemLookup?.byID instanceof Map)) {
    return invalidBatch("invalid-catalogue");
  }

  let normalized;
  try {
    normalized = normalizeDroppedObjectState(world, {
      itemLookup,
      width: world?.width,
      height: world?.height,
    });
  } catch {
    return invalidBatch("invalid-world");
  }
  if (!Array.isArray(rewards) || rewards.length > MAX_DROPPED_OBJECTS) {
    return invalidBatch("invalid-rewards");
  }

  const batches = [];
  let requiredObjects = 0;
  for (let index = 0; index < rewards.length; index += 1) {
    const reward = rewards[index];
    const item = canonicalItem(reward?.itemID, itemLookup);
    const maximum = maximumDroppedObjectCount(item);
    if (
      !item ||
      maximum === 0 ||
      !Number.isSafeInteger(reward?.amount) ||
      reward.amount < 1
    ) {
      return invalidBatch("invalid-reward", { rewardIndex: index });
    }
    const objectCount = Math.ceil(reward.amount / maximum);
    if (
      !Number.isSafeInteger(objectCount) ||
      objectCount < 1 ||
      requiredObjects + objectCount > MAX_DROPPED_OBJECTS
    ) {
      return invalidBatch("object-limit", {
        requiredObjects: requiredObjects + objectCount,
        availableObjects: MAX_DROPPED_OBJECTS - normalized.droppedObjects.length,
      });
    }
    requiredObjects += objectCount;
    batches.push({ item, amount: reward.amount, maximum });
  }

  const availableObjects = MAX_DROPPED_OBJECTS - normalized.droppedObjects.length;
  if (!merge && requiredObjects > availableObjects) {
    return invalidBatch("object-limit", { requiredObjects, availableObjects });
  }
  const availableUIDs = MAX_DROPPED_OBJECT_UID - normalized.lastDroppedObjectUID;
  if (!merge && requiredObjects > availableUIDs) {
    return invalidBatch("uid-exhausted", { requiredObjects, availableUIDs });
  }
  if (
    requiredObjects > 0 &&
    (!Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < 0 ||
      y < 0 ||
      x >= world.width * 32 ||
      y >= world.height * 32)
  ) {
    return invalidBatch("invalid-position");
  }

  const existingObjects = normalized.droppedObjects.map((object) =>
    Object.freeze({ ...object }));
  let shadowWorld = {
    width: world.width,
    height: world.height,
    lastDroppedObjectUID: normalized.lastDroppedObjectUID,
    droppedObjects: existingObjects,
  };
  const stagedObjects = [];
  for (const batch of batches) {
    let remaining = batch.amount;
    while (remaining > 0) {
      const count = Math.min(remaining, batch.maximum);
      const staged = (merge ? stageMergedDroppedObject : stageCreativeDroppedObject)(shadowWorld, batch.item, count, {
        x,
        y,
      });
      if (!staged.accepted) {
        return invalidBatch(merge ? staged.reason : "object-stage-rejected", {
          stageReason: staged.reason,
          stagedObjectCount: stagedObjects.length,
        });
      }
      if (staged.object) stagedObjects.push(staged.object);
      shadowWorld = {
        ...shadowWorld,
        lastDroppedObjectUID: staged.lastDroppedObjectUID,
        droppedObjects: staged.droppedObjects,
      };
      remaining -= count;
    }
  }

  const changes = merge ? droppedObjectChanges(existingObjects, shadowWorld.droppedObjects) : null;
  if (changes) stagedObjects.splice(0, stagedObjects.length, ...changes.objects);
  const changed = changes ? Object.values(changes).some(objects => objects.length > 0) : stagedObjects.length > 0;
  const objects = stagedObjects.length === 0
    ? EMPTY_REWARDS
    : Object.freeze(stagedObjects);
  const droppedObjects = Object.freeze([...shadowWorld.droppedObjects]);
  return Object.freeze({
    accepted: true,
    changed,
    reason: changed
      ? "object-batch-staged"
      : "empty-object-batch",
    objects,
    ...(changes ? { modifiedObjects: Object.freeze(changes.modifiedObjects), removedObjects: Object.freeze(changes.removedObjects) } : {}),
    lastDroppedObjectUID: shadowWorld.lastDroppedObjectUID,
    droppedObjects,
  });
}
