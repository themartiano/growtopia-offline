import { createProviderExtra } from "./tile-extra.mjs";

const ONE_DAY_SECONDS = 24 * 60 * 60;

export const SHEEP_PROVIDER_ITEM_ID = 3888;
export const SHEEP_SHEARS_ITEM_ID = 3914;
export const SHEEP_SHEARS_BODY_PART = 5;
export const SCIENCE_STATION_ITEM_ID = 928;

// Pinned Gurotopia 74603b427823dea5ebe0bc35aa1efdd0311ae80e,
// include/state/tile_change.cpp, case 928. Its successive 1/16, 1/8, 1/6,
// 1/4 conditional rolls are exactly equivalent to these integer weights.
// This is an explicit community compatibility policy, not a claim about the
// current official service's undisclosed probabilities. One sample selects one
// chemical; capacity failure cannot reroll into a different item.
export const SCIENCE_STATION_REWARD_POOL = Object.freeze([
  [918, 64], // Chemical P
  [920, 120], // Chemical B
  [924, 140], // Chemical Y
  [916, 175], // Chemical R
  [914, 525], // Chemical G
].map(([itemID, weight]) => Object.freeze({ itemID, weight })));

// This deliberately covers only classic repeatable providers whose output
// identity, conservative base quantity, and cadence can all be cross-checked.
// The pinned v22 catalogue supplies the item IDs/descriptions and grow time.
// The corroborating public implementation uses RandomRange(1, 2), whose
// second argument is exclusive, so its exact behavior is one item; it also
// confirms the non-adjacent Well and Tea Set mappings and Sheep -> Wool.
// Buffalo -> Milk is pinned by its daily milking description and the
// catalogue's sole Milk item. The pinned Sheep Shears description explicitly
// says that using the hand-slot tool yields twice as much Wool, so Sheep alone
// receives that narrow equipped-item modifier. Apart from the separately
// documented Science Station pool below, random/currency pools,
// finite/input-driven providers, and hatching eggs remain excluded until their
// state transitions can be modeled as a whole.
const CLASSIC_PROVIDER_REWARD_SPECS = new Map(
  [
    [866, 868, ONE_DAY_SECONDS], // Cow -> Milk
    [872, 874, ONE_DAY_SECONDS], // Chicken -> Egg
    [1044, 868, ONE_DAY_SECONDS], // Buffalo -> Milk
    [1632, 1634, ONE_DAY_SECONDS], // Coffee Maker -> Coffee
    [2798, 822, ONE_DAY_SECONDS], // Well -> Water Bucket
    [SHEEP_PROVIDER_ITEM_ID, 3890, 3 * ONE_DAY_SECONDS], // Sheep -> Wool
    [5116, 5114, ONE_DAY_SECONDS], // Tea Set -> Tea
  ].map(([providerItemID, rewardItemID, growTimeSeconds]) => [
    providerItemID,
    Object.freeze({
      providerItemID,
      rewardItemID,
      minimumAmount: 1,
      maximumAmount: 1,
      growTimeSeconds,
    }),
  ]),
);

CLASSIC_PROVIDER_REWARD_SPECS.set(SCIENCE_STATION_ITEM_ID, Object.freeze({
  providerItemID: SCIENCE_STATION_ITEM_ID,
  rewardPool: SCIENCE_STATION_REWARD_POOL,
  minimumAmount: 1,
  maximumAmount: 1,
  growTimeSeconds: 43_200,
}));

export const SUPPORTED_PROVIDER_REWARD_ITEM_IDS = new Set(
  CLASSIC_PROVIDER_REWARD_SPECS.keys(),
);

/** Return immutable evidence-pinned reward metadata, or null when unsupported. */
export function providerRewardSpec(providerItemID) {
  return CLASSIC_PROVIDER_REWARD_SPECS.get(providerItemID) ?? null;
}

export function providerRewardItemID(spec, rewardSample = null) {
  if (!spec) return null;
  if (Number.isInteger(spec.rewardItemID)) return spec.rewardItemID;
  if (spec.rewardPool !== SCIENCE_STATION_REWARD_POOL ||
    !Number.isFinite(rewardSample) || rewardSample < 0 || rewardSample >= 1) return null;
  const selected = Math.floor(rewardSample * 1024);
  let boundary = 0;
  for (const { itemID, weight } of SCIENCE_STATION_REWARD_POOL) {
    boundary += weight;
    if (selected < boundary) return itemID;
  }
  return null;
}

/**
 * Map explicit entropy in [0, 1) to the provider's inclusive quantity range.
 * Keeping entropy as an input makes the gameplay helper deterministic in tests
 * and lets a future server integration choose/persist its own RNG policy.
 */
export function providerRewardAmount(spec, quantitySample = 0) {
  if (
    !spec ||
    !Number.isInteger(spec.minimumAmount) ||
    !Number.isInteger(spec.maximumAmount) ||
    spec.minimumAmount < 1 ||
    spec.maximumAmount < spec.minimumAmount ||
    !Number.isFinite(quantitySample) ||
    quantitySample < 0 ||
    quantitySample >= 1
  ) {
    return null;
  }
  const width = spec.maximumAmount - spec.minimumAmount + 1;
  return spec.minimumAmount + Math.floor(quantitySample * width);
}

function hasEquippedSheepShears(item) {
  return Boolean(
    item &&
      item.id === SHEEP_SHEARS_ITEM_ID &&
      item.type === 20 &&
      item.bodyPart === SHEEP_SHEARS_BODY_PART,
  );
}

function unchanged(reason, details = {}) {
  return {
    handled: true,
    changed: false,
    supported: false,
    reason,
    ...details,
  };
}

/**
 * Credit one mature classic-provider reward, then reset its local timer.
 *
 * `acceptReward` must perform complete-stack admission (for example by calling
 * creditCreativeStack) and report both `accepted: true` and the exact credited
 * amount. The tile is mutated only after that admission succeeds, so rejection
 * never consumes a mature provider charge.
 */
export function applyProviderReward(
  tile,
  providerItem,
  {
    nowMs = Date.now(),
    quantitySample = 0,
    rewardSample = null,
    equippedHandItem = null,
    acceptReward = null,
  } = {},
) {
  if (
    providerItem?.type !== 38 ||
    !Number.isInteger(providerItem.id) ||
    tile?.fg !== providerItem.id ||
    tile?.extra?.kind !== "provider"
  ) {
    return {
      handled: false,
      changed: false,
      supported: false,
      reason: "not-provider-tile",
    };
  }

  const spec = providerRewardSpec(providerItem.id);
  if (!spec) return unchanged("provider-reward-unsupported");

  if (
    providerItem.growTime !== spec.growTimeSeconds ||
    !Number.isSafeInteger(nowMs) ||
    nowMs < 0 ||
    !Number.isSafeInteger(tile.extra.placedAtMs) ||
    tile.extra.placedAtMs < 0
  ) {
    return unchanged("provider-timer-invalid");
  }
  if (nowMs < tile.extra.placedAtMs) {
    return unchanged("provider-clock-rollback");
  }

  const remainingMs =
    spec.growTimeSeconds * 1_000 - (nowMs - tile.extra.placedAtMs);
  if (remainingMs > 0) {
    return {
      handled: true,
      changed: false,
      supported: true,
      reason: "provider-charging",
      remainingSeconds: Math.ceil(remainingMs / 1_000),
    };
  }

  const baseRewardAmount = providerRewardAmount(spec, quantitySample);
  if (baseRewardAmount === null) {
    return unchanged("provider-quantity-invalid", {
      rewardItemID: spec.rewardItemID,
    });
  }
  const rewardItemID = providerRewardItemID(spec, rewardSample);
  if (rewardItemID === null) return unchanged("provider-reward-selection-invalid");
  const modifierItemID =
    spec.providerItemID === SHEEP_PROVIDER_ITEM_ID &&
      hasEquippedSheepShears(equippedHandItem)
      ? SHEEP_SHEARS_ITEM_ID
      : null;
  const rewardAmount = modifierItemID === null
    ? baseRewardAmount
    : baseRewardAmount * 2;

  const reward = {
    providerItemID: spec.providerItemID,
    itemID: rewardItemID,
    amount: rewardAmount,
    modifierItemID,
  };
  if (typeof acceptReward !== "function") {
    return unchanged("provider-reward-rejected", {
      rewardItemID: reward.itemID,
      rewardAmount: reward.amount,
      modifierItemID: reward.modifierItemID,
      rewardReason: "reward-handler-missing",
    });
  }

  let rewardResult;
  try {
    rewardResult = acceptReward(reward);
  } catch {
    return unchanged("provider-reward-rejected", {
      rewardItemID: reward.itemID,
      rewardAmount: reward.amount,
      modifierItemID: reward.modifierItemID,
      rewardReason: "reward-handler-threw",
    });
  }
  if (
    rewardResult?.accepted !== true ||
    rewardResult.credited !== reward.amount
  ) {
    return unchanged("provider-reward-rejected", {
      rewardItemID: reward.itemID,
      rewardAmount: reward.amount,
      modifierItemID: reward.modifierItemID,
      rewardReason:
        rewardResult?.accepted === true
          ? "reward-credit-mismatch"
          : rewardResult?.reason ?? "reward-rejected",
    });
  }

  tile.extra = createProviderExtra({ nowMs, placedAtMs: nowMs });
  return {
    handled: true,
    changed: true,
    supported: true,
    reason: "provider-collected",
    rewardItemID: reward.itemID,
    rewardAmount: reward.amount,
    modifierItemID: reward.modifierItemID,
    rewardResult,
  };
}
