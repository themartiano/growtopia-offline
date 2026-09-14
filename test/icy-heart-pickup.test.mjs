import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { stageIcyHeartPickup } from "../src/icy-heart-pickup.mjs";

const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function fixture() {
  const world = LocalWorld.create("HEART", 20, 20, { itemLookup: lookup });
  world.tileAt(3, 3).fg = 3212;
  return world;
}
test("Icy Heart marker grants one heart without consuming the tile or changing the original backpack", () => {
  const world = fixture(), inventory = new Map([[2, 100]]);
  const before = structuredClone(world.toJSON());
  assert.equal(lookup.byID.get(3212).name, "Icy Heart Pickup");
  assert.equal(lookup.byID.get(3210).name, "Icy Heart Of Winter");
  const result = stageIcyHeartPickup(world, inventory, 96, 96);
  assert.equal(result.accepted, true);
  assert.equal(result.inventory.get(3210), 1);
  assert.equal(inventory.has(3210), false);
  assert.deepEqual(world.toJSON(), before);
  assert.equal(stageIcyHeartPickup(world, result.inventory, 96, 96).reason, "heart-already-held");
  result.inventory.delete(3210);
  assert.equal(stageIcyHeartPickup(world, result.inventory, 96, 96).accepted, true);
});
test("Icy Heart contact uses avatar overlap and rejects boundary-only, distant and invalid positions", () => {
  const world = fixture(), inventory = new Map();
  for (const [x,y] of [[76,96],[96,66],[128,96],[96,128],[0,0]]) {
    assert.equal(stageIcyHeartPickup(world,inventory,x,y).reason,"no-pickup-contact");
  }
  for (const [x,y] of [[76.1,96],[96,66.1],[127.9,96],[96,127.9]]) {
    assert.equal(stageIcyHeartPickup(world,inventory,x,y).accepted,true);
  }
  for (const [x,y] of [[NaN,96],[96,Infinity],[-1,96],[96,-1],[640,96],[96,640]]) {
    assert.equal(stageIcyHeartPickup(world,inventory,x,y).reason,"invalid-position");
  }
});
test("Icy Heart pickup respects capacity, existing hearts and catalogue validity", () => {
  const world = fixture(), inventory = new Map([[2,100]]);
  assert.equal(stageIcyHeartPickup(world,inventory,96,96,{maximumEntries:1}).reason,"inventory-full");
  assert.equal(stageIcyHeartPickup(world,inventory,96,96,{maximumEntries:2}).accepted,true);
  for (const count of [1,2,200]) {
    assert.equal(stageIcyHeartPickup(world,new Map([[3210,count]]),96,96).reason,"heart-already-held");
  }
  for (const count of [-1,NaN,1.5,"1"]) {
    assert.equal(stageIcyHeartPickup(world,new Map([[3210,count]]),96,96).reason,"invalid-inventory");
  }
  assert.equal(stageIcyHeartPickup(world,inventory,96,96,{itemLookup:new Map()}).reason,"invalid-heart-item");
  assert.deepEqual(inventory,new Map([[2,100]]));
});
test("failed heart save preserves the previous inventory; retry survives reopening the store", () => {
  const dir = mkdtempSync(join(tmpdir(), "growtopia-heart-"));
  try {
    const world = fixture(), inventory = new Map([[2,100]]);
    const store = new LocalSandboxStore(dir, {itemLookup:lookup});
    store.savePlayerState(inventory, {}, {}, null, {displayName:"Heart"}, 57);
    const before = store.loadPlayerState();
    const result = stageIcyHeartPickup(world,inventory,96,96);
    const blocked = join(dir,"player.json.tmp");mkdirSync(blocked);
    assert.throws(() => store.savePlayerState(result.inventory,before.clothing,before.controls,before.respawn,before.profile,before.gems));
    assert.deepEqual(store.loadPlayerState(),before);
    assert.equal(inventory.has(3210),false);
    rmSync(blocked,{recursive:true});
    store.savePlayerState(result.inventory,before.clothing,before.controls,before.respawn,before.profile,before.gems);
    const restored = new LocalSandboxStore(dir,{itemLookup:lookup}).loadPlayerState();
    assert.equal(restored.inventory.get(3210),1);
    assert.equal(restored.gems,57);assert.deepEqual(restored.profile,before.profile);
    assert.equal(stageIcyHeartPickup(world,restored.inventory,96,96).reason,"heart-already-held");
  } finally {rmSync(dir,{recursive:true,force:true});}
});
