import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { createWorldLockExtra } from "../src/tile-extra.mjs";
import { createStorageExtra } from "../src/storage-extra.mjs";
import { isClientInventorySafeItem } from "../src/sandbox-protocol.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { buildStorageDialog } from "../src/interactive-tiles.mjs";
import { storageDialogSnapshot, selectStorageDialogItem, bindStorageQuantitySubmission } from "../src/storage-ui.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function fixture(contents = [{ itemID: 2, amount: 3 }, { itemID: 2, amount: 7 }]) {
  const world = LocalWorld.create("STORAGEUI", 10, 10, { itemLookup });
  Object.assign(world.tileAt(1, 1), { fg: 242, extra: createWorldLockExtra() });
  Object.assign(world.tileAt(2, 2), { fg: 6286, extra: createStorageExtra({ contents }) });
  return world;
}
const options = () => ({ inventory: new Map([[2, 20]]), itemLookup, isInventorySafeItem: isClientInventorySafeItem });
const fields = { dialog_name: "storage_edit", tilex: "2|", tiley: "2|" };

test("storage menu emits a backpack picker and one clickable icon per stack without numeric item inputs", () => {
  const world = fixture(), tile = world.tileAt(2, 2), dialog = buildStorageDialog(tile, 2, 2, "Storage", () => "Dirt");
  assert.match(dialog, /add_item_picker\|storage_pick\|/);
  assert.match(dialog, /add_button_with_icon\|storage_stack_0\|Dirt\|frame\|2\|3\|/);
  assert.match(dialog, /add_button_with_icon\|storage_stack_1\|Dirt\|frame\|2\|7\|/);
  assert.doesNotMatch(dialog, /add_text_input\|storage_(?:item_id|amount)/);
  const before = JSON.stringify(world.toJSON()), context = options();
  const selected = selectStorageDialogItem(world, { ...fields, storage_pick: "2|" }, storageDialogSnapshot(tile), context);
  assert.equal(selected.accepted, true);
  assert.match(selected.dialog, /add_text_input\|storage_amount\|Amount\|20\|3\|/);
  assert.match(selected.dialog, /end_dialog\|storage_quantity\|Cancel/);
  assert.equal(JSON.stringify(world.toJSON()), before);
  assert.equal(context.inventory.get(2), 20);
});

test("withdrawal binds the exact selected stack and ignores forged item/index fields", () => {
  const world = fixture(), tile = world.tileAt(2, 2), context = options();
  const selected = selectStorageDialogItem(world, { ...fields, buttonClicked: "storage_stack_1|" }, storageDialogSnapshot(tile), context);
  assert.equal(selected.selection.stackIndex, 1);
  const bound = bindStorageQuantitySubmission(tile, { ...fields, buttonClicked: "storage_withdraw|", storage_amount: "2|", storage_item_id: "736", storage_stack_index: "0" }, selected.selection);
  const result = stageInteractiveDialogReturn(world, bound.fields, context);
  assert.equal(result.inventory.get(2), 22);
  assert.deepEqual(result.world.tileAt(2, 2).extra.contents, [{ itemID: 2, amount: 3 }, { itemID: 2, amount: 5 }]);
  assert.equal(bindStorageQuantitySubmission(tile, { buttonClicked: "Cancel" }, selected.selection).cancelled, true);
  tile.extra.contents[0].amount = 1;
  assert.equal(bindStorageQuantitySubmission(tile, { buttonClicked: "storage_withdraw" }, selected.selection).reason, "storage-selection-expired");
});

test("stale menu selections, forbidden picker items, and changed ownership are rejected without mutation", () => {
  const world = fixture(), tile = world.tileAt(2, 2), snapshot = storageDialogSnapshot(tile), context = options();
  context.inventory.set(736, 1);
  assert.equal(selectStorageDialogItem(world, { ...fields, storage_pick: "736" }, snapshot, context).reason, "storage-untradeable-item");
  assert.equal(selectStorageDialogItem(world, { ...fields, storage_pick: "18" }, snapshot, context).reason, "storage-protected-item");
  assert.equal(selectStorageDialogItem(world, { ...fields, buttonClicked: "storage_stack_99" }, snapshot, context).reason, "storage-missing-item");
  tile.extra.contents.reverse();
  assert.equal(selectStorageDialogItem(world, { ...fields, buttonClicked: "storage_stack_0" }, snapshot, context).reason, "storage-selection-expired");
  world.tileAt(1, 1).extra.ownerUserID = 2;
  assert.equal(selectStorageDialogItem(world, { ...fields, storage_pick: "2" }, snapshot, context).reason, "storage-owner-only");
  assert.equal(context.inventory.get(2), 20);
});

test("selecting a legacy fish stack recovers its exact weight even when another same-species stack is larger", () => {
  const world = fixture([{ itemID: 3000, amount: 12 }, { itemID: 3000, amount: 6 }]);
  const tile = world.tileAt(2, 2), context = { ...options(), inventory: new Map() };
  const selected = selectStorageDialogItem(world, { ...fields, buttonClicked: "storage_stack_1" }, storageDialogSnapshot(tile), context);
  const bound = bindStorageQuantitySubmission(tile, { ...fields, buttonClicked: "storage_withdraw", storage_amount: "6" }, selected.selection);
  const result = stageInteractiveDialogReturn(world, bound.fields, context);
  assert.equal(result.inventory.get(3000), 6);
  assert.deepEqual(result.world.tileAt(2, 2).extra.contents, [{ itemID: 3000, amount: 12 }]);
});
