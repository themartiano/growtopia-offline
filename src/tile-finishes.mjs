// Exact v5.55 ARM64 enum registration: 0x100072480 GLUED=0x0800;
// 0x1000724bc/4dc/4f8 PAINTED_RED/GREEN/BLUE=0x2000/0x4000/0x8000.
// The native adjacency routines read GLUED from tile+0x52 (e.g. 0x100acfc54).
export const TILE_FLAG_GLUED = 0x0800;
export const TILE_PAINT_MASK = 0xe000;
export const TILE_FINISH_MASK = TILE_FLAG_GLUED | TILE_PAINT_MASK;
export const BLOCK_GLUE_ITEM_ID = 1866;
export const PAINTBRUSH_ITEM_ID = 3494;

// Channel accumulation and varnish clearing corroborated by Gurotopia
// 74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/state/tile_change.cpp.
// Particle colors in that reference are explicitly guessed; do not emit them.
export const PAINT_BUCKET_FLAGS = Object.freeze({
  3478: 0x2000, // Red
  3480: 0x6000, // Yellow
  3482: 0x4000, // Green
  3484: 0xc000, // Aqua
  3486: 0x8000, // Blue
  3488: 0xa000, // Purple
  3490: 0xe000, // Charcoal
  3492: 0, // Varnish
});

export function isTileFinishItem(item) {
  return item?.type === 8 && Number.isInteger(item.id) && (item.id === BLOCK_GLUE_ITEM_ID || Object.hasOwn(PAINT_BUCKET_FLAGS, item.id));
}

export function applyTileFinish(tile, item, { equippedHandItem = null } = {}) {
  if (!isTileFinishItem(item)) return { handled: false, changed: false, reason: "not-tile-finish" };
  const rejected = (reason) => ({ handled: true, changed: false, reason });
  if (!tile || [tile.fg, tile.bg, tile.flags].some((value) => !Number.isInteger(value) || value < 0 || value > 0xffff)) return rejected("invalid-tile");
  if (tile.fg === 0 && tile.bg === 0 && item.id !== BLOCK_GLUE_ITEM_ID) return rejected("finish-needs-block");
  if (item.id === BLOCK_GLUE_ITEM_ID && tile.fg % 2 !== 0) return rejected("glue-needs-foreground");
  const before = tile.flags;
  if (item.id === BLOCK_GLUE_ITEM_ID) {
    tile.flags ^= TILE_FLAG_GLUED;
    return { handled: true, changed: true, reason: tile.flags & TILE_FLAG_GLUED ? "block-glued" : "block-unglued" };
  }
  if (equippedHandItem?.id !== PAINTBRUSH_ITEM_ID || equippedHandItem.type !== 20 || equippedHandItem.bodyPart !== 5) return rejected("paintbrush-required");
  tile.flags = item.id === 3492 ? before & ~TILE_PAINT_MASK : before | PAINT_BUCKET_FLAGS[item.id];
  return { handled: true, changed: tile.flags !== before, reason: item.id === 3492 ? "paint-removed" : "block-painted" };
}
