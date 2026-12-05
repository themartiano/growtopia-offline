import { maxClientItemID } from "./item-limits.mjs";
// Exact Mac v5.55 ARM64 evidence (SHA-256
// 8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21):
// - item type 76 selects TileExtra discriminator 35 and clears a u32 at
//   0x100aa4248..0x100aa4260;
// - discriminator 35 writes that u32 at 0x100aa0e74..0x100aa0e88 and reads it
//   at 0x100aa1d48..0x100aa1d58;
// - both directions then unconditionally call the shared u16-length string
//   codec at 0x100aa1d5c..0x100aa1d6c. We emit the constructor-safe empty
//   string because the field's interaction meaning has not been established.
export const PAINTING_EASEL_ITEM_ID = 3528;
export const PAINTING_EASEL_ITEM_TYPE = 76;
export const TILE_EXTRA_TYPE_PAINTING_EASEL = 35;
// Painting IDs share the client's item range (see item-limits.mjs).
export const MAX_PINNED_PAINTING_ITEM_ID = 0xffff;

export function isPaintingEaselItem(item) {
  return Boolean(
    item &&
      item.id === PAINTING_EASEL_ITEM_ID &&
      item.type === PAINTING_EASEL_ITEM_TYPE,
  );
}

function validatedDisplayedItemID(value, itemLookup) {
  if (
    !Number.isInteger(value) ||
    value < 0 ||
    value > maxClientItemID()
  ) {
    return 0;
  }
  if (value !== 0 && itemLookup?.byID?.get && !itemLookup.byID.get(value)) {
    return 0;
  }
  return value;
}

export function sanitizePaintingEaselExtra(
  value = {},
  { itemLookup = null } = {},
) {
  const source = value && typeof value === "object" ? value : {};
  const candidate =
    source.displayedItemID ?? source.itemID ?? source.paintingItemID ?? 0;
  return {
    displayedItemID: validatedDisplayedItemID(candidate, itemLookup),
  };
}

export function createPaintingEaselExtra(options = {}, context = {}) {
  return sanitizePaintingEaselExtra(options, context);
}

export function serializePaintingEaselExtra(value = {}, options = {}) {
  const easel = sanitizePaintingEaselExtra(value, options);
  // discriminator + u32 item ID + u16LE empty-string length
  const data = Buffer.alloc(7);
  data.writeUInt8(TILE_EXTRA_TYPE_PAINTING_EASEL, 0);
  data.writeUInt32LE(easel.displayedItemID, 1);
  return data;
}

/**
 * Apply the local equivalent of choosing an item from the easel's wrench UI.
 * The selected item is visual-only and does not consume creative inventory.
 */
export function setPaintingEaselDisplayItem(
  tile,
  displayedItemID,
  { itemLookup = null } = {},
) {
  if (tile?.fg !== PAINTING_EASEL_ITEM_ID) {
    return {
      accepted: false,
      changed: false,
      reason: "painting-easel-gone",
    };
  }
  const extra = sanitizePaintingEaselExtra(
    { displayedItemID },
    { itemLookup },
  );
  if (displayedItemID !== 0 && extra.displayedItemID === 0) {
    return {
      accepted: false,
      changed: false,
      reason: "invalid-painting-item",
    };
  }
  const previous = sanitizePaintingEaselExtra(tile.extra, { itemLookup });
  tile.extra = extra;
  return {
    accepted: true,
    changed: previous.displayedItemID !== extra.displayedItemID,
    reason: extra.displayedItemID === 0
      ? "painting-easel-cleared"
      : "painting-easel-painted",
  };
}
