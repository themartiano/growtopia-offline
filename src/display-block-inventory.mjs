import { DISPLAY_BLOCK_ITEM_ID, sanitizeDisplayBlockExtra } from "./tile-extra.mjs";
import { governingLock, ownsLock } from "./lock-permissions.mjs";
import { creditCreativeStack, isClientInventorySafeItem } from "./sandbox-protocol.mjs";
import { clothingAfterItemRemoval, isUntradeableInventoryItem } from "./inventory-actions.mjs";

export function displayBlockPermission(world, tile, { playerUserID = 1, deposit = false } = {}) {
  const lock = governingLock(world, tile);
  if (!lock) return deposit ? "display-lock-required" : null;
  return ownsLock(lock, playerUserID) ? null : "display-owner-required";
}

export function displayBlockMessage(reason) {
  return {
    "display-lock-required": "Lock this area before putting an item on display.",
    "display-owner-required": "Only the block's owner can change or break a filled Display Block.",
    "display-occupied": "Remove the displayed item first.",
    "display-item-rejected": "That item cannot be put on a Display Block.",
    "item-not-owned": "You need that item in your backpack.",
    "display-backpack-full": "You don't have room in your backpack for the displayed item.",
    "display-deposited": "One item was put on display.",
    "display-returned": "The displayed item was returned to your backpack.",
    "display-empty": "The Display Block is empty.",
  }[reason] ?? "The Display Block could not be changed.";
}

// A display stores one real item. Plan both sides without mutating live state.
export function planDisplayBlockTransfer(world, tile, inventory, {
  itemLookup = world?.itemLookup, putItemID = null, playerUserID = 1,
  playerClothing = {}, maximumInventoryEntries,
} = {}) {
  const reject = reason => ({ accepted: false, changed: false, reason });
  if (tile?.fg !== DISPLAY_BLOCK_ITEM_ID) return reject("display-block-gone");
  const permission = displayBlockPermission(world, tile, { playerUserID, deposit: putItemID !== null });
  if (permission) return reject(permission);
  if (!(inventory instanceof Map)) return reject("inventory-required");
  const previous = sanitizeDisplayBlockExtra(tile.extra);
  const afterInventory = new Map(inventory);
  if (putItemID !== null) {
    if (previous.displayedItemID) return reject("display-occupied");
    const item = itemLookup?.byID?.get(putItemID);
    if (!isClientInventorySafeItem(item) || isUntradeableInventoryItem(item) ||
        [3, 61, 64].includes(item.type) || [18, 32, 1424, 5816].includes(item.id)) return reject("display-item-rejected");
    const count = inventory.get(item.id);
    if (!Number.isInteger(count) || count < 1 || count > Math.min(200, item.maxAmount)) return reject("item-not-owned");
    if (count === 1) afterInventory.delete(item.id);
    else afterInventory.set(item.id, count - 1);
    const appearance = clothingAfterItemRemoval(playerClothing, item.id, count - 1);
    return { accepted: true, changed: true, inventoryChanged: true, reason: "display-deposited",
      inventory: afterInventory, extra: { displayedItemID: item.id }, transferredItemID: item.id,
      playerClothing: appearance.clothing, clothingChanged: appearance.clothingChanged };
  }
  if (!previous.displayedItemID) return { accepted: true, changed: false, reason: "display-empty", extra: previous, inventory: afterInventory };
  const credit = creditCreativeStack(afterInventory, itemLookup?.byID?.get(previous.displayedItemID), 1, { maximumEntries: maximumInventoryEntries });
  if (!credit.accepted) return reject("display-backpack-full");
  return { accepted: true, changed: true, inventoryChanged: true, reason: "display-returned",
    inventory: afterInventory, extra: { displayedItemID: 0 }, transferredItemID: previous.displayedItemID };
}
