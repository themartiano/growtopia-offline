export const VENDING_ITEM_IDS = new Set([2978, 9268]);
export const VENDING_ITEM_TYPE = 62;
export const TILE_EXTRA_TYPE_VENDING = 24;

function u32(value) {
  return Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff
    ? value >>> 0
    : 0;
}

export function isVendingItem(item) {
  return Boolean(
    item && item.type === VENDING_ITEM_TYPE && VENDING_ITEM_IDS.has(item.id),
  );
}

export function sanitizeVendingExtra(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    itemID: u32(source.itemID),
    price: u32(source.price),
    stock: u32(source.stock),
    worldLockCount: u32(source.worldLockCount),
  };
}

export function createVendingExtra(options = {}) {
  return sanitizeVendingExtra(options);
}

export function serializeVendingExtra(value = {}) {
  const vending = sanitizeVendingExtra(value);
  const data = Buffer.alloc(17);
  data.writeUInt8(TILE_EXTRA_TYPE_VENDING, 0);
  data.writeUInt32LE(vending.itemID, 1);
  data.writeUInt32LE(vending.price, 5);
  data.writeUInt32LE(vending.stock, 9);
  data.writeUInt32LE(vending.worldLockCount, 13);
  return data;
}

