export const WATER_BUCKET_ITEM_ID = 822;
// Exact v5.55 ARM64 enum registration at 0x100072464 / 0x1000724a0.
export const TILE_FLAG_IS_WET = 0x0400;
export const TILE_FLAG_ON_FIRE = 0x1000;

// Wet and burning are mutually exclusive. Prefer water when repairing a
// contradictory saved tile rather than retaining an impossible fire state.
export function tileEnvironmentFlags(flags) {
  return flags & TILE_FLAG_IS_WET ? TILE_FLAG_IS_WET : flags & TILE_FLAG_ON_FIRE;
}

export function isWaterBucketItem(item) {
  return item?.id === WATER_BUCKET_ITEM_ID && item.type === 8;
}

// Water is a tile property even when both block layers are empty. Bucket
// toggling and extinguishing follow the catalogue plus Gurotopia's pinned
// 74603b427823dea5ebe0bc35aa1efdd0311ae80e tile_change handler. Inventory
// consumption, scoop recovery and restrictions live in owned-water-bucket.
export function applyWaterBucket(tile, item) {
  if (!isWaterBucketItem(item)) return { handled: false, changed: false, reason: "not-water-bucket" };
  if (!tile || [tile.fg, tile.bg, tile.flags].some((value) => !Number.isInteger(value) || value < 0 || value > 0xffff)) {
    return { handled: true, changed: false, reason: "invalid-tile" };
  }
  if (tile.flags & TILE_FLAG_ON_FIRE) {
    tile.flags &= ~TILE_FLAG_ON_FIRE;
    return { handled: true, changed: true, reason: "fire-extinguished" };
  }
  tile.flags ^= TILE_FLAG_IS_WET;
  return { handled: true, changed: true, reason: tile.flags & TILE_FLAG_IS_WET ? "water-added" : "water-removed" };
}
