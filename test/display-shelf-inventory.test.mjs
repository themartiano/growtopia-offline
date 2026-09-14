import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, isClientInventorySafeItem } from "../src/sandbox-protocol.mjs";
import { DISPLAY_SHELF_ITEM_IDS } from "../src/display-shelf-extra.mjs";
import { planDisplayShelfTransfer } from "../src/display-shelf-inventory.mjs";
import { buildDisplayShelfDialog } from "../src/interactive-tiles.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { stageOrdinaryFistBreak } from "../src/loot-transactions.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const hat = [...itemLookup.byID.values()].find(i => i.type === 20 && i.bodyPart === 0 && !(i.flags & 0x8000)).id;
function fixture(id = 3794) {
  const world = LocalWorld.create("SHELVES", 40, 24, { itemLookup });
  applyBasicTileAction(world.tileAt(2, 0), itemLookup.byID.get(id), { world });
  return world;
}
const fields = { dialog_name: "display_shelf_edit", tilex: "2", tiley: "0" };
const plan = (world, inventory, action = { replace1: "2" }, options = {}) => planDisplayShelfTransfer(world, world.tileAt(2, 0), { ...fields, ...action }, inventory, { itemLookup, ...options });

test("all four shelf variants debit one owned item from every eligible catalogue family, including currencies", () => {
  for (const id of DISPLAY_SHELF_ITEM_IDS) {
    const world = fixture(id), before = structuredClone(world.toJSON());
    for (const item of itemLookup.byID.values()) {
      const inventory = new Map([[item.id, 1]]), result = plan(world, inventory, { replace2: `${item.id}|` });
      const eligible = isClientInventorySafeItem(item) && !(item.flags & 0x8000) && item.type !== 64 && ![18, 32, 1424, 5816].includes(item.id);
      assert.equal(result.accepted, eligible, `${id}: ${item.id} ${item.name}`);
      if (eligible) { assert.deepEqual(result.extra.itemIDs, [0, item.id, 0, 0]); assert.equal(result.inventory.has(item.id), false); }
      assert.equal(inventory.get(item.id), 1);
    }
    assert.deepEqual(world.toJSON(), before);
    for (const currency of [242, 1796, 7188]) assert.equal(plan(world, new Map([[currency, 1]]), { replace1: String(currency) }).accepted, true);
  }
});

test("swapping returns the old item before debiting, preserves inputs and unequips the last owned copy", () => {
  const world = fixture(); world.tileAt(2, 0).extra.itemIDs[0] = 2;
  assert.equal(plan(world, new Map([[hat, 1]]), { replace1: String(hat) }, { maximumInventoryEntries: 1 }).reason, "display-shelf-backpack-full");
  const inventory = new Map([[hat, 1], [2, 199]]), before = structuredClone(world.toJSON());
  const result = plan(world, inventory, { replace1: String(hat) }, { playerClothing: { hat } });
  assert.equal(result.inventory.get(2), 200); assert.equal(result.inventory.has(hat), false);
  assert.equal(result.playerClothing.hat, 0); assert.equal(result.clothingChanged, true);
  assert.deepEqual(inventory, new Map([[hat, 1], [2, 199]])); assert.deepEqual(world.toJSON(), before);
  assert.equal(plan(world, new Map([[hat, 1], [2, 200]]), { replace1: String(hat) }).reason, "display-shelf-backpack-full");
  const identical = plan(world, new Map([[2, 199]]));
  assert.equal(identical.reason, "display-shelf-identical"); assert.equal(identical.changed, false); assert.equal(identical.inventory.get(2), 199);
  assert.equal(plan(world, new Map([[2, 200]])).reason, "display-shelf-backpack-full");
});

test("invalid, unowned, multiple-picker and obsolete numeric-editor requests cannot mint items", () => {
  const world = fixture(), inventory = new Map([[2, 10]]), before = structuredClone(world.toJSON());
  for (const action of [{ replace1: "-2" }, { replace1: "2.0" }, { replace1: "2x" }, { replace1: "0" }, { replace1: "99999" }, { replace0: "2" }, { replace5: "2" }, { replace1: "2", replace2: "2" }, { replace1: "2", buttonClicked: "remove" }, { shelf_item_1: "2", buttonClicked: "Update" }, {}]) {
    assert.equal(plan(world, inventory, action).accepted, false);
  }
  for (const count of [undefined, 0, -1, 201, 0.5, NaN]) assert.equal(plan(world, new Map([[2, count]])).reason, "item-not-owned");
  for (const buttonClicked of ["Cancel", "Close", "Okay", "OK|"]) {
    const result = stageInteractiveDialogReturn(world, { ...fields, replace1: "2", buttonClicked }, { itemLookup, inventory });
    assert.equal(result.changed, false); assert.deepEqual(result.inventory, inventory);
  }
  assert.deepEqual(world.toJSON(), before); assert.equal(inventory.get(2), 10);
});

test("shelf editors expose owned pickers in reference order and respect governing lock access", () => {
  for (const role of ["unlocked", "owner", "admin", "public", "private", "area-private", "area-admin"]) {
    const world = fixture();
    if (role !== "unlocked") {
      applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
      const lock = world.tileAt(30, 0); lock.extra.ownerUserID = role === "owner" || role.startsWith("area-") ? 1 : 2;
      lock.extra.accessIDs = role === "admin" ? [1] : []; lock.flags = role === "public" ? 0x80 : 0;
      if (role.startsWith("area-")) {
        applyBasicTileAction(world.tileAt(10, 0), itemLookup.byID.get(202), { world });
        world.tileAt(10, 0).extra.ownerUserID = 2; world.tileAt(10, 0).extra.accessIDs = role === "area-admin" ? [1] : [];
        world.tileAt(2, 0).parent = 10;
      }
    }
    const accepted = !["private", "area-private"].includes(role), result = plan(world, new Map([[2, 1]]));
    assert.equal(result.accepted, accepted, role);
    const dialog = buildDisplayShelfDialog(world.tileAt(2, 0), 2, 0, "Display Shelf", [], { world });
    assert.doesNotMatch(dialog, /add_text_input|shelf_item_/);
    if (accepted) assert.deepEqual([...dialog.matchAll(/add_item_picker\|replace(\d)/g)].map(m => Number(m[1])), [2, 1, 3, 4]);
    else { assert.match(dialog, /display_shelf_view/); assert.doesNotMatch(dialog, /add_item_picker|Take All/); }
  }
});

test("Take All returns in wire order, commits completed returns and leaves the first blocked slot and all later slots", () => {
  const world = fixture(); world.tileAt(2, 0).extra.itemIDs = [2, 2, 14, 242];
  const inventory = new Map([[2, 199], [14, 10]]), before = structuredClone(world.toJSON());
  const partial = stageInteractiveDialogReturn(world, { ...fields, buttonClicked: "remove" }, { itemLookup, inventory });
  assert.equal(partial.reason, "display-shelf-partially-returned"); assert.equal(partial.inventory.get(2), 200); assert.equal(partial.inventory.get(14), 10);
  assert.deepEqual(partial.world.tileAt(2, 0).extra.itemIDs, [0, 2, 14, 242]); assert.deepEqual(world.toJSON(), before);
  assert.equal(plan(partial.world, partial.inventory, { buttonClicked: "remove" }).reason, "display-shelf-backpack-full");
  partial.inventory.set(2, 198);
  const complete = plan(partial.world, partial.inventory, { buttonClicked: "remove" });
  assert.deepEqual(complete.extra.itemIDs, [0, 0, 0, 0]); assert.equal(complete.inventory.get(2), 199); assert.equal(complete.inventory.get(14), 11); assert.equal(complete.inventory.get(242), 1);
  assert.equal(plan(fixture(), new Map(), { buttonClicked: "remove" }).reason, "display-shelf-empty");
});

test("filled shelves resist Fist and replacement; empty shelves can be broken normally", () => {
  for (const id of DISPLAY_SHELF_ITEM_IDS) {
    const world = fixture(id), tile = world.tileAt(2, 0); tile.extra.itemIDs[3] = 242;
    const before = structuredClone(world.toJSON()), inventory = new Map([[2, 1]]);
    assert.equal(stageOrdinaryFistBreak(world, 2, 0, itemLookup.byID.get(18), itemLookup, { inventory, sample: 0 }).reason, "display-shelf-not-empty");
    assert.equal(applyBasicTileAction(tile, itemLookup.byID.get(2), { world, replace: true }).changed, false);
    assert.deepEqual(world.toJSON(), before);
    tile.extra.itemIDs[3] = 0;
    const broken = stageOrdinaryFistBreak(world, 2, 0, itemLookup.byID.get(18), itemLookup, { inventory, sample: 0 });
    assert.equal(broken.accepted, true); assert.equal(broken.afterWorld.tileAt(2, 0).fg, 0);
  }
});

test("deposit, swap, complete and partial returns recover world/player together after durable write failures", () => {
  for (const direction of ["put", "swap", "take", "partial"]) for (const phase of ["journal", "world", "player"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-shelf-transfer-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup }), world = fixture();
      world.tileAt(2, 0).extra.itemIDs = direction === "partial" ? [2, 14, 242, 0] : direction === "put" ? [0, 0, 0, 0] : [14, 0, 0, 0];
      store.saveWorldAndPlayerState(world, { inventory: new Map([[2, 5], [14, direction === "partial" ? 200 : 5]]), gems: 123 });
      const player = store.loadPlayerState(), result = stageInteractiveDialogReturn(world, { ...fields, ...(["put", "swap"].includes(direction) ? { replace1: "2" } : { buttonClicked: "remove" }) }, { itemLookup, inventory: player.inventory });
      assert.equal(result.accepted, true); assert.equal(result.changed, true);
      const blocked = (phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath(world.name) : join(directory, "player.json")) + ".tmp";
      mkdirSync(blocked); assert.throws(() => store.saveWorldAndPlayerState(result.world, { ...player, inventory: result.inventory })); rmSync(blocked, { recursive: true });
      const reopened = new LocalSandboxStore(directory, { itemLookup }); assert.equal(reopened.recoverPendingTransaction().recovered, phase !== "journal");
      if (phase === "journal") { assert.deepEqual(reopened.loadWorld(world.name).toJSON(), world.toJSON()); assert.deepEqual(reopened.loadPlayerState().inventory, player.inventory); reopened.saveWorldAndPlayerState(result.world, { ...player, inventory: result.inventory }); }
      assert.deepEqual(reopened.loadWorld(world.name).toJSON(), result.world.toJSON()); assert.deepEqual(reopened.loadPlayerState().inventory, result.inventory); assert.equal(reopened.loadPlayerState().gems, 123);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
