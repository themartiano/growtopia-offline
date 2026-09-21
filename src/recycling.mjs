import { readFileSync } from "node:fs";

// Server-owned policy data, separate from the client catalog's breaking drops.
// Source revisions and remaining uncertainty: docs/recycling-evidence.md.
export const recyclingPolicy = JSON.parse(readFileSync(new URL("./recycling-policy.json", import.meta.url), "utf8"));
export const storeEstimates = JSON.parse(readFileSync(new URL("./recycling-store-estimates.json", import.meta.url), "utf8"));
const storePrices = new Map(storeEstimates.items.map(entry => [entry.itemID, entry]));

// Approximation of legacy direct store refunds, not inferred from rarity 999,
// market value or the item's visual/equipment family. Quantity is the number
// of copies in a same-item purchase, never the number of mixed-pack contents.
export function estimateStoreRefund(offer, assumptions = storeEstimates.assumptions) {
  if (!offer || !Number.isSafeInteger(offer.priceGems) || offer.priceGems <= 0 ||
      !Number.isSafeInteger(offer.quantity) || offer.quantity <= 0 ||
      !Number.isSafeInteger(offer.releaseYear) || offer.releaseYear < 2012 ||
      !Number.isSafeInteger(assumptions.latestReleaseYear) ||
      !Number.isSafeInteger(assumptions.refundDivisor) || assumptions.refundDivisor < 1) return null;
  const year = offer.directPurchaseYear ?? offer.releaseYear;
  if (!Number.isSafeInteger(year) || year < offer.releaseYear || year > assumptions.latestReleaseYear) return null;
  const maximum = Math.floor(offer.priceGems / offer.quantity / assumptions.refundDivisor);
  return Number.isSafeInteger(maximum * 65535) ? maximum : null;
}
const refunds = new Map();
for (const entry of [...recyclingPolicy.fixedRewards, ...recyclingPolicy.legacyStoreItems]) {
  const gems = entry.gems ?? entry.priceGems / recyclingPolicy.legacyStoreRule.divisor;
  if (!Number.isSafeInteger(entry.itemID) || entry.itemID <= 0 || refunds.has(entry.itemID) ||
      !Number.isSafeInteger(gems) || gems < 0 || gems * 65535 > Number.MAX_SAFE_INTEGER) {
    throw new Error("Invalid recycling policy entry");
  }
  refunds.set(entry.itemID, Object.freeze({ kind: "fixed", maximum: gems, source: entry.source,
    evidence: entry.gems === undefined ? "legacy-store-rule" : "item-refund" }));
}

export function canRecycle(controls) {
  return controls?.accountTier === 1 || controls?.accountTier === 2;
}

export function recycleRewardPolicy(item, itemLookup) {
  const none = { kind: "none", maximum: 0 };
  if (!item || [0, 6, 8, 18, 32, 112].includes(item.id)) return none;
  // Refunds apply to the actual item, never to its unused seed counterpart.
  const refund = item.type !== 19 && refunds.get(item.id);
  if (refund) return refund;
  const base = item.type === 19 ? itemLookup?.byID.get(item.id - 1) : item;
  // 999 denotes no actual rarity, not a valuable item. Do not use market price,
  // untradeability or a block-only type whitelist to determine ordinary rewards.
  if (!base || [0, 6, 8, 18, 32, 112].includes(base.id) ||
      !Number.isInteger(base.rarity) || base.rarity < 1 || base.rarity >= 999) {
    const offer = item.type !== 19 && storePrices.get(item.id);
    const estimate = estimateStoreRefund(offer);
    if (estimate !== null) return { kind: "store-estimate", maximum: estimate, source: offer.source };
    return { kind: "unknown", maximum: 0 };
  }
  if ((item.flags2 & 0x20000) || (base.flags2 & 0x20000)) return none;
  let range = Math.floor(base.rarity / 4);
  if (base.rarity < 31) range = Math.floor(range * 3 / 4);
  return { kind: "rarity", maximum: range + 1 };
}

export function estimatedRecycleGemMaximum(item, itemLookup) {
  return recycleRewardPolicy(item, itemLookup).maximum;
}

// One independent draw per removed item. Uniform weights are an offline
// estimate; the wiki establishes random rewards and ranges, not exact odds.
// Entropy is supplied only by the live server after final confirmation.
export function rollRecycleGems(item, amount, itemLookup, nextSample) {
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 65535) return null;
  const { kind, maximum } = recycleRewardPolicy(item, itemLookup);
  if (kind === "fixed" || kind === "store-estimate") return maximum * amount;
  if (maximum === 0) return 0;
  if (typeof nextSample !== "function") return null;
  let total = 0;
  for (let i = 0; i < amount; i++) {
    const sample = nextSample();
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1) return null;
    total += Math.floor(sample * (maximum + 1));
  }
  return total;
}
