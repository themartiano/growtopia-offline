import { creditCreativeStack, isClientInventorySafeItem, MAX_LEGACY_INVENTORY_ENTRIES } from "./sandbox-protocol.mjs";
import { clothingAfterItemRemoval, isUntradeableInventoryItem } from "./inventory-actions.mjs";
import { createClothingSlots } from "./wearable-effects.mjs";

const PROTECTED_ITEMS = new Set([18, 32]);
const OWNERSHIP_KEYS = new Set([1424, 5816]);
const validCount = count => Number.isInteger(count) && count > 0 && count <= 200;
const validID = id => Number.isInteger(id) && id > 0 && id <= 0xffff;
const sameInventory = (a, b) => a.size === b.size && [...a].every(([id, count]) => b.get(id) === count);

// This only stages after-images. The caller must bind current sessions and both
// confirmations, then durably save BOTH players before publishing either one.
export function planTradeExchange(left, right, { itemLookup,
  maximumInventoryEntries = MAX_LEGACY_INVENTORY_ENTRIES } = {}) {
  const reject = (reason, side, itemID) => ({ accepted: false, changed: false, reason,
    ...(side ? { side } : {}), ...(itemID === undefined ? {} : { itemID }) });
  if (!(itemLookup?.byID instanceof Map) || !Number.isInteger(maximumInventoryEntries)
    || maximumInventoryEntries < 1 || maximumInventoryEntries > MAX_LEGACY_INVENTORY_ENTRIES) {
    return reject("trade-invalid-options");
  }
  for (const [side, player] of [["left", left], ["right", right]]) {
    if (!Number.isSafeInteger(player?.userID) || player.userID < 1
      || !(player.inventory instanceof Map) || !(player.offer instanceof Map)
      || [...player.inventory].some(([id, count]) => !validID(id) || !validCount(count))) {
      return reject("trade-invalid-player", side);
    }
    if (player.offer.size > 4) return reject("trade-too-many-items", side);
    for (const [id, count] of player.offer) {
      if (!validID(id) || !validCount(count)) return reject("trade-invalid-offer", side, id);
      const item = itemLookup.byID.get(id);
      if (!isClientInventorySafeItem(item) || isUntradeableInventoryItem(item) || PROTECTED_ITEMS.has(id)) {
        return reject("trade-item-rejected", side, id);
      }
      // A key transfers world/guild ownership as well as inventory. Ordinary
      // item swapping cannot fulfill that transaction.
      if (OWNERSHIP_KEYS.has(id)) return reject("trade-ownership-transfer-required", side, id);
      const owned = player.inventory.get(id) ?? 0;
      if (count > owned) return reject("trade-item-not-owned", side, id);
      if (item.type === 64 && count !== owned) return reject("trade-whole-fish-required", side, id);
    }
  }
  if (left.userID === right.userID || left.inventory === right.inventory) return reject("trade-same-player");
  if (!left.offer.size && !right.offer.size) return reject("trade-empty");
  const after = [left, right].map(player => ({ userID: player.userID,
    inventory: new Map(player.inventory), clothing: createClothingSlots(player.clothing), clothingChanged: false }));
  // Subtract both offers first: outgoing stacks can free slots and create room
  // in incoming stacks. A rejected addition only touches these private copies.
  for (const [index, player] of [left, right].entries()) {
    for (const [id, count] of player.offer) {
      const remaining = after[index].inventory.get(id) - count;
      if (remaining) after[index].inventory.set(id, remaining);
      else after[index].inventory.delete(id);
    }
  }
  for (const [index, player] of [left, right].entries()) {
    const recipient = after[1 - index];
    for (const [id, count] of player.offer) {
      const credit = creditCreativeStack(recipient.inventory, itemLookup.byID.get(id), count,
        { maximumEntries: maximumInventoryEntries });
      if (!credit.accepted) return reject(`trade-${credit.reason}`, index ? "left" : "right", id);
    }
  }
  for (const [index, player] of [left, right].entries()) {
    const result = after[index];
    if (result.inventory.size > maximumInventoryEntries) return reject("trade-inventory-full", index ? "right" : "left");
    for (const id of player.offer.keys()) {
      const equipment = clothingAfterItemRemoval(result.clothing, id, result.inventory.get(id) ?? 0);
      result.clothing = equipment.clothing;
      result.clothingChanged ||= equipment.clothingChanged;
    }
    result.inventoryChanged = !sameInventory(player.inventory, result.inventory);
  }
  return { accepted: true, changed: after.some(player => player.inventoryChanged || player.clothingChanged),
    reason: "trade-staged", left: after[0], right: after[1] };
}
