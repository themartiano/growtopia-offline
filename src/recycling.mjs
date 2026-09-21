// Deliberately approximate offline economy, not an official reward table.
// Restrict rarity-based rewards to ordinary blocks/backgrounds and their seeds.
// Market price is not in items.dat; special types and high/unpriced rarities
// must not acquire a payout simply because they are expensive collectibles.
export function canRecycle(controls) {
  return controls?.accountTier === 1 || controls?.accountTier === 2;
}

export function estimatedRecycleGems(item, itemLookup) {
  if (!item || (item.flags & 0x8000)) return 0;
  const base = item.type === 19 ? itemLookup?.byID.get(item.id - 1) : item;
  if (!base || [0, 6, 8, 18, 32, 112].includes(base.id) ||
      ![17, 18].includes(base.type) || (base.flags & 0x8000) ||
      !Number.isInteger(base.rarity) || base.rarity < 1 || base.rarity >= 100) return 0;
  return Math.max(1, Math.floor(base.rarity / 10));
}
