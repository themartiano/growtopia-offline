import { MAX_INVENTORY_ENTRIES } from "./inventory-codec.mjs";
import { PHONE_BOOTH_ITEM_ID } from "./phone-booth-extra.mjs";
import { CLOTHING_SLOTS, createClothingSlots } from "./wearable-effects.mjs";
import { worldLockTile } from "./lock-behavior.mjs";
import { governingLock, ownsLock } from "./lock-permissions.mjs";
import { creditCreativeStack, isClientInventorySafeItem } from "./sandbox-protocol.mjs";
import { isUntradeableInventoryItem } from "./inventory-actions.mjs";

export const phoneBoothSnapshot = tile => JSON.stringify({ fg: tile?.fg, extra: tile?.extra });
export const phoneBoothHasContents = tile => tile?.fg === PHONE_BOOTH_ITEM_ID && tile.extra?.clothing?.some(id => id > 0);
export function phoneBoothPermission(world, tile, playerUserID = 1) {
  return ownsLock(worldLockTile(world)?.tile, playerUserID) && ownsLock(governingLock(world, tile), playerUserID)
    ? null : "phone-booth-owner-required";
}
export function phoneBoothMessage(reason) {
  return {
    "phone-booth-owner-required": "Only the world owner can use this Phone Booth.",
    "phone-booth-backpack-full": "I need more inventory space for the outfit!",
    "phone-booth-untradeable": "Untradeable clothing cannot be swapped into this Phone Booth.",
    "phone-booth-item-not-owned": "You need every worn item in your backpack before storing it.",
    "phone-booth-invalid-outfit": "The outfit contains an invalid clothing item.",
    "phone-booth-not-empty": "Empty the Phone Booth before replacing it.",
    "phone-booth-not-standing": "Stand inside the Phone Booth before swapping outfits.",
    "phone-booth-returned": "The Phone Booth's outfit was returned to your backpack.",
    "phone-booth-swapped": "Your outfit was exchanged with the clothes inside the Phone Booth.",
    "phone-booth-unchanged": "The outfits are the same.",
    "phone-booth-empty": "The Phone Booth is empty.",
  }[reason] ?? `The Phone Booth action was ignored (${reason}).`;
}

export function planPhoneBoothTransfer(world, tile, inventory, {
  takeAll = false, playerClothing = {}, playerUserID = 1,
  itemLookup = world?.itemLookup, maximumInventoryEntries = MAX_INVENTORY_ENTRIES,
} = {}) {
  const reject = reason => ({ accepted: false, changed: false, reason });
  if (tile?.fg !== PHONE_BOOTH_ITEM_ID) return reject("phone-booth-gone");
  const permission = phoneBoothPermission(world, tile, playerUserID);
  if (permission) return reject(permission);
  if (!(inventory instanceof Map)) return reject("inventory-required");
  const clothing = createClothingSlots(playerClothing), worn = CLOTHING_SLOTS.map(slot => clothing[slot]);
  const stored = tile.extra?.clothing;
  if (!Array.isArray(stored) || stored.length !== 9) return reject("phone-booth-invalid-outfit");
  for (const outfit of takeAll ? [stored] : [stored, worn]) for (let slot = 0; slot < 9; slot++) {
    const id = outfit[slot]; if (id === 0) continue;
    const item = itemLookup?.byID?.get(id);
    if (!isClientInventorySafeItem(item) || item.type !== 20 || item.bodyPart !== slot) return reject("phone-booth-invalid-outfit");
    if (!takeAll && isUntradeableInventoryItem(item)) return reject("phone-booth-untradeable");
  }
  if (!takeAll) for (const id of worn) {
    if (!id) continue;
    const count = inventory.get(id), cap = Math.min(200, itemLookup.byID.get(id).maxAmount);
    if (!Number.isInteger(count) || count < 1 || count > cap) return reject("phone-booth-item-not-owned");
  }
  const after = new Map(inventory), nextStored = [...stored], returnedItemIDs = [];
  // Swaps may use backpack slots freed by the outgoing outfit. Equal slots
  // exchange no copies, so even a full identical stack remains unchanged.
  if (!takeAll) for (let slot = 0; slot < 9; slot++) {
    const id = worn[slot]; if (!id || id === stored[slot]) continue;
    const remaining = after.get(id) - 1;
    if (remaining) after.set(id, remaining); else after.delete(id);
  }
  for (let slot = 0; slot < 9; slot++) {
    const id = stored[slot];
    if (!takeAll && id === worn[slot]) continue;
    if (id) {
      const credit = creditCreativeStack(after, itemLookup.byID.get(id), 1, { maximumEntries: maximumInventoryEntries });
      if (!credit.accepted) return reject("phone-booth-backpack-full");
      returnedItemIDs.push(id);
    }
    nextStored[slot] = takeAll ? 0 : worn[slot];
  }
  const changed = nextStored.some((id, slot) => id !== stored[slot]);
  return { accepted: true, changed, inventoryChanged: changed, clothingChanged: changed && !takeAll,
    reason: changed ? takeAll ? "phone-booth-returned" : "phone-booth-swapped" : takeAll ? "phone-booth-empty" : "phone-booth-unchanged",
    extra: { clothing: nextStored }, inventory: after, returnedItemIDs,
    playerClothing: takeAll ? clothing : Object.fromEntries(CLOTHING_SLOTS.map((slot, i) => [slot, stored[i]])),
  };
}
