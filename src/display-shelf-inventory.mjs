import { DISPLAY_SHELF_ITEM_IDS, sanitizeDisplayShelfExtra } from "./display-shelf-extra.mjs";
import { tileEditPermission } from "./lock-permissions.mjs";
import { creditCreativeStack, isClientInventorySafeItem } from "./sandbox-protocol.mjs";
import { clothingAfterItemRemoval, isUntradeableInventoryItem } from "./inventory-actions.mjs";

export const displayShelfSnapshot = tile => JSON.stringify({ fg: tile?.fg, extra: tile?.extra });
// The reference labels wire slot 2 first, followed by slots 1, 3 and 4.
export const DISPLAY_SHELF_PICKER_ORDER = [1, 0, 2, 3];
export function displayShelfHasContents(tile) {
  return DISPLAY_SHELF_ITEM_IDS.has(tile?.fg) && sanitizeDisplayShelfExtra(tile.extra).itemIDs.some(id => id > 0);
}
export function displayShelfMessage(reason) {
  return {
    "display-shelf-access-required": "You need lock access to change this shelf.",
    "display-shelf-item-rejected": "That item cannot be put on a Display Shelf.",
    "item-not-owned": "You need that item in your backpack.",
    "display-shelf-backpack-full": "There is no room in your backpack for the next displayed item.",
    "display-shelf-not-empty": "Empty the Display Shelf before breaking it.",
    "display-shelf-swapped": "One owned item was put on display. Any replaced item was returned.",
    "display-shelf-returned": "The displayed items were returned to your backpack.",
    "display-shelf-partially-returned": "Some displayed items were returned. There is no room for the next item; the rest remain on the shelf.",
    "display-shelf-empty": "The Display Shelf is empty.",
    "display-shelf-identical": "That item is already displayed in this slot.",
  }[reason] ?? `The shelf action was ignored (${reason}).`;
}

export function planDisplayShelfTransfer(world, tile, fields, inventory, {
  itemLookup = world?.itemLookup, playerUserID = 1, playerClothing = {}, maximumInventoryEntries,
} = {}) {
  const reject = reason => ({ accepted: false, changed: false, reason });
  if (!DISPLAY_SHELF_ITEM_IDS.has(tile?.fg)) return reject("display-shelf-gone");
  const button = String(fields.buttonClicked ?? "").replace(/\|+$/, "");
  if (["Cancel", "Close", "Okay", "OK"].includes(button)) return { accepted: true, changed: false, reason: "display-shelf-cancelled" };
  if (!tileEditPermission(world, tile, { playerUserID }).accepted) return reject("display-shelf-access-required");
  if (!(inventory instanceof Map)) return reject("inventory-required");
  const previous = sanitizeDisplayShelfExtra(tile.extra), extra = { itemIDs: [...previous.itemIDs] }, after = new Map(inventory), returnedItemIDs = [];
  const keys = Object.keys(fields).filter(key => /^replace/.test(key));
  const credit = id => {
    const result = creditCreativeStack(after, itemLookup?.byID?.get(id), 1, { maximumEntries: maximumInventoryEntries });
    if (result.accepted) returnedItemIDs.push(id);
    return result.accepted;
  };
  const result = (reason, details = {}) => {
    const changed = extra.itemIDs.some((id, slot) => id !== previous.itemIDs[slot]);
    return { accepted: true, changed, inventoryChanged: changed, reason, inventory: after, extra, returnedItemIDs, ...details };
  };
  if (button === "remove" && !keys.length) {
    for (let slot = 0; slot < extra.itemIDs.length; slot++) {
      const id = extra.itemIDs[slot]; if (!id) continue;
      if (!credit(id)) return returnedItemIDs.length ? result("display-shelf-partially-returned") : reject("display-shelf-backpack-full");
      extra.itemIDs[slot] = 0;
    }
    return result(returnedItemIDs.length ? "display-shelf-returned" : "display-shelf-empty");
  }
  if (button || keys.length !== 1 || !/^replace[1-4]$/.test(keys[0]) || !/^\d{1,5}\|*$/.test(fields[keys[0]] ?? "")) return reject("invalid-display-shelf-action");
  const slot = Number(keys[0].slice(-1)) - 1, itemID = Number.parseInt(fields[keys[0]], 10), item = itemLookup?.byID?.get(itemID);
  if (!isClientInventorySafeItem(item) || isUntradeableInventoryItem(item) || item.type === 64 || [18, 32, 1424, 5816].includes(item.id)) return reject("display-shelf-item-rejected");
  const owned = inventory.get(itemID);
  if (!Number.isInteger(owned) || owned < 1 || owned > Math.min(200, item.maxAmount)) return reject("item-not-owned");
  const oldItemID = previous.itemIDs[slot];
  // Admit the return before the debit, matching the reference's capacity rule.
  if (oldItemID && !credit(oldItemID)) return reject("display-shelf-backpack-full");
  const remaining = after.get(itemID) - 1;
  if (remaining === 0) after.delete(itemID); else after.set(itemID, remaining);
  extra.itemIDs[slot] = itemID;
  const appearance = clothingAfterItemRemoval(playerClothing, itemID, remaining);
  return result(oldItemID === itemID ? "display-shelf-identical" : "display-shelf-swapped", {
    playerClothing: appearance.clothing, clothingChanged: appearance.clothingChanged, putItemID: itemID,
  });
}
