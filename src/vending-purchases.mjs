import { VENDING_ITEM_IDS, sanitizeVendingExtra } from "./vending-extra.mjs";
import { vendingStanding } from "./vending-inventory.mjs";
import { worldLockTile } from "./lock-behavior.mjs";
import { governingLock } from "./lock-permissions.mjs";
import { creditCreativeStack, isClientInventorySafeItem } from "./sandbox-protocol.mjs";
import { isUntradeableInventoryItem } from "./inventory-actions.mjs";

export const VENDING_EARNINGS_LIMIT = 1000000;
const CURRENCIES = [242, 1796, 7188];
const VALUES = [1, 100, 10000];
const clean = value => String(value ?? "").replace(/[|\r\n]/g, " ").slice(0, 160);
const button = value => String(value ?? "").replace(/\|+$/, "");
const integer = (value, signed = false) => typeof value === "string" && (signed ? /^-?\d{1,5}\|*$/ : /^\d{1,5}\|*$/).test(value) ? Number.parseInt(value, 10) : null;

export function worldLockValue(inventory) {
  if (!(inventory instanceof Map)) return null;
  let total = 0;
  for (let i = 0; i < CURRENCIES.length; i++) {
    const count = inventory.get(CURRENCIES[i]) ?? 0;
    if (!Number.isInteger(count) || count < 0 || count > 200) return null;
    total += count * VALUES[i];
  }
  return total;
}

// Pay the price's denominations, converting smaller locks upward only when
// needed and splitting larger locks for change. Preserve untouched stacks.
// The WL/DL order follows GTPS3; the same 100:1 rule extends it to BGL.
export function payWorldLockValue(inventory, cost, { itemLookup, maximumInventoryEntries } = {}) {
  const reject = reason => ({ accepted: false, reason });
  const wealth = worldLockValue(inventory);
  if (wealth === null || !Number.isSafeInteger(cost) || cost <= 0) return reject("invalid-vending-payment");
  if (cost > wealth) return reject("vending-cannot-afford");
  const counts = CURRENCIES.map(id => inventory.get(id) ?? 0);
  let remainingCost = cost;
  for (let i = 2; i >= 0; i--) {
    const needed = Math.floor(remainingCost / VALUES[i]);
    remainingCost %= VALUES[i];
    // Assemble higher denominations from available lower-denomination value.
    while (counts[i] < needed && counts.slice(0, i).reduce((sum, n, j) => sum + n * VALUES[j], 0) >= VALUES[i]) {
      let value = VALUES[i];
      for (let j = i - 1; j >= 0; j--) {
        const take = Math.min(counts[j], Math.floor(value / VALUES[j]));
        counts[j] -= take; value -= take * VALUES[j];
      }
      counts[i]++;
    }
    while (counts[i] < needed) {
      let higher = i + 1;
      while (higher < 3 && counts[higher] === 0) higher++;
      if (higher === 3) return reject("vending-cannot-afford");
      counts[higher]--;
      for (let j = higher - 1; j >= i; j--) { counts[j] += 100; if (j > i) counts[j]--; }
    }
    counts[i] -= needed;
  }
  const after = new Map(inventory);
  for (const id of CURRENCIES) after.delete(id);
  for (let i = 0; i < CURRENCIES.length; i++) {
    if (counts[i] && !creditCreativeStack(after, itemLookup?.byID?.get(CURRENCIES[i]), counts[i], { maximumEntries: maximumInventoryEntries }).accepted) return reject("vending-change-full");
  }
  return { accepted: true, inventory: after, cost };
}

// Stock and earnings may change between quote and confirmation. The offer
// identity and warm-up generation may not; remaining capacity is rechecked.
export function vendingOfferSnapshot(tile) {
  const extra = sanitizeVendingExtra(tile?.extra);
  return JSON.stringify({ fg: tile?.fg, itemID: extra.itemID, price: extra.price, readyAt: extra.readyAt ?? 0 });
}

export function vendingPurchaseAvailability(world, tile, { nowMs = Date.now() } = {}) {
  if (!VENDING_ITEM_IDS.has(tile?.fg)) return "vending-gone";
  const worldLock = worldLockTile(world)?.tile;
  if (!worldLock) return "vending-world-lock-required";
  const lock = governingLock(world, tile);
  if (lock !== worldLock && (lock?.flags & 0x80)) return "vending-public-area";
  const extra = sanitizeVendingExtra(tile.extra);
  if (!extra.itemID || !extra.stock || !extra.price || extra.price < -200 || extra.price > 20000 || (extra.price < 0 && extra.stock < -extra.price)) return "vending-out-of-order";
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) return "invalid-vending-clock";
  if ((extra.readyAt ?? 0) > nowMs) return "vending-warming-up";
  if (extra.worldLockCount >= VENDING_EARNINGS_LIMIT) return "vending-earnings-full";
  return null;
}

export function planVendingPurchase(world, tile, inventory, requestedQuantity, options = {}) {
  const reject = reason => ({ accepted: false, changed: false, reason });
  const unavailable = vendingPurchaseAvailability(world, tile, options);
  if (unavailable) return reject(unavailable);
  if (!Number.isInteger(requestedQuantity) || requestedQuantity < 1 || requestedQuantity > 200) return reject("vending-quantity-invalid");
  const extra = sanitizeVendingExtra(tile.extra);
  const item = (options.itemLookup ?? world?.itemLookup)?.byID?.get(extra.itemID);
  if (!isClientInventorySafeItem(item) || isUntradeableInventoryItem(item) || item.type === 64 || [18, 32, 242, 1796, 7188, 1424, 5816].includes(item.id)) return reject("vending-item-rejected");
  const quantity = extra.price > 0 ? requestedQuantity : Math.floor(requestedQuantity / -extra.price) * -extra.price;
  if (!quantity) return reject("vending-bundle-required");
  if (quantity > extra.stock) return reject("vending-stock-insufficient");
  const cost = extra.price > 0 ? quantity * extra.price : quantity / -extra.price;
  if (extra.worldLockCount + cost > VENDING_EARNINGS_LIMIT) return reject("vending-earnings-full");
  const payment = payWorldLockValue(inventory, cost, { ...options, itemLookup: options.itemLookup ?? world?.itemLookup });
  if (!payment.accepted) return reject(payment.reason);
  if (!creditCreativeStack(payment.inventory, item, quantity, { maximumEntries: options.maximumInventoryEntries }).accepted) return reject("vending-backpack-full");
  const offerSnapshot = vendingOfferSnapshot(tile);
  extra.stock -= quantity; extra.worldLockCount += cost;
  if (!extra.stock) { extra.itemID = 0; extra.price = 0; delete extra.readyAt; }
  return { accepted: true, changed: true, inventoryChanged: true, reason: "vending-purchased",
    inventory: payment.inventory, extra, quantity, cost, itemID: item.id, price: tile.extra.price, offerSnapshot };
}

export function vendingPurchaseMessage(reason) {
  return {
    "vending-world-lock-required": "This machine needs a World-Locked world.",
    "vending-public-area": "This machine cannot sell from a public area lock.",
    "vending-out-of-order": "This machine is out of order.",
    "vending-warming-up": "The machine is warming up. Try again in a few seconds.",
    "vending-earnings-full": "The machine cannot hold the World Locks from this purchase.",
    "vending-quantity-invalid": "Enter an item quantity from 1 to 200.",
    "vending-bundle-required": "Choose at least one World Lock's worth of items.",
    "vending-stock-insufficient": "There are not enough items in the machine for this purchase.",
    "vending-cannot-afford": "You cannot afford that many items.",
    "vending-change-full": "There is no room in your backpack for the payment change.",
    "vending-backpack-full": "There is no room in your backpack for those items.",
    "vending-offer-expired": "The vending offer changed. Open the machine again.",
    "vending-confirmation-invalid": "That purchase confirmation expired. Open the machine again.",
    "vending-too-far": "Get closer!",
  }[reason] ?? `The purchase was ignored (${reason}).`;
}

export function buildVendingBuyerDialog(world, tile, x, y, { inventory = new Map(), itemLookup = world?.itemLookup, nowMs = Date.now() } = {}) {
  const extra = sanitizeVendingExtra(tile.extra), unavailable = vendingPurchaseAvailability(world, tile, { nowMs });
  const lines = ["set_default_color|`o", `add_label_with_icon|big|${clean(itemLookup?.byID?.get(tile.fg)?.name ?? "Vending Machine")}|left|${tile.fg}|`,
    `embed_data|tilex|${x}`, `embed_data|tiley|${y}`];
  if (unavailable) return [...lines, `add_textbox|${vendingPurchaseMessage(unavailable)}|left|`, "end_dialog|vending_view|Close||"].join("\n");
  const itemName = clean(itemLookup?.byID?.get(extra.itemID)?.name ?? "Item");
  return [...lines, `add_label_with_icon|small|${extra.stock} ${itemName} available|left|${extra.itemID}|`,
    `add_textbox|${extra.price > 0 ? `${extra.price} World Locks per item` : `${-extra.price} items per World Lock`}.|left|`,
    `add_textbox|You have ${worldLockValue(inventory) ?? 0} World Locks in currency.|left|`,
    "add_text_input|buycount|How many would you like to buy?|0|3|", "end_dialog|vending_buy|Close|Buy|"].join("\n");
}

export function quoteVendingPurchase(world, fields, context, options = {}) {
  const x = integer(fields.tilex), y = integer(fields.tiley), tile = world?.tileAt(x, y);
  const reject = reason => ({ accepted: false, changed: false, reason });
  if (["Cancel", "Close"].includes(button(fields.buttonClicked))) return { accepted: true, cancelled: true };
  if (!context || context.dialogName !== "vending_buy" || context.worldName !== world?.name || context.x !== x || context.y !== y || button(fields.buttonClicked) !== "Buy") return reject("vending-confirmation-invalid");
  if (context.offerSnapshot !== vendingOfferSnapshot(tile)) return reject("vending-offer-expired");
  if (!vendingStanding(x, y, options.playerX, options.playerY)) return reject("vending-too-far");
  const result = planVendingPurchase(world, tile, options.inventory, integer(fields.buycount), options);
  if (!result.accepted) return result;
  const quote = { worldName: world.name, x, y, itemID: result.itemID, quantity: result.quantity, cost: result.cost, price: sanitizeVendingExtra(tile.extra).price, offerSnapshot: result.offerSnapshot };
  const itemName = clean((options.itemLookup ?? world.itemLookup)?.byID?.get(result.itemID)?.name ?? "Item");
  const dialog = ["set_default_color|`o", "add_label_with_icon|big|Purchase Confirmation|left|1366|",
    `embed_data|tilex|${x}`, `embed_data|tiley|${y}`, `embed_data|buycount|${quote.quantity}`, `embed_data|expectitem|${quote.itemID}`, `embed_data|expectprice|${quote.price}`,
    `add_label_with_icon|small|Give: ${quote.cost} World Locks|left|242|`,
    `add_label_with_icon|small|Get: ${quote.quantity} ${itemName}|left|${quote.itemID}|`,
    "end_dialog|vending_purchase|Cancel|OK|"].join("\n");
  return { accepted: true, quote, dialog, x, y };
}

export function confirmVendingPurchase(world, fields, quote, options = {}) {
  const reject = reason => ({ accepted: false, changed: false, reason });
  if (["Cancel", "Close"].includes(button(fields.buttonClicked))) return { accepted: true, changed: false, reason: "vending-cancelled" };
  if (!quote || button(fields.buttonClicked) !== "OK" || integer(fields.buycount) !== quote.quantity || integer(fields.expectitem) !== quote.itemID || integer(fields.expectprice, true) !== quote.price) return reject("vending-confirmation-invalid");
  const x = integer(fields.tilex), y = integer(fields.tiley), tile = world?.tileAt(x, y);
  if (quote.worldName !== world?.name || quote.x !== x || quote.y !== y) return reject("vending-confirmation-invalid");
  if (quote.offerSnapshot !== vendingOfferSnapshot(tile)) return reject("vending-offer-expired");
  if (!vendingStanding(x, y, options.playerX, options.playerY)) return reject("vending-too-far");
  const result = planVendingPurchase(world, tile, options.inventory, quote.quantity, options);
  if (!result.accepted) return result;
  if (result.cost !== quote.cost || result.quantity !== quote.quantity || result.itemID !== quote.itemID) return reject("vending-offer-expired");
  return { ...result, x, y };
}
