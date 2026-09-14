import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { buildVendingBuyerDialog, payWorldLockValue, planVendingPurchase, quoteVendingPurchase, vendingOfferSnapshot, vendingPurchaseAvailability, worldLockValue } from "../src/vending-purchases.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const options = { itemLookup, nowMs: 16000, playerX: 64, playerY: 0 };
function fixture(id = 2978) {
  const world = LocalWorld.create("VENDBUY", 40, 24, { itemLookup });
  applyBasicTileAction(world.tileAt(2, 0), itemLookup.byID.get(id), { world });
  applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
  world.tileAt(30, 0).extra.ownerUserID = 2;
  Object.assign(world.tileAt(2, 0).extra, { itemID: 2, stock: 200, price: 3, worldLockCount: 5, readyAt: 16000 });
  return world;
}
const buy = (world, quantity = 10, inventory = new Map([[242, 100]]), opts = {}) => planVendingPurchase(world, world.tileAt(2, 0), inventory, quantity, { ...options, ...opts });
const context = world => ({ worldName: world.name, dialogName: "vending_buy", x: 2, y: 0, offerSnapshot: vendingOfferSnapshot(world.tileAt(2, 0)) });
const selection = { dialog_name: "vending_buy", tilex: "2", tiley: "0", buttonClicked: "Buy", buycount: "10" };
function quoted(world, inventory = new Map([[242, 100]]), fields = {}) { return quoteVendingPurchase(world, { ...selection, ...fields }, context(world), { ...options, inventory }); }
const fieldsFor = quote => ({ dialog_name: "vending_purchase", tilex: String(quote.x), tiley: String(quote.y), buttonClicked: "OK", buycount: String(quote.quantity), expectitem: String(quote.itemID), expectprice: String(quote.price) });
const confirmed = (world, quote, inventory = new Map([[242, 100]]), fields = {}, opts = {}) => stageInteractiveDialogReturn(world, { ...fieldsFor(quote), ...fields }, { ...options, inventory, vendingQuote: quote, ...opts });

test("WL/DL/BGL payment preserves value, unchanged denominations and all noncurrency inventory", () => {
  const cases = [
    [[[242, 101], [1796, 1]], 101, [[242, 100]]],
    [[[1796, 1]], 1, [[242, 99]]],
    [[[7188, 1]], 1, [[242, 99], [1796, 99]]],
    [[[242, 200], [1796, 99]], 10000, [[242, 100]]],
    [[[242, 200], [1796, 200], [7188, 2]], 30001, [[242, 199], [1796, 100]]],
    [[[242, 3], [1796, 4], [7188, 5]], 50000, [[242, 3], [1796, 4]]],
  ];
  for (const [entries, cost, expected] of cases) {
    const inventory = new Map([...entries, [2, 7]]), before = new Map(inventory);
    const result = payWorldLockValue(inventory, cost, options);
    assert.equal(result.accepted, true); assert.deepEqual(result.inventory, new Map([...expected, [2, 7]])); assert.deepEqual(inventory, before);
    assert.equal(worldLockValue(result.inventory), worldLockValue(inventory) - cost);
  }
  let seed = 12345;
  const random = limit => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % limit; };
  for (let n = 0; n < 3000; n++) {
    const inventory = new Map([[242, random(201)], [1796, random(201)], [7188, random(201)]]);
    const wealth = worldLockValue(inventory); if (!wealth) continue;
    const cost = 1 + random(wealth), result = payWorldLockValue(inventory, cost, options);
    assert.equal(result.accepted, true, JSON.stringify([...inventory]) + ` price ${cost}`);
    assert.equal(worldLockValue(result.inventory), wealth - cost);
    assert.ok([...result.inventory.values()].every(count => count >= 1 && count <= 200));
  }
});

test("payment rejects invalid currency, insufficient funds and change that cannot fit without mutation", () => {
  for (const count of [-1, 201, 1.5, NaN]) assert.equal(payWorldLockValue(new Map([[242, count]]), 1, options).accepted, false);
  for (const cost of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.equal(payWorldLockValue(new Map([[7188, 1]]), cost, options).accepted, false);
  assert.equal(payWorldLockValue(new Map([[242, 1]]), 2, options).reason, "vending-cannot-afford");
  const inventory = new Map([[7188, 1], [2, 5]]), before = new Map(inventory);
  assert.equal(payWorldLockValue(inventory, 1, { ...options, maximumInventoryEntries: 2 }).reason, "vending-change-full");
  assert.deepEqual(inventory, before);
});

test("both vending machines quote and purchase common eligible stock while conserving stock and currency", () => {
  for (const id of [2978, 9268]) {
    const world = fixture(id), before = structuredClone(world.toJSON()), inventory = new Map([[7188, 1], [2, 5]]);
    const quote = quoted(world, inventory);
    assert.equal(quote.accepted, true); assert.equal(quote.quote.quantity, 10); assert.equal(quote.quote.cost, 30);
    assert.match(quote.dialog, /Give: 30 World Locks/); assert.match(quote.dialog, /Get: 10 Dirt/);
    assert.deepEqual(world.toJSON(), before); assert.equal(inventory.get(7188), 1);
    const result = confirmed(world, quote.quote, inventory);
    assert.equal(result.accepted, true); assert.equal(result.inventory.get(2), 15); assert.equal(worldLockValue(result.inventory), 9970);
    assert.equal(result.world.tileAt(2, 0).extra.stock, 190); assert.equal(result.world.tileAt(2, 0).extra.worldLockCount, 35);
    assert.deepEqual(world.toJSON(), before); assert.equal(inventory.get(2), 5);
  }
});

test("inverse pricing quotes complete bundles and displays actual rounded-down quantity before confirmation", () => {
  const world = fixture(); world.tileAt(2, 0).extra.price = -10;
  assert.equal(buy(world, 9).reason, "vending-bundle-required");
  const quote = quoted(world, new Map([[242, 5]]), { buycount: "29" });
  assert.equal(quote.quote.quantity, 20); assert.equal(quote.quote.cost, 2); assert.match(quote.dialog, /Get: 20 Dirt/);
  const result = confirmed(world, quote.quote, new Map([[242, 5]]));
  assert.equal(result.inventory.get(2), 20); assert.equal(result.inventory.get(242), 3);
  const last = buy(world, 200, new Map([[242, 20]]));
  assert.deepEqual(last.extra, { itemID: 0, stock: 0, price: 0, worldLockCount: 25 });
  for (const quantity of [0, -1, 201, 1.5, NaN, Infinity]) assert.equal(buy(world, quantity).reason, "vending-quantity-invalid");
  for (const buycount of ["", "1abc", "1|bad", "-1", "1.5", "201"]) assert.equal(quoted(world, new Map([[242, 100]]), { buycount }).accepted, false);
});

test("warm-up boundaries, stock, price, earnings cap and item eligibility are enforced before payment", () => {
  const world = fixture();
  assert.equal(buy(world, 1, new Map([[242, 100]]), { nowMs: 15999 }).reason, "vending-warming-up");
  assert.equal(buy(world, 1).accepted, true);
  for (const extra of [{ stock: 0 }, { price: 0 }, { itemID: 0 }, { price: -201 }, { price: 20001 }, { price: -10, stock: 9 }]) {
    const w = fixture(); Object.assign(w.tileAt(2, 0).extra, extra); assert.equal(buy(w).reason, "vending-out-of-order");
  }
  world.tileAt(2, 0).extra.stock = 9; assert.equal(buy(world, 10).reason, "vending-stock-insufficient");
  world.tileAt(2, 0).extra.worldLockCount = 999997;
  assert.equal(buy(world, 1).extra.worldLockCount, 1000000); assert.equal(buy(world, 2).reason, "vending-earnings-full");
  world.tileAt(2, 0).extra.worldLockCount = 1000000; assert.equal(buy(world, 1).reason, "vending-earnings-full");
  for (const itemID of [18, 32, 242, 1796, 7188, 1424, 5816, [...itemLookup.byID.values()].find(i => i.type === 64).id, [...itemLookup.byID.values()].find(i => i.id > 0 && (i.flags & 0x8000)).id]) {
    const w = fixture(); w.tileAt(2, 0).extra.itemID = itemID; assert.equal(buy(w).reason, "vending-item-rejected");
  }
});

test("world-locked purchases admit visitors and reject public area locks, checking the current lock at confirmation", () => {
  const world = fixture(), quote = quoted(world).quote;
  assert.equal(vendingPurchaseAvailability(world, world.tileAt(2, 0), options), null);
  world.tileAt(30, 0).flags = 0x80; assert.equal(buy(world).accepted, true, "world public setting alone does not disable sales");
  applyBasicTileAction(world.tileAt(10, 0), itemLookup.byID.get(202), { world }); world.tileAt(2, 0).parent = 10;
  assert.equal(buy(world).accepted, true); world.tileAt(10, 0).flags = 0x80;
  assert.equal(confirmed(world, quote).reason, "vending-public-area");
  world.tileAt(30, 0).fg = 0; assert.equal(buy(world).reason, "vending-world-lock-required");
});

test("buyer dialogs start at zero, remain read-only while unavailable, and quote selection requires the open offer", () => {
  const world = fixture(), inventory = new Map([[7188, 1]]);
  const dialog = buildVendingBuyerDialog(world, world.tileAt(2, 0), 2, 0, { ...options, inventory });
  assert.match(dialog, /buycount\|How many would you like to buy\?\|0\|3/); assert.match(dialog, /10000 World Locks/); assert.match(dialog, /vending_buy/);
  assert.doesNotMatch(dialog, /stockitem|setprice|pullstocks|withdraw/);
  const warming = buildVendingBuyerDialog(world, world.tileAt(2, 0), 2, 0, { ...options, nowMs: 15999 });
  assert.match(warming, /warming up/); assert.doesNotMatch(warming, /buycount/);
  for (const ctx of [null, { ...context(world), x: 3 }, { ...context(world), worldName: "OTHER" }, { ...context(world), dialogName: "vending_edit" }, { ...context(world), offerSnapshot: "bad" }]) assert.equal(quoteVendingPurchase(world, selection, ctx, { ...options, inventory }).accepted, false);
  assert.equal(quoteVendingPurchase(world, selection, context(world), { ...options, inventory, playerX: 96 }).reason, "vending-too-far");
});

test("confirmation binds world, machine, item, quantity and price, rechecks affordability, and cancels without mutation", () => {
  const world = fixture(), quote = quoted(world).quote;
  for (const fields of [{ buycount: "20" }, { expectitem: "4" }, { expectprice: "1" }, { tilex: "3" }, { buttonClicked: "Buy" }, { expectprice: "3|bad" }]) assert.equal(confirmed(world, quote, new Map([[242, 100]]), fields).accepted, false);
  for (const buttonClicked of ["Cancel", "Close|", "Cancel|"]) assert.equal(confirmed(world, quote, new Map([[242, 100]]), { buttonClicked }).changed, false);
  assert.equal(confirmed(world, quote, new Map([[242, 29]])).reason, "vending-cannot-afford");
  assert.equal(confirmed(world, quote, new Map([[242, 100], [2, 195]])).reason, "vending-backpack-full");
  assert.equal(confirmed(world, quote, new Map([[242, 100]]), {}, { playerX: 96 }).reason, "vending-too-far");
  for (const changes of [{ itemID: 4 }, { price: 4 }, { readyAt: 16001 }]) {
    const changed = fixture(); Object.assign(changed.tileAt(2, 0).extra, changes); assert.equal(confirmed(changed, quote).reason, "vending-offer-expired");
  }
  const changed = fixture(9268); assert.equal(confirmed(changed, quote).reason, "vending-offer-expired");
  const other = fixture(); other.name = "OTHER"; assert.equal(confirmed(other, quote).reason, "vending-confirmation-invalid");
  world.tileAt(2, 0).extra.stock = 15; world.tileAt(2, 0).extra.worldLockCount = 900;
  assert.equal(confirmed(world, quote).accepted, true, "another purchase may change stock/earnings without changing the quoted offer");
  world.tileAt(2, 0).extra.stock = 9; assert.equal(confirmed(world, quote).reason, "vending-stock-insufficient");
});

test("payment can reuse freed inventory slots but stock and change must both fit", () => {
  const world = fixture(); world.tileAt(2, 0).extra.price = 1;
  assert.equal(buy(world, 1, new Map([[242, 1]]), { maximumInventoryEntries: 1 }).accepted, true);
  assert.equal(buy(world, 1, new Map([[242, 2]]), { maximumInventoryEntries: 1 }).reason, "vending-backpack-full");
  assert.equal(buy(world, 1, new Map([[7188, 1]]), { maximumInventoryEntries: 2 }).reason, "vending-backpack-full");
  assert.equal(buy(world, 1, new Map([[7188, 1]]), { maximumInventoryEntries: 3 }).accepted, true);
});

test("confirmed vending purchase survives interrupted journal/world/player writes as one conserved transaction", () => {
  for (const phase of ["journal", "world", "player"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-vending-purchase-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup }), world = fixture();
      store.saveWorldAndPlayerState(world, { inventory: new Map([[7188, 1]]), gems: 654 });
      const player = store.loadPlayerState(), quote = quoted(world, player.inventory).quote;
      const result = confirmed(world, quote, player.inventory); assert.equal(result.accepted, true);
      const after = { ...player, inventory: result.inventory, clothing: result.playerClothing };
      const blocked = (phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath(world.name) : join(directory, "player.json")) + ".tmp";
      mkdirSync(blocked); assert.throws(() => store.saveWorldAndPlayerState(result.world, after)); rmSync(blocked, { recursive: true });
      const reopened = new LocalSandboxStore(directory, { itemLookup }); assert.equal(reopened.recoverPendingTransaction().recovered, phase !== "journal");
      if (phase === "journal") { assert.deepEqual(reopened.loadWorld(world.name).toJSON(), world.toJSON()); assert.deepEqual(reopened.loadPlayerState().inventory, player.inventory); reopened.saveWorldAndPlayerState(result.world, after); }
      assert.deepEqual(reopened.loadWorld(world.name).toJSON(), result.world.toJSON()); assert.deepEqual(reopened.loadPlayerState().inventory, result.inventory); assert.equal(reopened.loadPlayerState().gems, 654);
      assert.equal(worldLockValue(reopened.loadPlayerState().inventory) + reopened.loadWorld(world.name).tileAt(2, 0).extra.worldLockCount, 10005);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
