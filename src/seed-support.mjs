// Pinned GTopia WorldTileManager::CanPlantTreeHere delegates to the tile
// below's IsCollidable. One-Way Blocks do not support planted trees.
export function hasSeedSupport(world, itemLookup, x, y) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !world?.tileAt?.(x,y)) return false;
  const below = world.tileAt(x, y + 1);
  if (!below) return false;
  const support = itemLookup?.byID?.get(below.fg || below.bg || 0);
  if (!support || !Number.isInteger(support.collisionType)) return false;
  const on = Boolean(below.flags & 0x40);
  if (support.collisionType === 4) return !on;
  if (support.collisionType === 9) return on;
  return ![0, 5].includes(support.collisionType);
}
