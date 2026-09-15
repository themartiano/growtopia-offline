import { createWorldLockExtra } from "../src/tile-extra.mjs";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, isClientInventorySafeItem } from "../src/sandbox-protocol.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { createStorageExtra, STORAGE_ITEM_IDS } from "../src/storage-extra.mjs";

const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function fixture(world, id = 6286, owner = 1, contents = []) {
  Object.assign(world.tileAt(1, 1), { fg: 242, extra: createWorldLockExtra({ ownerUserID: owner }) });
  Object.assign(world.tileAt(2, 2), { fg: id, extra: createStorageExtra({ contents }) });
  return world;
}
const fields = (action, itemID = 2, amount = 7) => ({ dialog_name: "storage_edit", tilex: "2|", tiley: "2|", buttonClicked: `storage_${action}|`, storage_item_id: `${itemID}|`, storage_amount: `${amount}|` });
function stage(world, inventory, action, itemID = 2, amount = 7) {
  return stageInteractiveDialogReturn(world, fields(action, itemID, amount), { inventory, itemLookup, isInventorySafeItem: isClientInventorySafeItem });
}

test("all storage variants require the current World Lock owner for both transfer directions", () => {
  for (const id of STORAGE_ITEM_IDS) for (const owner of [0, 2]) {
    const world = fixture(LocalWorld.create("OWNER", 10, 10, { itemLookup }), id, owner, [{ itemID: 2, amount: 7 }]);
    if (!owner) Object.assign(world.tileAt(1, 1), { fg: 0, extra: null });
    const before = JSON.stringify(world.toJSON()), inventory = new Map([[2, 20]]);
    for (const action of ["deposit", "withdraw"]) assert.equal(stage(world, inventory, action).reason, "storage-owner-only");
    assert.equal(JSON.stringify(world.toJSON()), before);
    assert.equal(inventory.get(2), 20);
  }
});

test("only Untrade-a-Box admits untradeable deposits; old contents remain withdrawable", () => {
  for (const id of STORAGE_ITEM_IDS) {
    const world = fixture(LocalWorld.create("TRADE", 10, 10, { itemLookup }), id);
    const inventory = new Map([[736, 1], [2, 20]]);
    const result = stage(world, inventory, "deposit", 736, 1);
    assert.equal(result.accepted, id === 4516);
    if (id !== 4516) assert.equal(result.reason, "storage-untradeable-item");
    assert.equal(inventory.get(736), 1);
    assert.deepEqual(world.tileAt(2, 2).extra.contents, []);
    assert.equal(stage(world, inventory, "deposit").accepted, id !== 4516);
    world.tileAt(2, 2).extra = createStorageExtra({ contents: [{ itemID: 736, amount: 1 }] });
    assert.equal(stage(world, new Map(), "withdraw", 736, 1).inventory.get(736), 1);
  }
});

test("staged storage transfers publish only after commit and recover exactly once at each write boundary", () => {
  for (const action of ["deposit", "withdraw"]) for (const phase of ["journal", "world", "player", "success"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-storage-transfer-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup });
      const beforeHeld = action === "deposit" ? 20 : 13, beforeStored = 20 - beforeHeld;
      const world = fixture(store.loadWorld("TRANSFER"), 6286, 1, beforeStored ? [{ itemID: 2, amount: beforeStored }] : []);
      store.saveWorld(world);
      store.savePlayerState(new Map([[2, beforeHeld]]), {}, {}, null, {}, 123, 101);
      const player = store.loadPlayerState();
      const result = stage(world, player.inventory, action);
      assert.equal(result.accepted, true);
      const afterHeld = action === "deposit" ? 13 : 20;
      const save = () => store.saveWorldAndPlayerState(result.world, { ...player, inventory: result.inventory, clothing: result.playerClothing });
      if (phase === "success") {
        assert.equal(save().world, world, "commit preserves shared world identity");
        assert.equal(world.tileAt(2, 2).extra.contents.reduce((sum, entry) => sum + entry.amount, 0), 20 - afterHeld);
      } else {
        const obstruction = `${phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath("TRANSFER") : join(directory, "player.json")}.tmp`;
        mkdirSync(obstruction);
        assert.throws(save);
        assert.equal(store.loadWorld("TRANSFER"), world);
        assert.equal(world.tileAt(2, 2).extra.contents.reduce((sum, entry) => sum + entry.amount, 0), beforeStored);
        rmSync(obstruction, { recursive: true });
      }
      assert.equal(player.inventory.get(2), beforeHeld, "staging never changes the live backpack");
      const recovered = new LocalSandboxStore(directory, { itemLookup });
      assert.equal(recovered.recoverPendingTransaction().recovered, ["world", "player"].includes(phase));
      const held = recovered.loadPlayerState().inventory.get(2);
      const stored = recovered.loadWorld("TRANSFER").tileAt(2, 2).extra.contents.reduce((sum, entry) => sum + entry.amount, 0);
      assert.equal(held, phase === "journal" ? beforeHeld : afterHeld);
      assert.equal(held + stored, 20);
      assert.equal(recovered.loadPlayerState().gems, 123);
      assert.equal(recovered.loadPlayerState().firesExtinguished, 101);
      assert.equal(recovered.recoverPendingTransaction().recovered, false);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});

test("the shared dialog staging path also isolates Phone Booth outfit changes on failed saves", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-booth-staging-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup });
    const world = store.loadWorld("BOOTH");
    applyBasicTileAction(world.tileAt(20, 0), itemLookup.byID.get(242), { world });
    const boothOutfit = [66, 0, 0, 0, 0, 0, 156, 0, 0];
    Object.assign(world.tileAt(2, 2), { fg: 2208, extra: { clothing: boothOutfit } });
    store.saveWorld(world);
    store.savePlayerState(new Map([[66, 1], [156, 1], [36, 1], [44, 1]]), { shirt: 36, hair: 44 });
    const player = store.loadPlayerState();
    const result = stageInteractiveDialogReturn(world, {
      dialog_name: "phone_booth_swap", buttonClicked: "phone_booth_confirm_swap|", tilex: "2|", tiley: "2|",
    }, { inventory: player.inventory, playerClothing: player.clothing, itemLookup, isInventorySafeItem: isClientInventorySafeItem });
    assert.equal(result.clothingChanged, true);
    assert.equal(result.playerClothing.back, 156);
    assert.equal(result.world.tileAt(2, 2).extra.clothing[1], 36);
    const obstruction = `${store.transactionJournalPath()}.tmp`;
    mkdirSync(obstruction);
    assert.throws(() => store.saveWorldAndPlayerState(result.world, { ...player, inventory: result.inventory, clothing: result.playerClothing }));
    assert.deepEqual(world.tileAt(2, 2).extra.clothing, boothOutfit);
    assert.equal(player.clothing.shirt, 36);
    assert.equal(store.loadPlayerState().clothing.back, 0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
