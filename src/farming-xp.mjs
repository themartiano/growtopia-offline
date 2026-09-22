import { CATALOG_ITEM_FLAG_PERMANENT } from './loot-drops.mjs';

// Wiki Leveling's explicit formula, corroborated by GTopia TileChangeRequest
// caaddd843efc5e8b295979a7dd3eb5eb9f005202 lines 726 and 958. This is base
// credit per successful action, independent of the random fruit/gem outcome.
export function baseFarmingXP(item, action) {
  if (!Number.isInteger(item?.id) || item.id <= 0 || !Number.isInteger(item.type) ||
      !Number.isInteger(item.rarity) || item.rarity < 0 || item.rarity >= 999) return 0;
  if (action === 'harvest') {
    if (item.type !== 19) return 0;
  } else if (action === 'break') {
    if (item.type === 19 || item.flags & CATALOG_ITEM_FLAG_PERMANENT) return 0;
  } else return 0;
  return 1 + Math.floor(item.rarity / 5);
}
