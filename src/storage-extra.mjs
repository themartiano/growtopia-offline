export const UNTRADE_A_BOX_ITEM_ID = 4516;
export const STORAGE_ITEM_IDS = new Set([UNTRADE_A_BOX_ITEM_ID, 6286, 6288, 6290, 10584]);
export const STORAGE_ITEM_TYPE = 97;
export const TILE_EXTRA_TYPE_STORAGE = 54;
export const MAX_LOCAL_STORAGE_STACKS = 20;
export const MAX_LOCAL_STORAGE_AMOUNT = 200;

export function isStorageItem(item) {
  return Boolean(
    item && item.type === STORAGE_ITEM_TYPE && STORAGE_ITEM_IDS.has(item.id),
  );
}

/**
 * Keep server-only container contents recoverable when a storage foreground is
 * removed. Runtime storage records are normalized before use; an unexpected
 * malformed record is protected too, so a corrupt sidecar cannot be erased by
 * treating it as an empty box.
 */
export function storageTileHasProtectedContents(tile) {
  if (!STORAGE_ITEM_IDS.has(tile?.fg)) return false;
  if (!tile.extra || !Array.isArray(tile.extra.contents)) return true;
  return tile.extra.contents.length > 0;
}

export function sanitizeStorageExtra(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  const contents = [];
  const indices = new Map();
  for (const entry of Array.isArray(source.contents) ? source.contents : []) {
    const itemID = entry?.itemID;
    const amount = entry?.amount;
    if (
      !Number.isInteger(itemID) ||
      itemID <= 0 ||
      itemID > 0xffff ||
      !Number.isInteger(amount) ||
      amount <= 0
    ) {
      continue;
    }
    const existingIndex = indices.get(itemID);
    if (existingIndex !== undefined) {
      contents[existingIndex].amount = Math.min(
        MAX_LOCAL_STORAGE_AMOUNT,
        contents[existingIndex].amount + amount,
      );
      continue;
    }
    if (contents.length >= MAX_LOCAL_STORAGE_STACKS) break;
    indices.set(itemID, contents.length);
    contents.push({
      itemID,
      amount: Math.min(MAX_LOCAL_STORAGE_AMOUNT, amount),
    });
  }
  // The official map record remains the proven empty u16 string. Contents are
  // a server-only JSON sidecar, like local Bulletin posts, and can therefore
  // provide useful sandbox storage without guessing the client's inner blob.
  return { data: "", contents };
}

export function createStorageExtra(options = {}) {
  return sanitizeStorageExtra(options);
}

export function serializeStorageExtra() {
  return Buffer.from([TILE_EXTRA_TYPE_STORAGE, 0, 0]);
}
