import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { createWorldLockExtra } from "../src/tile-extra.mjs";
import { createStorageExtra } from "../src/storage-extra.mjs";
import { isClientInventorySafeItem } from "../src/sandbox-protocol.mjs";
import { createClothingSlots, CHARACTER_STATE, resolveWearableEffects } from "../src/wearable-effects.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";

const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function fixture(world = LocalWorld.create("EQUIPPEDSTORAGE", 10, 10, { itemLookup }), id = 6286) {
  Object.assign(world.tileAt(1, 1), { fg: 242, extra: createWorldLockExtra({ ownerUserID: 1 }) });
  Object.assign(world.tileAt(2, 2), { fg: id, extra: createStorageExtra() });
  return world;
}
function transfer(world, inventory, playerClothing, action = "deposit", itemID = 156, amount = 1) {
  return stageInteractiveDialogReturn(world, {
    dialog_name: "storage_edit", tilex: "2|", tiley: "2|", buttonClicked: `storage_${action}|`, storage_item_id: `${itemID}|`, storage_amount: `${amount}|`,
  }, { inventory, playerClothing, itemLookup, isInventorySafeItem: isClientInventorySafeItem });
}

test("partial equipped deposits retain powers; the final copy clears only that equipment and withdrawal does not equip it", () => {
  const world = fixture(), inventory = new Map([[156, 2], [496, 1]]), clothing = createClothingSlots({ back: 156, shoes: 496 });
  const first = transfer(world, inventory, clothing);
  assert.equal(first.accepted, true);
  assert.equal(first.clothingChanged, false);
  assert.equal(first.playerClothing.back, 156);
  assert.equal(resolveWearableEffects({ equipped: first.playerClothing }).charState & CHARACTER_STATE.DOUBLE_JUMP, 2);
  const last = transfer(first.world, first.inventory, first.playerClothing);
  assert.equal(last.clothingChanged, true);
  assert.equal(last.playerClothing.back, 0);
  assert.equal(last.playerClothing.shoes, 496);
  assert.equal(resolveWearableEffects({ equipped: last.playerClothing }).charState & CHARACTER_STATE.DOUBLE_JUMP, 0);
  assert.equal(last.inventory.has(156), false);
  assert.deepEqual(last.world.tileAt(2, 2).extra.contents, [{ itemID: 156, amount: 2 }]);
  const withdrawn = transfer(last.world, last.inventory, last.playerClothing, "withdraw", 156, 2);
  assert.equal(withdrawn.inventory.get(156), 2);
  assert.equal(withdrawn.playerClothing.back, 0);
  assert.deepEqual(world.tileAt(2, 2).extra.contents, []);
  assert.equal(inventory.get(156), 2);
  assert.equal(clothing.back, 156);
});

test("storage rejections and cancellation preserve equipment; Untrade-a-Box accepts equipped untradeables", () => {
  const clothing = createClothingSlots({ back: 736 });
  const inventory = new Map([[736, 1], [18, 1]]);
  const world = fixture();
  assert.equal(transfer(world, inventory, clothing, "deposit", 736).reason, "storage-untradeable-item");
  world.tileAt(2, 2).fg = 4516;
  assert.equal(transfer(world, inventory, clothing, "deposit", 736, 2).reason, "storage-inventory-short");
  assert.equal(transfer(world, inventory, clothing, "deposit", 18).reason, "storage-protected-item");
  world.tileAt(2, 2).extra.contents = Array.from({ length: 20 }, () => ({ itemID: 736, amount: 200 }));
  assert.equal(transfer(world, inventory, clothing, "deposit", 736).reason, "storage-slots-full");
  world.tileAt(2, 2).extra.contents = [];
  const cancelled = transfer(world, inventory, clothing, "closed", 736);
  assert.equal(cancelled.changed, false);
  assert.equal(cancelled.playerClothing.back, 736);
  const success = transfer(world, inventory, clothing, "deposit", 736);
  assert.equal(success.accepted, true);
  assert.equal(success.playerClothing.back, 0);
  assert.equal(clothing.back, 736);
  assert.equal(inventory.get(736), 1);
});

test("last-copy storage deposits recover inventory, equipment and contents together at every interrupted write", () => {
  for (const phase of ["journal", "world", "player"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-storage-equipment-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup });
      const world = fixture(store.loadWorld("EQUIPPEDSTORAGE"));
      store.saveWorld(world);
      store.savePlayerState(new Map([[156, 1], [496, 1]]), { back: 156, shoes: 496 }, {}, null, {}, 123, 101);
      const before = store.loadPlayerState();
      const staged = transfer(world, before.inventory, before.clothing);
      const obstruction = `${phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath(world.name) : join(directory, "player.json")}.tmp`;
      mkdirSync(obstruction);
      assert.throws(() => store.saveWorldAndPlayerState(staged.world, { ...before, inventory: staged.inventory, clothing: staged.playerClothing }));
      assert.equal(before.clothing.back, 156);
      assert.equal(before.inventory.get(156), 1);
      assert.deepEqual(world.tileAt(2, 2).extra.contents, []);
      rmSync(obstruction, { recursive: true });
      const recovered = new LocalSandboxStore(directory, { itemLookup });
      assert.equal(recovered.recoverPendingTransaction().recovered, phase !== "journal");
      const after = recovered.loadPlayerState(), stored = recovered.loadWorld(world.name).tileAt(2, 2).extra.contents;
      assert.equal(after.clothing.back, phase === "journal" ? 156 : 0);
      assert.equal(after.inventory.get(156) ?? 0, phase === "journal" ? 1 : 0);
      assert.equal((after.inventory.get(156) ?? 0) + stored.reduce((sum, entry) => sum + entry.amount, 0), 1);
      assert.equal(after.clothing.shoes, 496);
      assert.equal(after.gems, 123);
      assert.equal(after.firesExtinguished, 101);
      assert.deepEqual(after.profile, before.profile);
      assert.equal(recovered.recoverPendingTransaction().recovered, false);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
