import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { createClothingSlots, resolveWearableEffects, CHARACTER_STATE } from "../src/wearable-effects.mjs";
import { buildLocalInventoryDropDialog, buildLocalInventoryTrashDialog, stageLocalInventoryDrop, stageLocalInventoryTrash } from "../src/inventory-actions.mjs";

const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const wings = lookup.byID.get(156);
const wardrobe = () => createClothingSlots({ back: 156, shoes: 496 });
const world = () => LocalWorld.create("CLOTHES", 40, 24, { itemLookup: lookup });

test("removing part of an equipped stack retains its power; removing the last copy clears only its slot", () => {
  const clothing = wardrobe(), inventory = new Map([[156, 2], [496, 1]]);
  const partial = stageLocalInventoryTrash(inventory, 156, 1, { item: wings, clothing });
  assert.equal(partial.accepted, true);
  assert.equal(partial.clothingChanged, false);
  assert.equal(partial.clothing.back, 156);
  const last = stageLocalInventoryTrash(partial.inventory, 156, 1, { item: wings, clothing: partial.clothing });
  assert.equal(last.clothingChanged, true);
  assert.equal(last.clothing.back, 0);
  assert.equal(last.clothing.shoes, 496);
  assert.equal(last.inventory.has(156), false);
  assert.equal(resolveWearableEffects({ equipped: partial.clothing }).charState & CHARACTER_STATE.DOUBLE_JUMP, 2);
  assert.equal(resolveWearableEffects({ equipped: last.clothing }).charState & CHARACTER_STATE.DOUBLE_JUMP, 0);
  assert.equal(clothing.back, 156);
  assert.equal(inventory.get(156), 2);
  assert.match(buildLocalInventoryDropDialog(wings, 2, { equipped: true }), /last copy will also unequip/);
  assert.match(buildLocalInventoryTrashDialog(wings, 2, { equipped: true }), /last copy will also unequip/);
});

test("a last-copy drop can merge without a new ID and still unequip; rejected drops preserve equipment", () => {
  const source = world(), clothing = wardrobe(), inventory = new Map([[156, 1]]);
  source.droppedObjects = [{ uid: 1, itemID: 156, count: 1, x: 72, y: 72, flags: 0 }];
  source.lastDroppedObjectUID = 0x7ffffffe;
  const merged = stageLocalInventoryDrop(source, inventory, wings, 1, { x: 70, y: 70 }, { clothing });
  assert.equal(merged.accepted, true);
  assert.equal(merged.object, null);
  assert.equal(merged.modifiedObjects[0].count, 2);
  assert.equal(merged.clothing.back, 0);
  assert.equal(merged.lastDroppedObjectUID, source.lastDroppedObjectUID);
  const rejected = stageLocalInventoryDrop(source, inventory, wings, 1, { x: 140, y: 70 }, { clothing });
  assert.equal(rejected.accepted, false);
  assert.equal(rejected.reason, "uid-exhausted");
  assert.equal(clothing.back, 156);
  assert.equal(inventory.get(156), 1);
  assert.equal(stageLocalInventoryDrop(source, new Map([[736, 1]]), lookup.byID.get(736), 1, { x: 70, y: 70 }, { clothing: createClothingSlots({ back: 736 }) }).reason, "untradeable-item");
  assert.equal(stageLocalInventoryTrash(new Map([[18, 1]]), 18, 1, { clothing }).reason, "protected-item");
});

test("interrupted drop writes recover inventory, equipped state and the ground object together", () => {
  for (const phase of ["journal", "world", "player"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-clothing-drop-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup: lookup });
      const source = store.loadWorld("CLOTHES");
      store.saveWorld(source);
      store.savePlayerState(new Map([[156, 1], [496, 1]]), wardrobe(), {}, null, {}, 123, 101);
      const before = store.loadPlayerState();
      const staged = stageLocalInventoryDrop(source, before.inventory, wings, 1, { x: 70, y: 70 }, { clothing: before.clothing });
      const afterWorld = LocalWorld.fromJSON(source.toJSON(), { itemLookup: lookup });
      afterWorld.droppedObjects = staged.droppedObjects;
      afterWorld.lastDroppedObjectUID = staged.lastDroppedObjectUID;
      const obstruction = `${phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath("CLOTHES") : join(directory, "player.json")}.tmp`;
      mkdirSync(obstruction);
      assert.throws(() => store.saveWorldAndPlayerState(afterWorld, { ...before, inventory: staged.inventory, clothing: staged.clothing }));
      assert.equal(before.clothing.back, 156);
      assert.equal(before.inventory.get(156), 1);
      rmSync(obstruction, { recursive: true });
      const recovered = new LocalSandboxStore(directory, { itemLookup: lookup });
      assert.equal(recovered.recoverPendingTransaction().recovered, phase !== "journal");
      const player = recovered.loadPlayerState();
      assert.equal(player.clothing.back, phase === "journal" ? 156 : 0);
      assert.equal(player.inventory.has(156), phase === "journal");
      assert.equal(player.clothing.shoes, 496);
      assert.equal(player.gems, 123);
      assert.equal(player.firesExtinguished, 101);
      assert.equal(recovered.loadWorld("CLOTHES").droppedObjects.length, phase === "journal" ? 0 : 1);
      assert.equal(recovered.recoverPendingTransaction().recovered, false);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});

test("a failed trash save leaves both the last copy and its equipped state on disk", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-clothing-trash-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup: lookup });
    store.savePlayerState(new Map([[156, 1]]), wardrobe());
    const before = store.loadPlayerState();
    const staged = stageLocalInventoryTrash(before.inventory, 156, 1, { item: wings, clothing: before.clothing });
    const obstruction = join(directory, "player.json.tmp");
    mkdirSync(obstruction);
    assert.throws(() => store.savePlayerState(staged.inventory, staged.clothing));
    assert.deepEqual(new LocalSandboxStore(directory, { itemLookup: lookup }).loadPlayerState(), before);
    rmSync(obstruction, { recursive: true });
    store.savePlayerState(staged.inventory, staged.clothing);
    const restored = new LocalSandboxStore(directory, { itemLookup: lookup }).loadPlayerState();
    assert.equal(restored.clothing.back, 0);
    assert.equal(restored.inventory.has(156), false);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
