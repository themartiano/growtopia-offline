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
    // Negative prices mean items per World Lock. Accept legacy unsigned
    // representations of the same signed wire field when loading saves.
    price: Number.isInteger(source.price) && source.price >= -0x8000_0000 && source.price <= 0xffff_ffff ? source.price | 0 : 0,
    stock: u32(source.stock),
    worldLockCount: u32(source.worldLockCount),
    ...(Number.isSafeInteger(source.readyAt) && source.readyAt > 0 ? { readyAt: source.readyAt } : {}),
  };
}

export function createVendingExtra(options = {}) {
  return sanitizeVendingExtra(options);
}

export function serializeVendingExtra(value = {}) {
  const vending = sanitizeVendingExtra(value);
  // v27 client reads discriminator 24 followed by item and price only. Stock
  // and earned locks stay authoritative in the save/server dialog. Appending
  // them shifts the remainder of a full world map by eight bytes.
  const data = Buffer.alloc(9);
  data.writeUInt8(TILE_EXTRA_TYPE_VENDING, 0);
  data.writeUInt32LE(vending.itemID, 1);
  data.writeInt32LE(vending.price, 5);
  return data;
}
