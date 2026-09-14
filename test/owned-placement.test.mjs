import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { stageOwnedPlacement } from "../src/owned-placement.mjs";
import { applyOrdinarySeedPlacement } from "../src/loot-transactions.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);

test("ordinary foreground, background and extra-data placement consumes one owned item without mutating inputs",()=>{
  for(const id of [2,14,20,242,202,12,866]) {
    const world=LocalWorld.create("OWNED",40,24,{itemLookup}),inventory=new Map([[id,2]]),before=structuredClone(world.toJSON());
    const result=stageOwnedPlacement(world,inventory,itemLookup.byID.get(id),3,0);
    assert.equal(result.changed,true,`item ${id}`);assert.equal(result.inventory.get(id),1);
    assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(id),2);
    assert.equal(stageOwnedPlacement(world,new Map(),itemLookup.byID.get(id),3,0).reason,"item-not-owned");
    assert.equal(stageOwnedPlacement(world,new Map([[id,1]]),itemLookup.byID.get(id),3,0).inventory.has(id),false);
  }
});

test("owned seed placement retains its sampled seed-drop decision and consumes the last seed",()=>{
  const world=LocalWorld.create("OWNED",40,24,{itemLookup}),inventory=new Map([[3,1]]);
  world.tileAt(3,1).fg=2;
  const result=stageOwnedPlacement(world,inventory,itemLookup.byID.get(3),3,0,{applyPlacement:(tile,afterWorld,item)=>applyOrdinarySeedPlacement(tile,item,{world:afterWorld,itemLookup,sample:0,nowMs:1000000})});
  assert.equal(result.changed,true);assert.equal(result.inventory.has(3),false);
  assert.equal(result.world.tileAt(3,0).extra.kind,"seed");
  assert.equal(world.tileAt(3,0).fg,0);assert.equal(inventory.get(3),1);
});

test("a no-op placement neither consumes inventory nor publishes an after-image",()=>{
  const world=LocalWorld.create("OWNED",40,24,{itemLookup}),inventory=new Map([[2,2]]),item=itemLookup.byID.get(2);
  const first=stageOwnedPlacement(world,inventory,item,3,0);
  const before=structuredClone(first.world.toJSON());
  const repeat=stageOwnedPlacement(first.world,first.inventory,item,3,0);
  assert.equal(repeat.changed,false);assert.equal(repeat.inventory,undefined);
  assert.deepEqual(first.world.toJSON(),before);assert.equal(first.inventory.get(2),1);
});


test("normal foreground placement preserves existing blocks, extra data and area ownership", () => {
  for (const [existingID, heldID] of [[2, 10], [202, 2], [12, 12]]) {
    const world = LocalWorld.create("OCCUPIED", 40, 24, { itemLookup });
    const placed = stageOwnedPlacement(world, new Map([[existingID, 1]]), itemLookup.byID.get(existingID), 3, 0);
    assert.equal(placed.changed, true);
    if (existingID === 12) placed.world.tileAt(3, 0).extra.label = "Keep this door";
    const inventory = new Map([[heldID, 1]]), before = structuredClone(placed.world.toJSON());
    const result = stageOwnedPlacement(placed.world, inventory, itemLookup.byID.get(heldID), 3, 0);
    assert.equal(result.reason, "placement-needs-empty-foreground");
    assert.equal(result.changed, false);
    assert.equal(result.world, undefined);
    assert.equal(result.inventory, undefined);
    assert.deepEqual(placed.world.toJSON(), before);
    assert.equal(inventory.get(heldID), 1);
  }
});

test("background placement behind an existing foreground consumes only the background", () => {
  const world = LocalWorld.create("BEHIND", 40, 24, { itemLookup });
  world.tileAt(3, 0).fg = 2;
  const result = stageOwnedPlacement(world, new Map([[14, 1]]), itemLookup.byID.get(14), 3, 0);
  assert.equal(result.changed, true);
  assert.equal(result.world.tileAt(3, 0).fg, 2);
  assert.equal(result.world.tileAt(3, 0).bg, 14);
  assert.equal(result.inventory.has(14), false);
});
