import { maxClientItemID } from "./item-limits.mjs";
export const DISPLAY_SHELF_ITEM_IDS = new Set([3794, 10190, 10552, 14962]);
export const DISPLAY_SHELF_ITEM_TYPE = 83;
export const TILE_EXTRA_TYPE_DISPLAY_SHELF = 43;

function itemID(value) {
  return Number.isInteger(value) && value >= 0 && value <= maxClientItemID() ? value : 0;
}

export function isDisplayShelfItem(item) {
  return Boolean(
    item &&
      item.type === DISPLAY_SHELF_ITEM_TYPE &&
      DISPLAY_SHELF_ITEM_IDS.has(item.id),
  );
}

export function sanitizeDisplayShelfExtra(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  const raw = Array.isArray(source.itemIDs)
    ? source.itemIDs
    : [source.item1, source.item2, source.item3, source.item4];
  return { itemIDs: Array.from({ length: 4 }, (_, index) => itemID(raw[index])) };
}

export function createDisplayShelfExtra(options = {}) {
  return sanitizeDisplayShelfExtra(options);
}

export function serializeDisplayShelfExtra(value = {}) {
  const shelf = sanitizeDisplayShelfExtra(value);
  const data = Buffer.alloc(17);
  data.writeUInt8(TILE_EXTRA_TYPE_DISPLAY_SHELF, 0);
  for (let index = 0; index < 4; index += 1) {
    data.writeUInt32LE(shelf.itemIDs[index], 1 + index * 4);
  }
  return data;
}

