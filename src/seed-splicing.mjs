import { tileEnvironmentFlags } from "./tile-water.mjs";
import {
  createSeedExtra,
  TILE_FLAG_WAS_SPLICED,
} from "./tile-extra.mjs";
import { TILE_FLAG_FLIPPED_X } from "./placement-facing.mjs";
import { seedSpliceRecipeKey } from "./seed-splice-recipes.mjs";
import { planSeedGrowthStart } from "./seed-growth-modifiers.mjs";
import { stageOwnedPlacement } from "./owned-placement.mjs";

const SEED_ITEM_TYPE = 19;

export function stageOwnedSeedSplice(world, inventory, item, x, y, options = {}) {
  const itemLookup = options.itemLookup ?? world?.itemLookup;
  // Only seed-on-seed requests belong to this handler. Other placements must
  // continue through their own rules, including the ordinary planting path.
  if (item?.type !== SEED_ITEM_TYPE || itemLookup?.byID?.get(world?.tileAt?.(x, y)?.fg)?.type !== SEED_ITEM_TYPE) {
    return { handled: false, changed: false };
  }
  return {
    handled: true,
    ...stageOwnedPlacement(world, inventory, item, x, y, {
      itemLookup,
      allowOccupiedForeground: true,
      playerUserID: options.playerUserID ?? 1,
      applyPlacement: (tile, afterWorld, canonical) => applySeedSplice(tile, canonical, { ...options, itemLookup }),
    }),
  };
}

function safeNow(nowMs) {
  return Number.isSafeInteger(nowMs) && nowMs >= 0 ? nowMs : Date.now();
}

function seedAgeSeconds(extra, nowMs) {
  const current = safeNow(nowMs);
  const placedAtMs =
    Number.isSafeInteger(extra?.placedAtMs) && extra.placedAtMs >= 0
      ? Math.min(extra.placedAtMs, current)
      : current;
  return Math.max(0, Math.floor((current - placedAtMs) / 1000));
}

/**
 * Resolve and apply one server-authoritative seed-on-seed action.
 *
 * Non-seed placements return handled=false so the generic placement path can
 * continue. Once both catalogue items are seeds, every outcome is handled:
 * an invalid recipe must never fall through and overwrite the planted tree.
 */
export function applySeedSplice(
  tile,
  heldItem,
  {
    itemLookup,
    recipeLookup,
    nowMs = Date.now(),
    equippedHandItem = null,
  } = {},
) {
  if (heldItem?.type !== SEED_ITEM_TYPE) {
    return {
      handled: false,
      changed: false,
      supported: true,
      reason: "splice-not-held-seed",
    };
  }

  const targetItem = itemLookup?.byID?.get(tile?.fg);
  if (targetItem?.type !== SEED_ITEM_TYPE) {
    return {
      handled: false,
      changed: false,
      supported: true,
      reason: "splice-not-target-seed",
    };
  }

  const baseResult = {
    handled: true,
    changed: false,
    supported: true,
    targetSeedID: targetItem.id,
    heldSeedID: heldItem.id,
    targetSeedName: targetItem.name,
    heldSeedName: heldItem.name,
  };

  // This semantic bit is authoritative even if a damaged save omitted the
  // seed extra. Check it before maturity/recipe validation so a third seed can
  // never replace or otherwise alter a previously spliced tree.
  if ((tile.flags & TILE_FLAG_WAS_SPLICED) !== 0) {
    return { ...baseResult, reason: "splice-third-seed" };
  }

  const canonicalHeldItem = itemLookup?.byID?.get(heldItem.id);
  if (
    canonicalHeldItem?.type !== SEED_ITEM_TYPE ||
    canonicalHeldItem.id !== heldItem.id ||
    tile?.extra?.kind !== "seed"
  ) {
    return { ...baseResult, reason: "splice-invalid-seed-state" };
  }

  const growTime = Number.isInteger(targetItem.growTime)
    ? Math.max(0, targetItem.growTime)
    : 0;
  const ageSeconds = seedAgeSeconds(tile.extra, nowMs);
  if (ageSeconds >= growTime) {
    return {
      ...baseResult,
      reason: "splice-tree-mature",
      ageSeconds,
      growTime,
    };
  }

  const key = seedSpliceRecipeKey(targetItem.id, canonicalHeldItem.id);
  const resultSeedID = key === null ? undefined : recipeLookup?.get(key);
  const resultItem = itemLookup?.byID?.get(resultSeedID);
  if (
    !Number.isInteger(resultSeedID) ||
    resultItem?.type !== SEED_ITEM_TYPE ||
    resultItem.id !== resultSeedID
  ) {
    return { ...baseResult, reason: "splice-no-recipe" };
  }

  const current = safeNow(nowMs);
  const growth = planSeedGrowthStart(
    resultItem,
    equippedHandItem,
    Number.isSafeInteger(nowMs) && nowMs >= 0 ? nowMs : null,
  );
  const preservedFlags = (tile.flags & TILE_FLAG_FLIPPED_X) | tileEnvironmentFlags(tile.flags);
  tile.fg = resultSeedID;
  tile.flags = preservedFlags | TILE_FLAG_WAS_SPLICED;
  tile.extra = createSeedExtra({
    nowMs: current,
    placedAtMs: growth.modified ? growth.placedAtMs : current,
    fruitCount: 3,
    willSpawnSeed: false,
  });

  return {
    ...baseResult,
    changed: true,
    reason: "seed-spliced",
    resultSeedID,
    resultSeedName: resultItem.name,
    ageSeconds: growth.modified
      ? Math.floor(growth.growthReductionMs / 1_000)
      : 0,
    growTime: Math.max(0, resultItem.growTime ?? 0),
    ...(growth.modified
      ? {
          growthModifierItemID: growth.modifierItemID,
          growthReductionMs: growth.growthReductionMs,
        }
      : {}),
  };
}
