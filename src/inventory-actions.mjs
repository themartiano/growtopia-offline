import { stageMergedDroppedObject } from "./dropped-object-merging.mjs";
import { CLOTHING_SLOTS, createClothingSlots } from "./wearable-effects.mjs";

function dialogText(value, maximum = 160) {
  return String(value ?? "")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/[|\r\n]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximum);
}

function validItem(item) {
  return Boolean(
    item &&
    Number.isInteger(item.id) &&
    item.id >= 0 &&
    item.id <= 0xffff &&
    typeof item.name === "string",
  );
}

function heldCount(value) {
  return Number.isInteger(value) && value >= 1 && value <= 200 ? value : null;
}

export function parseInventoryActionItemID(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,5})\|*$/.exec(value);
  if (!match) return null;
  const itemID = Number.parseInt(match[1], 10);
  return itemID >= 0 && itemID <= 0xffff ? itemID : null;
}

export function parseLocalInventoryAmount(value, maximum) {
  if (!Number.isInteger(maximum) || maximum < 1 || maximum > 200) return null;
  if (typeof value !== "string" || !/^\d{1,3}\|*$/.test(value)) return null;
  const amount = Number.parseInt(value, 10);
  return amount >= 1 && amount <= maximum ? amount : null;
}

export function isUntradeableInventoryItem(item) {
  return Boolean((item?.flags ?? 0) & 0x8000);
}

export function clothingAfterItemRemoval(clothing, itemID, remaining) {
  const afterClothing = createClothingSlots(clothing);
  const unequippedSlots = remaining === 0
    ? CLOTHING_SLOTS.filter((slot) => afterClothing[slot] === itemID)
    : [];
  for (const slot of unequippedSlots) afterClothing[slot] = 0;
  return { clothing: afterClothing, clothingChanged: unequippedSlots.length > 0 };
}

export function stageLocalInventoryTrash(
  inventory,
  itemID,
  amount,
  { protectedItemIDs = new Set([18, 32]), item = null, clothing = null } = {},
) {
  if (
    !(inventory instanceof Map) ||
    !Number.isInteger(itemID) ||
    !Number.isInteger(amount) ||
    amount < 1
  ) {
    return { accepted: false, changed: false, reason: "invalid-removal" };
  }
  const protectedIDs = protectedItemIDs instanceof Set
    ? protectedItemIDs
    : new Set(protectedItemIDs ?? []);
  if (protectedIDs.has(itemID)) {
    return { accepted: false, changed: false, reason: "protected-item" };
  }
  const current = inventory.get(itemID);
  if (!Number.isInteger(current) || current < 1) {
    return { accepted: false, changed: false, reason: "item-not-present" };
  }
  if (amount > current) {
    return { accepted: false, changed: false, reason: "amount-exceeds-stack" };
  }
  // PETFISH counts encode the fish's weight, not independently removable fish.
  if (item?.type === 64 && amount !== current) {
    return { accepted: false, changed: false, reason: "whole-fish-required" };
  }
  const afterInventory = new Map(inventory);
  const remaining = current - amount;
  if (remaining === 0) afterInventory.delete(itemID);
  else afterInventory.set(itemID, remaining);
  return {
    accepted: true,
    changed: true,
    reason: "item-amount-removed",
    inventory: afterInventory,
    removed: amount,
    remaining,
    ...(clothing === null ? {} : clothingAfterItemRemoval(clothing, itemID, remaining)),
  };
}

/**
 * Stage a native inventory-menu Drop as a conserved transfer from backpack to
 * world. Neither authoritative input is mutated; the caller can durably commit
 * both returned after-images before exposing either one to the client.
 *
 * `/drop` deliberately does not use this helper: that sandbox command creates
 * a creative copy and leaves the backpack unchanged.
 */
export function stageLocalInventoryDrop(
  world,
  inventory,
  item,
  amount,
  position,
  { protectedItemIDs = new Set([18, 32]), clothing = null } = {},
) {
  if (isUntradeableInventoryItem(item)) {
    return { accepted: false, changed: false, reason: "untradeable-item" };
  }
  const removal = stageLocalInventoryTrash(inventory, item?.id, amount, {
    protectedItemIDs,
    item,
    clothing,
  });
  if (!removal.accepted) return removal;

  const objectStage = stageMergedDroppedObject(
    world,
    item,
    amount,
    position ?? {},
  );
  if (!objectStage.accepted) {
    return {
      accepted: false,
      changed: false,
      reason: objectStage.reason,
      maximum: objectStage.maximum,
    };
  }

  return {
    accepted: true,
    changed: true,
    reason: "inventory-drop-staged",
    inventory: removal.inventory,
    removed: removal.removed,
    remaining: removal.remaining,
    ...(removal.clothing ? { clothing: removal.clothing, clothingChanged: removal.clothingChanged } : {}),
    object: objectStage.object,
    modifiedObjects: objectStage.modifiedObjects,
    removedObjects: objectStage.removedObjects,
    lastDroppedObjectUID: objectStage.lastDroppedObjectUID,
    droppedObjects: objectStage.droppedObjects,
  };
}

export function buildLocalItemInfoDialog(item, inventoryCount) {
  const held = heldCount(inventoryCount);
  if (!validItem(item) || held === null) return null;
  const description = dialogText(item.description, 900) ||
    "No description is present in the pinned local catalogue.";
  const grow = Number.isInteger(item.growTime) && item.growTime > 0
    ? ` - Grow time: ${item.growTime}s`
    : "";
  const rarity = Number.isInteger(item.rarity) && item.rarity > 0
    ? item.rarity
    : "none";
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`w${dialogText(item.name, 96)}\`\`|left|${item.id}|`,
    `add_textbox|${description}|left|`,
    "add_spacer|small|",
    `add_smalltext|Backpack: ${item.type === 64 ? `1 fish - Weight: ${held} lb` : held} - Item ID: ${item.id}|left|`,
    `add_smalltext|Type: ${Number.isInteger(item.type) ? item.type : 0} - Material: ${Number.isInteger(item.material) ? item.material : 0} - Rarity: ${rarity}${grow}|left|`,
    "add_quick_exit|",
    "end_dialog|local_inventory_info|Close||",
  ].join("\n");
}

export function buildLocalInventoryDropDialog(item, inventoryCount, { equipped = false } = {}) {
  const held = heldCount(inventoryCount);
  if (!validItem(item) || held === null) return null;
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`wDrop ${dialogText(item.name, 80)}\`\`|left|${item.id}|`,
    "add_textbox|Drop items beside your player. Walk over them to collect them again.|left|",
    "add_smalltext|Need a free creative copy instead? Use the /drop command.|left|",
    ...(equipped ? ["add_smalltext|Dropping your last copy will also unequip this item.|left|"] : []),
    ...(item.type === 64 ? ["add_smalltext|A fish must be dropped at its full weight.|left|"] : []),
    `add_text_input|inventory_amount|Amount|${item.type === 64 ? held : 1}|${String(held).length}|`,
    "add_button|inventory_drop_confirm|`wDrop local object``|noflags|0|0|",
    "add_quick_exit|",
    "end_dialog|local_inventory_drop|Cancel||",
  ].join("\n");
}

export function buildLocalInventoryTrashDialog(item, inventoryCount, { equipped = false, recycle = false, maxGemsPerItem = 0, recycleReward } = {}) {
  const held = heldCount(inventoryCount);
  if (!validItem(item) || held === null) return null;
  const maximum = recycleReward?.maximum ?? maxGemsPerItem;
  const rewardText = recycleReward?.kind === "fixed"
    ? `Recycle refund: ${maximum} gems per item; ${maximum * held} for this full stack.`
    : recycleReward?.kind === "store-estimate"
      ? `Offline store estimate: ${maximum} gems per item; ${maximum * held} for this full stack. Estimated from purchase price; the live-game refund may differ.`
    : recycleReward?.kind === "unknown"
      ? "Recycle value not yet verified; this offline version gives 0 gems."
      : `Offline estimate: 0-${maximum} gems per item; up to ${maximum * held} for this full stack. Each item rolls separately; gems are not guaranteed.`;
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`wRemove ${dialogText(item.name, 80)}\`\`|left|${item.id}|`,
    `add_textbox|${recycle ? "Recycle" : "Trash"} items from your backpack. You currently have ${held}. Removed items cannot be recovered.|left|`,
    ...(recycle ? [`add_smalltext|${rewardText}|left|`] : []),
    ...(equipped ? ["add_smalltext|Trashing your last copy will also unequip this item.|left|"] : []),
    ...(item.type === 64 ? ["add_smalltext|A fish must be trashed at its full weight.|left|"] : []),
    `add_text_input|inventory_amount|Amount|${held}|${String(held).length}|`,
    "add_button|inventory_trash_confirm|`4Remove from backpack``|noflags|0|0|",
    "add_quick_exit|",
    "end_dialog|local_inventory_trash|Cancel||",
  ].join("\n");
}

export function buildLocalInventoryTrashConfirmationDialog(item, amount) {
  if (!validItem(item) || heldCount(amount) === null || !isUntradeableInventoryItem(item)) return null;
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`4Trash untradeable item?\`\`|left|${item.id}|`,
    `add_textbox|You are about to permanently trash ${amount} ${dialogText(item.name, 80)}. This item is untradeable. You cannot recover it after confirming.|left|`,
    "add_button|inventory_trash_final_confirm|`4Yes, permanently trash``|noflags|0|0|",
    "add_quick_exit|",
    "end_dialog|local_inventory_trash_confirm|Cancel||",
  ].join("\n");
}
