export const RING_OF_NATURE_ITEM_ID = 6846;
export const RING_OF_NATURE_BODY_PART = 5;
export const RING_OF_NATURE_GROWTH_PERCENT = 2;
export const RING_OF_NATURE_POWER = "ringOfNature";

const SEED_ITEM_TYPE = 19;
const CLOTHING_ITEM_TYPE = 20;
const MILLISECONDS_PER_SECOND = 1_000;
const PERCENT_DENOMINATOR = 100;

function isExactRingOfNature(item) {
  return Boolean(
    item &&
      item.id === RING_OF_NATURE_ITEM_ID &&
      item.type === CLOTHING_ITEM_TYPE &&
      item.bodyPart === RING_OF_NATURE_BODY_PART,
  );
}

/**
 * Return the exact two-percent initial-age offset described by Ring of Nature.
 * Grow times are whole seconds, so multiplying by 1000 * 2 / 100 is an exact
 * integer-millisecond conversion with no rounding policy to invent.
 */
export function ringOfNatureGrowthReductionMs(seedItem, equippedHandItem) {
  if (
    seedItem?.type !== SEED_ITEM_TYPE ||
    !Number.isInteger(seedItem.id) ||
    seedItem.id < 1 ||
    seedItem.id > 0xffff ||
    !Number.isSafeInteger(seedItem.growTime) ||
    seedItem.growTime <= 0 ||
    !isExactRingOfNature(equippedHandItem)
  ) {
    return 0;
  }
  const reductionMs =
    seedItem.growTime * MILLISECONDS_PER_SECOND *
    RING_OF_NATURE_GROWTH_PERCENT / PERCENT_DENOMINATOR;
  return Number.isSafeInteger(reductionMs) && reductionMs > 0
    ? reductionMs
    : 0;
}

/**
 * Plan a persisted seed timestamp without mutating either catalogue item.
 * Invalid clocks fail closed to an unmodified placement. The epoch clamp is
 * observable in the returned applied reduction so callers never over-report.
 */
export function planSeedGrowthStart(seedItem, equippedHandItem, nowMs) {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) {
    return {
      modified: false,
      modifierItemID: null,
      growthReductionMs: 0,
      placedAtMs: null,
      reason: "invalid-placement-clock",
    };
  }
  const requestedReductionMs = ringOfNatureGrowthReductionMs(
    seedItem,
    equippedHandItem,
  );
  const growthReductionMs = Math.min(nowMs, requestedReductionMs);
  return {
    modified: growthReductionMs > 0,
    modifierItemID:
      growthReductionMs > 0 ? RING_OF_NATURE_ITEM_ID : null,
    growthReductionMs,
    placedAtMs: nowMs - growthReductionMs,
    reason:
      growthReductionMs > 0
        ? "ring-of-nature-growth-reduction"
        : "unmodified-seed-growth",
  };
}
