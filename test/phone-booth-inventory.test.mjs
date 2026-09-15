import { MAX_INVENTORY_ENTRIES } from "../src/inventory-codec.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, isClientInventorySafeItem } from "../src/sandbox-protocol.mjs";
import { planPhoneBoothTransfer } from "../src/phone-booth-inventory.mjs";
import { createClothingSlots, CLOTHING_SLOTS } from "../src/wearable-effects.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { stageOrdinaryFistBreak } from "../src/loot-transactions.mjs";
import { createWorldEditSnapshot, restoreWorldEditSnapshot } from "../src/world-edit.mjs";
import { buildPhoneBoothDialog } from "../src/interactive-tiles.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const clothes = [...itemLookup.byID.values()].filter(i => i.type === 20 && !(i.flags & 0x8000));
const outfit = CLOTHING_SLOTS.map((_, slot) => clothes.find(i => i.bodyPart === slot).id);
function fixture() {
  const world = LocalWorld.create("BOOTH", 40, 24, { itemLookup });
  applyBasicTileAction(world.tileAt(2, 2), itemLookup.byID.get(2208), { world });
  applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
  return world;
}
const fields = { dialog_name: "phone_booth_swap", tilex: "2", tiley: "2", buttonClicked: "phone_booth_confirm_swap" };
const take = { ...fields, dialog_name: "phone_booth_edit", buttonClicked: "phone_booth_clear" };
const plan = (world, inventory, options = {}) => planPhoneBoothTransfer(world, world.tileAt(2, 2), inventory, { itemLookup, ...options });
const wearable = ids => Object.fromEntries(CLOTHING_SLOTS.map((slot, i) => [slot, ids[i]]));

test("all nine outfit slots transfer owned copies and swap back without changing total ownership", () => {
  const world = fixture(), inventory = new Map(outfit.map(id => [id, 1])), playerClothing = wearable(outfit), before = structuredClone(world.toJSON());
  const stored = stageInteractiveDialogReturn(world, fields, { itemLookup, inventory, playerClothing });
  assert.equal(stored.accepted, true); assert.equal(stored.inventory.size, 0); assert.deepEqual(stored.playerClothing, createClothingSlots());
  assert.deepEqual(stored.world.tileAt(2, 2).extra.clothing, outfit);
  assert.deepEqual(world.toJSON(), before); assert.equal(inventory.size, 9);
  const retrieved = stageInteractiveDialogReturn(stored.world, fields, { itemLookup, inventory: stored.inventory, playerClothing: stored.playerClothing });
  assert.deepEqual(retrieved.inventory, inventory); assert.deepEqual(retrieved.playerClothing, playerClothing); assert.deepEqual(retrieved.world.tileAt(2, 2).extra.clothing, Array(9).fill(0));
});

test("swaps can use slots freed by outgoing clothes, identical slots need no capacity, and rejection changes neither side", () => {
  const world = fixture(), oldHat = outfit[0], newHat = clothes.find(i => i.bodyPart === 0 && i.id !== oldHat).id;
  world.tileAt(2, 2).extra.clothing[0] = newHat;
  const inventory = new Map([[oldHat, 1]]), result = plan(world, inventory, { playerClothing: { hat: oldHat }, maximumInventoryEntries: 1 });
  assert.equal(result.accepted, true); assert.deepEqual(result.inventory, new Map([[newHat, 1]])); assert.equal(result.playerClothing.hat, newHat);
  assert.equal(result.extra.clothing[0], oldHat); assert.deepEqual(inventory, new Map([[oldHat, 1]]));
  assert.equal(plan(world, new Map([[oldHat, 2]]), { playerClothing: { hat: oldHat }, maximumInventoryEntries: 1 }).reason, "phone-booth-backpack-full");
  assert.equal(plan(world, new Map([[oldHat, 1], [newHat, 200]]), { playerClothing: { hat: oldHat } }).reason, "phone-booth-backpack-full");
  const identical = plan(world, new Map([[newHat, 200]]), { playerClothing: { hat: newHat }, maximumInventoryEntries: 1 });
  assert.equal(identical.changed, false); assert.equal(identical.inventory.get(newHat), 200);
  assert.equal(plan(world, new Map(), { playerClothing: { hat: oldHat } }).reason, "phone-booth-item-not-owned");
});

test("untradeable/invalid swap outfits reject, while old stored untradeables remain retrievable", () => {
  const world = fixture(), item = [...itemLookup.byID.values()].find(i => i.type === 20 && (i.flags & 0x8000));
  const player = createClothingSlots({ [CLOTHING_SLOTS[item.bodyPart]]: item.id });
  assert.equal(plan(world, new Map([[item.id, 1]]), { playerClothing: player }).reason, "phone-booth-untradeable");
  world.tileAt(2, 2).extra.clothing[item.bodyPart] = item.id;
  assert.equal(plan(world, new Map()).reason, "phone-booth-untradeable");
  const returned = plan(world, new Map(), { takeAll: true }); assert.equal(returned.inventory.get(item.id), 1);
  world.tileAt(2, 2).extra.clothing = [2, ...Array(8).fill(0)];
  assert.equal(plan(world, new Map(), { takeAll: true }).reason, "phone-booth-invalid-outfit");
});

test("Take All returns every item atomically without equipping; full later slots roll back earlier returns", () => {
  const world = fixture(); world.tileAt(2, 2).extra.clothing = [...outfit];
  const inventory = new Map([[outfit[8], 200]]), before = structuredClone(world.toJSON());
  assert.equal(plan(world, inventory, { takeAll: true }).reason, "phone-booth-backpack-full"); assert.equal(inventory.size, 1); assert.deepEqual(world.toJSON(), before);
  const result = plan(world, new Map(), { takeAll: true, playerClothing: { hat: outfit[0] } });
  assert.equal(result.inventory.size, 9); assert.equal(result.playerClothing.hat, outfit[0]); assert.equal(result.clothingChanged, false);
  assert.deepEqual(result.extra.clothing, Array(9).fill(0));
});

test("world owner access is required for swaps and retrieval, including public/listed/area-only worlds", () => {
  for (const role of ["owner", "public", "admin", "area-owner", "unlocked", "foreign-area"]) {
    const world = fixture(), lock = world.tileAt(30, 0);
    if (role === "unlocked" || role === "area-owner") { lock.fg = 0; delete lock.extra; }
    else if (role !== "owner" && role !== "foreign-area") { lock.extra.ownerUserID = 2; lock.extra.accessIDs = role === "admin" ? [1] : []; lock.flags = role === "public" ? 0x80 : 0; }
    if (role === "area-owner" || role === "foreign-area") {
      applyBasicTileAction(world.tileAt(10, 0), itemLookup.byID.get(202), { world }); world.tileAt(10, 0).extra.ownerUserID = role === "area-owner" ? 1 : 2; world.tileAt(2, 2).parent = 10;
    }
    const result = plan(world, new Map([[outfit[0], 1]]), { playerClothing: { hat: outfit[0] } });
    assert.equal(result.accepted, role === "owner", role);
    const dialog = buildPhoneBoothDialog(world.tileAt(2, 2), 2, 2, "Phone Booth", () => "clothes", { world });
    assert.equal(dialog.includes("phone_booth_view"), role !== "owner");
  }
});

test("filled-booth breaking returns contents with ordinary loot, checks capacity and protects creative replacement and undo", () => {
  const world = fixture(); world.tileAt(2, 2).extra.clothing = [...outfit];
  const inventory = new Map(), before = structuredClone(world.toJSON());
  const broken = stageOrdinaryFistBreak(world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory, sample: 0 });
  assert.equal(broken.accepted, true); assert.equal(broken.afterWorld.tileAt(2, 2).fg, 0); assert.equal(broken.inventory.size, 9); assert.deepEqual(world.toJSON(), before);
  assert.equal(stageOrdinaryFistBreak(world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory: new Map([[outfit[8], 200]]), sample: 0 }).reason, "phone-booth-backpack-full");
  assert.equal(applyBasicTileAction(world.tileAt(2, 2), itemLookup.byID.get(2), { world }).reason, "phone-booth-not-empty");
  const snapshot = createWorldEditSnapshot(world); snapshot.tileIndices = [82]; world.tileAt(2, 2).extra.clothing = Array(9).fill(0);
  assert.equal(restoreWorldEditSnapshot(world, snapshot).reason, "stored-inventory-changed");
});

test("Phone Booth deposits, retrieval and filled breaks recover all after-images after each durable-write failure", () => {
  for (const operation of ["swap", "take", "break"]) for (const phase of ["journal", "world", "player"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-booth-owned-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup }), world = fixture();
      if (operation !== "swap") world.tileAt(2, 2).extra.clothing = [...outfit];
      const inventory = new Map(operation === "swap" ? outfit.map(id => [id, 1]) : []);
      store.saveWorldAndPlayerState(world, { inventory, clothing: operation === "swap" ? wearable(outfit) : {}, gems: 321 });
      const player = store.loadPlayerState(), result = operation === "break" ? stageOrdinaryFistBreak(world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory, sample: 0 }) : stageInteractiveDialogReturn(world, operation === "swap" ? fields : take, { itemLookup, inventory, playerClothing: player.clothing });
      assert.equal(result.accepted, true);
      const afterWorld = result.world ?? result.afterWorld, afterPlayer = { ...player, inventory: result.inventory, clothing: result.playerClothing ?? player.clothing };
      const blocked = (phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath(world.name) : join(directory, "player.json")) + ".tmp";
      mkdirSync(blocked); assert.throws(() => store.saveWorldAndPlayerState(afterWorld, afterPlayer)); rmSync(blocked, { recursive: true });
      const reopened = new LocalSandboxStore(directory, { itemLookup }); assert.equal(reopened.recoverPendingTransaction().recovered, phase !== "journal");
      if (phase === "journal") { assert.deepEqual(reopened.loadWorld(world.name).toJSON(), world.toJSON()); assert.deepEqual(reopened.loadPlayerState(), player); reopened.saveWorldAndPlayerState(afterWorld, afterPlayer); }
      assert.deepEqual(reopened.loadWorld(world.name).toJSON(), afterWorld.toJSON()); assert.deepEqual(reopened.loadPlayerState().inventory, result.inventory); assert.equal(reopened.loadPlayerState().gems, 321);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});

test("empty booths retain ordinary break permissions outside a locked world", () => {
  const world = fixture(); world.tileAt(30, 0).fg = 0; delete world.tileAt(30, 0).extra;
  const broken = stageOrdinaryFistBreak(world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory: new Map(), sample: 0 });
  assert.equal(broken.accepted, true); assert.equal(broken.afterWorld.tileAt(2, 2).fg, 0);
  world.tileAt(2, 2).extra.clothing[0] = outfit[0];
  assert.equal(stageOrdinaryFistBreak(world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory: new Map(), sample: 0 }).reason, "phone-booth-owner-required");
});

test("filled Phone Booth returns use the shared 500-slot capacity for Take All and breaking", () => {
  const hat=outfit[0],world=fixture();world.tileAt(2,2).extra.clothing[0]=hat;
  const filler=[...itemLookup.byID.values()].filter(i=>isClientInventorySafeItem(i)&&i.id!==hat).slice(0,MAX_INVENTORY_ENTRIES).map(i=>[i.id,1]);
  for(const count of [499,500]){
    const inventory=new Map(filler.slice(0,count)),before=structuredClone(world.toJSON());
    const taken=plan(world,inventory,{takeAll:true});
    const broken=stageOrdinaryFistBreak(world,2,2,itemLookup.byID.get(18),itemLookup,{inventory,sample:0});
    for(const result of [taken,broken]){
      assert.equal(result.accepted,count===499);
      if(count===499){assert.equal(result.inventory.size,500);assert.equal(result.inventory.get(hat),1);}
      else assert.equal(result.reason,"phone-booth-backpack-full");
    }
    assert.deepEqual(world.toJSON(),before);assert.equal(inventory.size,count);assert.equal(inventory.has(hat),false);
  }
});
