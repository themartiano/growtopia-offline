import { isStorageTile } from "./interactive-tiles.mjs";
import { stageInteractiveDialogReturn } from "./interactive-transactions.mjs";
import { sanitizeStorageExtra } from "./storage-extra.mjs";
import { LOCAL_OWNER_USER_ID, worldLockTile } from "./lock-behavior.mjs";
import { parseInventoryActionItemID } from "./inventory-actions.mjs";

const clean = (value) => String(value ?? "").replace(/[|\r\n]/g, " ").slice(0, 160);
export function storageDialogSnapshot(tile) {
  return { foregroundID: tile?.fg, contents: JSON.stringify(sanitizeStorageExtra(tile?.extra).contents) };
}
export function buildStorageQuantityDialog(selection, item, x, y) {
  const depositing = selection.action === "deposit";
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|${depositing ? "Store" : "Withdraw"} ${clean(item.name)}|left|${item.id}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    `add_textbox|${depositing ? "In your backpack" : "In this stored stack"}: ${selection.amount}. How many ${depositing ? "to store" : "to withdraw"}?|left|`,
    `add_text_input|storage_amount|Amount|${selection.amount}|3|`,
    ...(depositing ? ["add_smalltext|Depositing the last copy of a worn item also unequips it.|"] : []),
    `add_button|storage_${selection.action}|${depositing ? "Store Items" : "Remove Items"}|noflags|0|0|`,
    "end_dialog|storage_quantity|Cancel||",
  ].join("\n");
}

// Selection does not transfer items. Its server-owned context binds the later
// quantity to a specific item and, for withdrawal, the exact displayed stack.
export function selectStorageDialogItem(world, fields, snapshot, options) {
  const x = Number.parseInt(fields.tilex, 10), y = Number.parseInt(fields.tiley, 10);
  const tile = world.tileAt(x, y);
  if (!isStorageTile(tile) || tile.fg !== snapshot?.foregroundID) return { accepted: false, reason: "storage-gone" };
  if (worldLockTile(world)?.tile.extra?.ownerUserID !== (options.playerUserID ?? LOCAL_OWNER_USER_ID)) return { accepted: false, reason: "storage-owner-only" };
  let selection;
  if (Object.hasOwn(fields, "storage_pick")) {
    const itemID = parseInventoryActionItemID(fields.storage_pick);
    const item = options.itemLookup.byID.get(itemID);
    if (!item || !options.isInventorySafeItem(item)) return { accepted: false, reason: "storage-item-unsafe" };
    const amount = options.inventory.get(itemID) ?? 0;
    // Reuse transfer admission on isolated copies so selection and final
    // confirmation enforce the same protected-item and eligibility rules.
    const admitted = stageInteractiveDialogReturn(world, {
      ...fields, dialog_name: "storage_edit", buttonClicked: "storage_deposit",
      storage_item_id: String(itemID), storage_amount: "1",
    }, options);
    if (!admitted.accepted) return admitted;
    selection = { action: "deposit", itemID, amount, foregroundID: tile.fg };
  } else {
    const match = /^storage_stack_(\d{1,2})\|*$/.exec(fields.buttonClicked ?? "");
    if (!match) return { accepted: false, reason: "storage-selection-invalid" };
    if (storageDialogSnapshot(tile).contents !== snapshot.contents) return { accepted: false, reason: "storage-selection-expired" };
    const stackIndex = Number(match[1]);
    const entry = sanitizeStorageExtra(tile.extra).contents[stackIndex];
    if (!entry) return { accepted: false, reason: "storage-missing-item" };
    selection = { action: "withdraw", itemID: entry.itemID, amount: entry.amount, stackIndex, ...snapshot };
  }
  const item = options.itemLookup.byID.get(selection.itemID);
  if (!item || !options.isInventorySafeItem(item)) return { accepted: false, reason: "storage-item-unsafe" };
  return { accepted: true, selection, dialog: buildStorageQuantityDialog(selection, item, x, y) };
}

export function bindStorageQuantitySubmission(tile, fields, selection) {
  if (String(fields.buttonClicked ?? "").replace(/\|+$/, "") !== `storage_${selection.action}`) return { accepted: true, cancelled: true };
  if (!isStorageTile(tile) || tile.fg !== selection.foregroundID ||
      (selection.action === "withdraw" && storageDialogSnapshot(tile).contents !== selection.contents)) {
    return { accepted: false, reason: "storage-selection-expired" };
  }
  return {
    accepted: true,
    fields: { ...fields, dialog_name: "storage_edit", storage_item_id: String(selection.itemID),
      ...(selection.action === "withdraw" ? { storage_stack_index: String(selection.stackIndex) } : {}),
    },
  };
}
