import { VENDING_ITEM_IDS, sanitizeVendingExtra } from "./vending-extra.mjs";
import { worldLockTile } from "./lock-behavior.mjs";
import { governingLock, ownsLock } from "./lock-permissions.mjs";
import { creditCreativeStack, isClientInventorySafeItem } from "./sandbox-protocol.mjs";
import { clothingAfterItemRemoval, isUntradeableInventoryItem } from "./inventory-actions.mjs";

export const vendingSnapshot = tile => JSON.stringify({ fg: tile?.fg, extra: tile?.extra });
export const vendingStockLimit = tile => tile?.fg === 9268 ? 9999 : 5199;
export const vendingStanding = (x, y, playerX, playerY) =>
  Number.isFinite(playerX) && Number.isFinite(playerY) && playerX >= 0 && playerY >= 0 &&
  Math.abs(playerX - x * 32) <= 15 && Math.abs(playerY - y * 32) <= 15;

export function vendingOwnerPermission(world, tile, playerUserID = 1) {
  if (!worldLockTile(world)) return "vending-world-lock-required";
  return ownsLock(governingLock(world, tile), playerUserID) ? null : "vending-owner-required";
}

export function vendingMessage(reason) {
  return {
    "vending-world-lock-required": "This machine needs a World-Locked world.",
    "vending-owner-required": "Only the machine's owner can change its stock, price or earnings.",
    "vending-too-far": "Get closer!",
    "vending-occupied": "Empty the machine before choosing another item.",
    "vending-item-rejected": "That item cannot be stocked in a vending machine.",
    "item-not-owned": "You need that item in your backpack.",
    "vending-full": "The machine is full.",
    "vending-backpack-full": "You don't have room in your backpack.",
    "vending-empty": "The machine is empty.",
    "vending-price-invalid": "Choose one price mode: up to 20000 World Locks per item, or 200 items per World Lock.",
    "vending-deposited": "Owned items added to the machine.",
    "vending-returned": "Items returned to your backpack. Any remaining stock stays in the machine.",
    "vending-withdrawn": "Earnings collected. Any remaining World Locks stay in the machine.",
    "vending-no-earnings": "There are no earnings to collect.",
    "vending-price-updated": "The vending price was updated.",
    "vending-not-empty": "Empty the machine and collect its earnings before breaking it.",
  }[reason] ?? `The vending action was ignored (${reason}).`;
}

const integerField = value => typeof value === "string" && /^\d{1,5}\|*$/.test(value) ? Number.parseInt(value, 10) : null;
const cleanButton = value => String(value ?? "").replace(/\|+$/, "");

// Stock and earnings are ledger balances, never editable form values. Return
// complete after-images so the caller can commit inventory and tile together.
export function planVendingOwnerAction(world, tile, fields, inventory, {
  itemLookup = world?.itemLookup, playerUserID = 1, playerClothing = {},
  maximumInventoryEntries, nowMs = Date.now(),
} = {}) {
  const reject = reason => ({ accepted: false, changed: false, reason });
  if (!VENDING_ITEM_IDS.has(tile?.fg)) return reject("vending-gone");
  const previous = sanitizeVendingExtra(tile.extra);
  const button = cleanButton(fields.buttonClicked);
  if (["Cancel", "Close"].includes(button)) return { accepted: true, changed: false, reason: "vending-cancelled" };
  const permission = vendingOwnerPermission(world, tile, playerUserID);
  if (permission) return reject(permission);
  if (!(inventory instanceof Map)) return reject("inventory-required");
  if (!Number.isSafeInteger(nowMs) || nowMs < 0 || nowMs > Number.MAX_SAFE_INTEGER - 15000) return reject("invalid-vending-clock");
  const extra = { ...previous }, after = new Map(inventory);
  const success = (reason, inventoryChanged = false, details = {}) => ({
    accepted: true, changed: JSON.stringify(previous) !== JSON.stringify(extra),
    reason, extra, inventory: after, inventoryChanged, ...details,
  });
  if (Object.hasOwn(fields, "stockitem") || button === "addstocks") {
    if (Object.hasOwn(fields, "stockitem") && (button || previous.itemID || previous.stock)) return reject("vending-occupied");
    const itemID = button === "addstocks" ? previous.itemID : integerField(fields.stockitem);
    const item = itemLookup?.byID?.get(itemID);
    if (!isClientInventorySafeItem(item) || isUntradeableInventoryItem(item) || item.type === 64 ||
        [18, 32, 242, 1796, 7188, 1424, 5816].includes(item.id)) return reject("vending-item-rejected");
    const owned = inventory.get(item.id);
    if (!Number.isInteger(owned) || owned <= 0 || owned > Math.min(200, item.maxAmount)) return reject("item-not-owned");
    const amount = Math.min(owned, vendingStockLimit(tile) - previous.stock);
    if (amount <= 0) return reject("vending-full");
    if (amount === owned) after.delete(item.id); else after.set(item.id, owned - amount);
    Object.assign(extra, { itemID: item.id, stock: previous.stock + amount, readyAt: nowMs + 15000 });
    const appearance = clothingAfterItemRemoval(playerClothing, item.id, owned - amount);
    return success("vending-deposited", true, { amount, playerClothing: appearance.clothing, clothingChanged: appearance.clothingChanged });
  }
  if (button === "pullstocks") {
    if (!previous.itemID || !previous.stock) return reject("vending-empty");
    const item = itemLookup?.byID?.get(previous.itemID);
    const amount = Math.min(previous.stock, Math.min(200, item?.maxAmount ?? 0) - (after.get(previous.itemID) ?? 0));
    if (amount <= 0 || !creditCreativeStack(after, item, amount, { maximumEntries: maximumInventoryEntries }).accepted) return reject("vending-backpack-full");
    extra.stock -= amount;
    if (!extra.stock) { extra.itemID = 0; extra.price = 0; delete extra.readyAt; }
    return success("vending-returned", true, { amount });
  }
  if (button === "withdraw") {
    if (!previous.worldLockCount) return reject("vending-no-earnings");
    // Match the reference's WL-first payout, then DL/WL when a single WL
    // stack cannot hold the earnings. Excess DL value remains in the machine.
    const wl = itemLookup?.byID?.get(242), dl = itemLookup?.byID?.get(1796);
    if (creditCreativeStack(after, wl, previous.worldLockCount, { maximumEntries: maximumInventoryEntries }).accepted) {
      extra.worldLockCount = 0;
    } else {
      const diamonds = Math.min(200, Math.floor(previous.worldLockCount / 100));
      const locks = previous.worldLockCount % 100;
      if (!diamonds || !creditCreativeStack(after, dl, diamonds, { maximumEntries: maximumInventoryEntries }).accepted ||
          !creditCreativeStack(after, wl, locks, { maximumEntries: maximumInventoryEntries }).accepted) return reject("vending-backpack-full");
      extra.worldLockCount -= diamonds * 100 + locks;
    }
    return success("vending-withdrawn", true, { amount: previous.worldLockCount - extra.worldLockCount });
  }
  if (button === "Update") {
    if (!previous.itemID || !previous.stock) return reject("vending-empty");
    const price = integerField(fields.setprice), perItem = integerField(fields.chk_peritem), perLock = integerField(fields.chk_perlock);
    if (price === null || ![0, 1].includes(perItem) || ![0, 1].includes(perLock) || perItem + perLock !== 1 ||
        price > (perLock ? 200 : 20000)) return reject("vending-price-invalid");
    extra.price = perLock && price ? -price : price;
    if (extra.price !== previous.price) extra.readyAt = nowMs + 15000;
    return success("vending-price-updated");
  }
  return reject("invalid-vending-action");
}
