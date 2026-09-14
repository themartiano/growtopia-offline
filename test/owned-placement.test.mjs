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
