import { vendingOwnerPermission, vendingSnapshot, vendingStanding } from "./vending-inventory.mjs";
import { isGemBalance } from "./gems.mjs";

export const DIGIVEND_UPGRADE_COST = 4000;
const button = value => String(value ?? "").replace(/\|+$/, "");
const coordinate = value => typeof value === "string" && /^\d{1,3}\|*$/.test(value) ? Number.parseInt(value, 10) : null;

export function vendingUpgradeAdmission(world, tile, { playerUserID = 1, playerGems } = {}) {
  if (tile?.fg !== 2978) return "vending-upgrade-unavailable";
  const permission = vendingOwnerPermission(world, tile, playerUserID);
  if (permission) return permission;
  if (!isGemBalance(playerGems) || playerGems < DIGIVEND_UPGRADE_COST) return "vending-upgrade-gems-required";
  return null;
}

export function vendingUpgradeMessage(reason) {
  return {
    "vending-upgrade-unavailable": "Only an ordinary Vending Machine can be upgraded.",
    "vending-upgrade-gems-required": "You need 4000 gems to upgrade this machine.",
    "vending-upgrade-expired": "That upgrade confirmation expired. Open the machine again.",
    "vending-upgraded": "Upgraded to a DigiVend Machine for 4000 gems.",
  }[reason] ?? null;
}

export function requestVendingUpgrade(world, fields, context, options = {}) {
  const x = coordinate(fields.tilex), y = coordinate(fields.tiley), tile = world?.tileAt(x, y);
  const reject = reason => ({ accepted: false, changed: false, reason });
  if (!context || context.dialogName !== "vending_edit" || context.worldName !== world?.name || context.x !== x || context.y !== y ||
      context.vendingSnapshot !== vendingSnapshot(tile) || button(fields.buttonClicked) !== "upgradedigital") return reject("vending-upgrade-expired");
  if (!vendingStanding(x, y, options.playerX, options.playerY)) return reject("vending-too-far");
  const reason = vendingUpgradeAdmission(world, tile, options);
  if (reason) return reject(reason);
  return { accepted: true, x, y, dialog: [
    "set_default_color|`o", "add_label_with_icon|big|Upgrade to DigiVend|left|9268|",
    `embed_data|tilex|${x}`, `embed_data|tiley|${y}`,
    "add_textbox|Upgrade this Vending Machine for 4000 gems?|left|",
    "add_smalltext|Its stock, price and earned World Locks will be kept.|",
    "end_dialog|vending_upgrade|Cancel|Upgrade|",
  ].join("\n") };
}

// Called on a staged world. The caller must save the new tile and gem balance
// as one transaction before adopting either change or notifying the client.
export function applyVendingUpgrade(world, fields, context, options = {}) {
  const x = coordinate(fields.tilex), y = coordinate(fields.tiley), tile = world?.tileAt(x, y);
  const reject = reason => ({ accepted: false, changed: false, reason, x, y });
  if (["Cancel", "Close"].includes(button(fields.buttonClicked))) return { accepted: true, changed: false, reason: "vending-upgrade-cancelled", x, y };
  if (!context || context.dialogName !== "vending_upgrade" || context.worldName !== world?.name || context.x !== x || context.y !== y ||
      context.vendingSnapshot !== vendingSnapshot(tile) || button(fields.buttonClicked) !== "Upgrade") return reject("vending-upgrade-expired");
  if (!vendingStanding(x, y, options.playerX, options.playerY)) return reject("vending-too-far");
  const reason = vendingUpgradeAdmission(world, tile, options);
  if (reason) return reject(reason);
  tile.fg = 9268;
  return { accepted: true, changed: true, gemsChanged: true, gems: options.playerGems - DIGIVEND_UPGRADE_COST, reason: "vending-upgraded", x, y };
}
