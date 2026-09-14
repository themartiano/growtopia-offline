import { MANNEQUIN_ITEM_IDS, sanitizeMannequinExtra, setMannequinSlot, TILE_FLAG_OPEN_TO_PUBLIC } from "./tile-extra.mjs";
import { governingLock, hasDirectLockAccess } from "./lock-permissions.mjs";
import { LOCAL_OWNER_USER_ID } from "./lock-behavior.mjs";
import { creditCreativeStack } from "./sandbox-protocol.mjs";
import { clothingAfterItemRemoval, isUntradeableInventoryItem } from "./inventory-actions.mjs";

export function mannequinTransferMessage(reason) {
  return {
    "item-not-owned": "You need that clothing item in your backpack.",
    "mannequin-backpack-full": "You don't have room in your backpack for the returned clothing.",
    "mannequin-access-required": "You need access to change this mannequin.",
    "mannequin-clothing-not-transferable": "That clothing item cannot be put on a mannequin.",
    "unsupported-mannequin-slot": "This mannequin cannot wear clothing in that slot.",
    "mannequin-identical-items": "You giggle as you swap two identical items.",
  }[reason] ?? "The mannequin could not be changed.";
}

export function mannequinAccess(world, tile, playerUserID = LOCAL_OWNER_USER_ID) {
  const lock = governingLock(world, tile);
  return !lock || hasDirectLockAccess(lock, playerUserID) || Boolean(lock.flags & TILE_FLAG_OPEN_TO_PUBLIC);
}

// Plan the whole exchange before publishing either the outfit or backpack.
export function planMannequinTransfer(world, tile, inventory, {
  itemLookup = world?.itemLookup, putItemID = null, clearSlots = [],
  maximumInventoryEntries, playerClothing = {}, playerUserID = LOCAL_OWNER_USER_ID,
} = {}) {
  const reject = reason => ({ accepted: false, changed: false, reason });
  if (!MANNEQUIN_ITEM_IDS.has(tile?.fg)) return reject("mannequin-gone");
  if (!mannequinAccess(world, tile, playerUserID)) return reject("mannequin-access-required");
  if (!(inventory instanceof Map)) return reject("inventory-required");
  const context = { itemLookup, foregroundID: tile.fg };
  const previous = sanitizeMannequinExtra(tile.extra, context);
  let extra = previous;
  const afterInventory = new Map(inventory);
  const returnedItemIDs = [];
  const credit = id => {
    const result = creditCreativeStack(afterInventory, itemLookup?.byID?.get(id), 1, { maximumEntries: maximumInventoryEntries });
    if (result.accepted) returnedItemIDs.push(id);
    return result.accepted;
  };
  let appearance = {};
  if (putItemID !== null) {
    const item = itemLookup?.byID?.get(putItemID);
    if (item?.type !== 20 || item.maxAmount !== 200 || isUntradeableInventoryItem(item)) return reject("mannequin-clothing-not-transferable");
    const count = inventory.get(putItemID);
    if (!Number.isInteger(count) || count < 1 || count > item.maxAmount) return reject("item-not-owned");
    const assigned = setMannequinSlot(previous, item.bodyPart, item.id, context);
    if (!assigned.accepted) return reject(assigned.reason);
    if (!assigned.changed) return { accepted: true, changed: false, reason: "mannequin-identical-items", extra, inventory: afterInventory };
    const oldItemID = previous.clothing[item.bodyPart];
    // The reference admits the returned item before taking the supplied one.
    if (oldItemID && !credit(oldItemID)) return reject("mannequin-backpack-full");
    if (count === 1) afterInventory.delete(putItemID);
    else afterInventory.set(putItemID, count - 1);
    extra = assigned.extra;
    const removed = clothingAfterItemRemoval(playerClothing, putItemID, count - 1);
    appearance = { playerClothing: removed.clothing, clothingChanged: removed.clothingChanged };
  } else {
    if (!clearSlots.every(slot => Number.isInteger(slot) && slot >= 0 && slot < 9)) return reject("invalid-mannequin-slot");
    const clothing = [...previous.clothing];
    for (const slot of new Set(clearSlots)) {
      if (clothing[slot] && !credit(clothing[slot])) return reject("mannequin-backpack-full");
      clothing[slot] = 0;
    }
    extra = sanitizeMannequinExtra({ ...previous, clothing }, context);
  }
  const changed = JSON.stringify(previous) !== JSON.stringify(extra);
  return { accepted: true, changed, reason: "mannequin-transferred", extra, inventory: afterInventory,
    inventoryChanged: changed, returnedItemIDs, ...appearance };
}
