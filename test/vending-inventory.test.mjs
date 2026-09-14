import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, foregroundRemovalBlockReason, isClientInventorySafeItem } from "../src/sandbox-protocol.mjs";
import { planVendingOwnerAction, vendingStockLimit, vendingStanding } from "../src/vending-inventory.mjs";
import { buildVendingDialog } from "../src/interactive-tiles.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { stageOrdinaryFistBreak } from "../src/loot-transactions.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const hat = [...itemLookup.byID.values()].find(i => i.type === 20 && i.bodyPart === 0 && !(i.flags & 0x8000)).id;
function fixture(id = 2978, locked = true) {
  const world = LocalWorld.create("VENDING", 40, 24, { itemLookup });
  applyBasicTileAction(world.tileAt(2, 0), itemLookup.byID.get(id), { world });
  if (locked) applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
  return world;
}
const plan = (world, fields, inventory = new Map(), options = {}) => planVendingOwnerAction(world, world.tileAt(2, 0), fields, inventory, { itemLookup, nowMs: 1000, ...options });
const stage = (world, fields, inventory = new Map(), options = {}) => stageInteractiveDialogReturn(world, { dialog_name: "vending_edit", tilex: "2", tiley: "0", ...fields }, { inventory, itemLookup, nowMs: 1000, ...options });
const price = (value, inverse = false) => ({ buttonClicked: "Update", setprice: String(value), chk_peritem: inverse ? "0" : "1", chk_perlock: inverse ? "1" : "0" });
const stock = (world, extra = {}) => Object.assign(world.tileAt(2, 0).extra, { itemID: 2, stock: 200, price: 5, ...extra });
const smash = (world, inventory = new Map()) => stageOrdinaryFistBreak(world, 2, 0, itemLookup.byID.get(18), itemLookup, { inventory, sample: 0, positionSamples: [0, 0] });

test("both vending families debit owned stacks across the catalogue, rejecting untradeable, fish and currencies", () => {
  for (const id of [2978, 9268]) {
    const world = fixture(id), before = structuredClone(world.toJSON());
    for (const item of itemLookup.byID.values()) {
      const inventory = new Map([[item.id, 1]]), result = plan(world, { stockitem: String(item.id) }, inventory);
      const allowed = isClientInventorySafeItem(item) && !(item.flags & 0x8000) && item.type !== 64 && ![18, 32, 242, 1796, 7188, 1424, 5816].includes(item.id);
      assert.equal(result.accepted, allowed, item.name);
      if (allowed) { assert.equal(result.inventory.has(item.id), false); assert.equal(result.extra.stock, 1); assert.equal(result.extra.itemID, item.id); }
      assert.equal(inventory.get(item.id), 1);
    }
    assert.deepEqual(world.toJSON(), before);
    for (const owned of [0, -1, 201, 1.5, NaN]) assert.equal(plan(world, { stockitem: "2" }, new Map([[2, owned]])).reason, "item-not-owned");
    const result = stage(world, { stockitem: String(hat) }, new Map([[hat, 2]]), { playerClothing: { hat } });
    assert.equal(result.inventory.has(hat), false); assert.equal(result.playerClothing.hat, 0); assert.equal(result.clothingChanged, true);
    assert.equal(result.world.tileAt(2, 0).extra.readyAt, 16000);
  }
});

test("stock additions obey machine caps, preserve excess in the backpack and reject replacing the stocked item", () => {
  for (const id of [2978, 9268]) {
    const world = fixture(id), limit = vendingStockLimit(world.tileAt(2, 0)); stock(world, { stock: limit - 5 });
    const inventory = new Map([[2, 20]]), result = plan(world, { buttonClicked: "addstocks" }, inventory);
    assert.equal(result.extra.stock, limit); assert.equal(result.inventory.get(2), 15); assert.equal(result.extra.price, 5);
    assert.equal(plan(world, { stockitem: "2" }, inventory).reason, "vending-occupied");
    stock(world, { stock: limit }); assert.equal(plan(world, { buttonClicked: "addstocks" }, inventory).reason, "vending-full");
  }
});

test("vending requires a world lock and its governing owner even for listed/public visitors", () => {
  const world = fixture(2978, false), inventory = new Map([[2, 10]]);
  assert.equal(plan(world, { stockitem: "2" }, inventory).reason, "vending-world-lock-required");
  applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
  const lock = world.tileAt(30, 0); lock.extra.ownerUserID = 2; lock.extra.accessIDs = [1]; lock.flags = 0x80;
  stock(world, { worldLockCount: 10 });
  for (const fields of [{ buttonClicked: "addstocks" }, { buttonClicked: "pullstocks" }, { buttonClicked: "withdraw" }, price(9)]) assert.equal(plan(world, fields, inventory).reason, "vending-owner-required");
  assert.equal(smash(world).reason, "vending-owner-required");
  const dialog = buildVendingDialog(world.tileAt(2, 0), 2, 0, "Vending Machine", "Dirt", { world, inventory });
  assert.match(dialog, /vending_view/); assert.doesNotMatch(dialog, /add_item_picker|add_text_input|add_button\|withdraw/);
  applyBasicTileAction(world.tileAt(10, 0), itemLookup.byID.get(202), { world }); world.tileAt(2, 0).parent = 10;
  assert.equal(plan(world, { buttonClicked: "addstocks" }, inventory).accepted, true);
  world.tileAt(10, 0).extra.ownerUserID = 2; lock.extra.ownerUserID = 1;
  assert.equal(plan(world, { buttonClicked: "addstocks" }, inventory).reason, "vending-owner-required");
});

test("retrieval fills only available stack space and preserves the remainder, price and earnings", () => {
  const world = fixture(); stock(world, { stock: 250, price: -10, worldLockCount: 12, readyAt: 16000 });
  const result = stage(world, { buttonClicked: "pullstocks" }, new Map([[2, 150]]));
  assert.equal(result.inventory.get(2), 200); assert.deepEqual(result.world.tileAt(2, 0).extra, { itemID: 2, stock: 200, price: -10, worldLockCount: 12, readyAt: 16000 });
  assert.equal(plan(world, { buttonClicked: "pullstocks" }, new Map([[2, 200]])).reason, "vending-backpack-full");
  assert.equal(plan(world, { buttonClicked: "pullstocks" }, new Map([[4, 1]]), { maximumInventoryEntries: 1 }).reason, "vending-backpack-full");
  stock(world, { stock: 2 }); const emptied = stage(world, { buttonClicked: "pullstocks" });
  assert.equal(emptied.inventory.get(2), 2); assert.deepEqual(emptied.world.tileAt(2, 0).extra, { itemID: 0, stock: 0, price: 0, worldLockCount: 12 });
});

test("earnings pay as WL or DL/WL, retain excess and roll back when either output cannot fit", () => {
  const world = fixture(); stock(world, { worldLockCount: 25 });
  let result = plan(world, { buttonClicked: "withdraw" }, new Map([[242, 175]]));
  assert.equal(result.inventory.get(242), 200); assert.equal(result.extra.worldLockCount, 0);
  for (const amount of [20050, 1000000]) {
    stock(world, { worldLockCount: amount }); result = plan(world, { buttonClicked: "withdraw" });
    assert.equal(result.inventory.get(1796), 200); assert.equal(result.inventory.get(242) ?? 0, amount % 100);
    assert.equal(result.extra.worldLockCount, amount - 20000 - amount % 100);
  }
  stock(world, { worldLockCount: 501 });
  for (const inventory of [new Map([[1796, 200]]), new Map([[242, 200]])]) {
    const before = new Map(inventory); assert.equal(plan(world, { buttonClicked: "withdraw" }, inventory).reason, "vending-backpack-full"); assert.deepEqual(inventory, before);
  }
  assert.equal(plan(world, { buttonClicked: "withdraw" }, new Map(), { maximumInventoryEntries: 1 }).reason, "vending-backpack-full");
  assert.equal(world.tileAt(2, 0).extra.worldLockCount, 501);
});

test("price modes validate independently, do not mint balances and reset the deadline only on changes", () => {
  const world = fixture(); stock(world, { readyAt: 99 });
  for (const [value, inverse, expected] of [[0, false, 0], [20000, false, 20000], [200, true, -200]]) {
    const result = stage(world, price(value, inverse));
    assert.equal(result.world.tileAt(2, 0).extra.price, expected); assert.equal(result.world.tileAt(2, 0).extra.readyAt, 16000);
    assert.equal(result.inventoryChanged, false);
  }
  assert.equal(plan(world, price(5)).changed, false);
  for (const fields of [price(-1), price(20001), price(201, true), price("5junk"), { ...price(5), chk_perlock: "1" }, { ...price(5), chk_peritem: "0" }, { vending_item_id: "4", vending_stock: "5000", vending_wl_count: "99999", vending_price: "20" }]) assert.equal(plan(world, fields).accepted, false);
  const result = plan(world, { ...price(8), vending_stock: "5000", vending_wl_count: "99999", vending_item_id: "4" });
  assert.equal(result.extra.stock, 200); assert.equal(result.extra.worldLockCount, 0); assert.equal(result.extra.itemID, 2);
  for (const buttonClicked of ["Cancel", "Close", "Cancel|", "Close|"]) assert.equal(stage(world, { ...price(8), buttonClicked }).changed, false);
});

test("normal removal protects stock and earnings even outside the UI and requires space for the empty machine", () => {
  for (const id of [2978, 9268]) {
    const world = fixture(id);
    for (const extra of [{ stock: 1 }, { worldLockCount: 1 }]) {
      world.tileAt(2, 0).extra = { itemID: 2, stock: 0, price: 0, worldLockCount: 0, ...extra };
      assert.equal(foregroundRemovalBlockReason(world, world.tileAt(2, 0)), "vending-not-empty");
      assert.equal(smash(world).changed, false);
      assert.equal(applyBasicTileAction(world.tileAt(2, 0), itemLookup.byID.get(18), { world }).changed, false);
    }
    world.tileAt(2, 0).extra = { itemID: 0, stock: 0, price: 0, worldLockCount: 0 };
    assert.equal(smash(world, new Map([[id, 200]])).reason, "break-inventory-full");
    const result = smash(world); assert.equal(result.inventory.get(id), 1); assert.equal(result.afterWorld.tileAt(2, 0).fg, 0);
  }
});

test("owner submissions require standing at the machine and dialogs expose no editable ledger balances", () => {
  const world = fixture(); const inventory = new Map([[2, 10]]);
  for (const [x, y, expected] of [[64, 0, true], [49, 15, true], [48, 0, false], [64, 16, false], [NaN, 0, false]]) {
    assert.equal(vendingStanding(2, 0, x, y), expected);
    assert.equal(stage(world, { stockitem: "2" }, inventory, { requireStanding: true, playerX: x, playerY: y }).accepted, expected);
  }
  const dialog = buildVendingDialog(world.tileAt(2, 0), 2, 0, "Vending Machine", "Dirt", { world, inventory });
  assert.match(dialog, /add_item_picker\|stockitem/); assert.doesNotMatch(dialog, /vending_stock|vending_wl_count|vending_item_id/);
});

test("stock and earnings transfers recover atomically across every durable write failure", () => {
  for (const action of ["deposit", "retrieve", "withdraw"]) for (const phase of ["journal", "world", "player"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-vending-transfer-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup }), world = fixture();
      if (action !== "deposit") stock(world, { itemID: hat, stock: 20, worldLockCount: 501 });
      store.saveWorldAndPlayerState(world, { inventory: new Map(action === "deposit" ? [[hat, 1]] : []), clothing: action === "deposit" ? { hat } : {}, gems: 987 });
      const player = store.loadPlayerState();
      const result = stage(world, action === "deposit" ? { stockitem: String(hat) } : { buttonClicked: action === "retrieve" ? "pullstocks" : "withdraw" }, player.inventory, { playerClothing: player.clothing });
      assert.equal(result.accepted, true); const after = { ...player, inventory: result.inventory, clothing: result.playerClothing };
      const blocked = (phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath(world.name) : join(directory, "player.json")) + ".tmp";
      mkdirSync(blocked); assert.throws(() => store.saveWorldAndPlayerState(result.world, after)); rmSync(blocked, { recursive: true });
      const reopened = new LocalSandboxStore(directory, { itemLookup }); assert.equal(reopened.recoverPendingTransaction().recovered, phase !== "journal");
      if (phase === "journal") { assert.deepEqual(reopened.loadWorld(world.name).toJSON(), world.toJSON()); reopened.saveWorldAndPlayerState(result.world, after); }
      assert.deepEqual(reopened.loadWorld(world.name).toJSON(), result.world.toJSON()); assert.deepEqual(reopened.loadPlayerState().inventory, result.inventory); assert.equal(reopened.loadPlayerState().gems, 987);
      if (action === "deposit") assert.equal(reopened.loadPlayerState().clothing.hat, 0);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
