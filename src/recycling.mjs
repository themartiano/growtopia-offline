// Approximate offline economy. Wiki evidence and remaining uncertainty:
// docs/recycling-evidence.md. These are reward bounds, never guaranteed payouts.
export function canRecycle(controls) {
  return controls?.accountTier === 1 || controls?.accountTier === 2;
}

export function estimatedRecycleGemMaximum(item, itemLookup) {
  if (!item || (item.flags2 & 0x20000)) return 0;
  const base = item.type === 19 ? itemLookup?.byID.get(item.id - 1) : item;
  // 999 denotes no actual rarity, not a valuable item. Do not use market price,
  // untradeability or a block-only type whitelist to determine ordinary rewards.
  if (!base || [0, 6, 8, 18, 32, 112].includes(base.id) ||
      (base.flags2 & 0x20000) || !Number.isInteger(base.rarity) ||
      base.rarity < 1 || base.rarity >= 999) return 0;
  let range = Math.floor(base.rarity / 4);
  if (base.rarity < 31) range = Math.floor(range * 3 / 4);
  return range + 1;
}

// One independent draw per removed item. Uniform weights are an offline
// estimate; the wiki establishes random rewards and ranges, not exact odds.
// Entropy is supplied only by the live server after final confirmation.
export function rollRecycleGems(item, amount, itemLookup, nextSample) {
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 65535) return null;
  const maximum = estimatedRecycleGemMaximum(item, itemLookup);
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
