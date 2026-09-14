import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { buildVendingDialog } from "../src/interactive-tiles.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { requestVendingUpgrade } from "../src/vending-upgrade.mjs";
import { vendingSnapshot } from "../src/vending-inventory.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const options = { itemLookup, inventory: new Map([[2, 5], [242, 10]]), playerGems: 4500, playerX: 64, playerY: 0 };
const fields = { dialog_name: "vending_edit", tilex: "2", tiley: "0", buttonClicked: "upgradedigital" };
function fixture() {
  const world = LocalWorld.create("UPGRADE", 40, 24, { itemLookup });
  applyBasicTileAction(world.tileAt(2, 0), itemLookup.byID.get(2978), { world });
  applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
  Object.assign(world.tileAt(2, 0).extra, { itemID: 2, stock: 5199, price: -200, worldLockCount: 20050, readyAt: 1234567 });
  return world;
}
const context = (world, dialogName = "vending_edit") => ({ worldName: world.name, dialogName, x: 2, y: 0, vendingSnapshot: vendingSnapshot(world.tileAt(2, 0)) });
const upgrade = (world, opts = {}, submitted = {}, ctx = context(world, "vending_upgrade")) => stageInteractiveDialogReturn(world,
  { ...fields, dialog_name: "vending_upgrade", buttonClicked: "Upgrade", ...submitted }, { ...options, ...opts, vendingUpgradeContext: ctx });

test("owner request shows a 4000-gem confirmation without changing stock, inventory or gems", () => {
  const world = fixture(), before = structuredClone(world.toJSON());
  assert.match(buildVendingDialog(world.tileAt(2, 0), 2, 0, "Vending Machine", "Dirt", { world }), /upgradedigital/);
  const result = requestVendingUpgrade(world, fields, context(world), options);
  assert.equal(result.accepted, true); assert.match(result.dialog, /4000 gems/); assert.match(result.dialog, /vending_upgrade\|Cancel\|Upgrade/);
  assert.deepEqual(world.toJSON(), before); assert.equal(options.playerGems, 4500);
  assert.equal(requestVendingUpgrade(world, fields, context(world), { ...options, playerGems: 3999 }).reason, "vending-upgrade-gems-required");
  for (const ctx of [null, { ...context(world), x: 3 }, { ...context(world), worldName: "OTHER" }, { ...context(world), vendingSnapshot: "changed" }]) assert.equal(requestVendingUpgrade(world, fields, ctx, options).accepted, false);
});

test("confirmed upgrade charges exactly once and preserves all vending balances, price, deadline and tile finishes", () => {
  const world = fixture(); world.tileAt(2, 0).flags = 0x4000;
  const before = structuredClone(world.toJSON()), result = upgrade(world, { playerGems: 4000 });
  assert.equal(result.accepted, true); assert.equal(result.gems, 0); assert.equal(result.gemsChanged, true);
  assert.deepEqual(result.inventory, options.inventory); assert.equal(result.inventoryChanged, undefined);
  assert.deepEqual(result.world.tileAt(2, 0), { ...world.tileAt(2, 0), fg: 9268 });
  assert.deepEqual(world.toJSON(), before);
  assert.equal(upgrade(result.world).reason, "vending-upgrade-unavailable");
  assert.doesNotMatch(buildVendingDialog(result.world.tileAt(2, 0), 2, 0, "DigiVend", "Dirt", { world: result.world }), /upgradedigital/);
});

test("upgrade rechecks current gems, ownership, distance and the exact confirmation and supports cancellation", () => {
  const world = fixture(), ctx = context(world, "vending_upgrade");
  for (const playerGems of [0, 3999, -1, 4000.5, NaN, Infinity, 0x80000000]) assert.equal(upgrade(world, { playerGems }, {}, ctx).reason, "vending-upgrade-gems-required");
  assert.equal(upgrade(world, { playerX: 96 }, {}, ctx).reason, "vending-too-far");
  for (const submitted of [{ tilex: "3" }, { tilex: "2|bad" }, { buttonClicked: "OK" }]) assert.equal(upgrade(world, {}, submitted, ctx).reason, "vending-upgrade-expired");
  for (const buttonClicked of ["Cancel", "Close|", "Cancel|"]) assert.equal(upgrade(world, {}, { buttonClicked }, ctx).changed, false);
  const lock = world.tileAt(30, 0); lock.extra.ownerUserID = 2; lock.extra.accessIDs = [1]; lock.flags = 0x80;
  assert.equal(upgrade(world, {}, {}, ctx).reason, "vending-owner-required");
  lock.fg = 0; assert.equal(upgrade(world, {}, {}, ctx).reason, "vending-world-lock-required");
  for (const extra of [{ stock: 1 }, { price: 5 }, { worldLockCount: 1 }, { readyAt: 123 }]) {
    const changed = fixture(); Object.assign(changed.tileAt(2, 0).extra, extra); assert.equal(upgrade(changed, {}, {}, ctx).reason, "vending-upgrade-expired");
  }
});

test("upgrade transaction recovers the new machine and gem debit together after every interrupted write", () => {
  for (const phase of ["journal", "world", "player"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-vending-upgrade-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup }), world = fixture();
      store.saveWorldAndPlayerState(world, { inventory: options.inventory, gems: 4500 });
      const player = store.loadPlayerState(), result = upgrade(world);
      const after = { ...player, gems: result.gems, inventory: result.inventory, clothing: result.playerClothing };
      const blocked = (phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath(world.name) : join(directory, "player.json")) + ".tmp";
      mkdirSync(blocked); assert.throws(() => store.saveWorldAndPlayerState(result.world, after)); rmSync(blocked, { recursive: true });
      const reopened = new LocalSandboxStore(directory, { itemLookup }); assert.equal(reopened.recoverPendingTransaction().recovered, phase !== "journal");
      if (phase === "journal") { assert.deepEqual(reopened.loadWorld(world.name).toJSON(), world.toJSON()); assert.equal(reopened.loadPlayerState().gems, 4500); reopened.saveWorldAndPlayerState(result.world, after); }
      assert.deepEqual(reopened.loadWorld(world.name).toJSON(), result.world.toJSON()); assert.equal(reopened.loadPlayerState().gems, 500); assert.deepEqual(reopened.loadPlayerState().inventory, options.inventory);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
