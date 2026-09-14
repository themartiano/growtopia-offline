// Exact v5.55 placement-facing mapping. ItemInfo primary flag bit 0 is the
// catalogue FLIPPABLE bit; Tank packet state bit 4 is copied into the shared
// tile FLIPPED_X bit for every successful placement of a flippable item.

export const CATALOG_ITEM_FLAG_FLIPPABLE = 0x0001;
export const GAME_PACKET_FLAG_FACING_LEFT = 0x0010;
export const TILE_FLAG_FLIPPED_X = 0x0020;

export function isFlippableItem(item) {
  return (item?.flags & CATALOG_ITEM_FLAG_FLIPPABLE) !== 0;
}

export function applyPlacementFacingFlag(
  flags,
  item,
  { tankState = 0 } = {},
) {
  const preserved = (Number.isInteger(flags) ? flags : 0) & 0xffff;
  if (!isFlippableItem(item)) return preserved;
  return (tankState & GAME_PACKET_FLAG_FACING_LEFT) !== 0
    ? preserved | TILE_FLAG_FLIPPED_X
    : preserved & ~TILE_FLAG_FLIPPED_X;
}
