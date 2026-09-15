import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { guardianBlocksConsumable, stageCuddlyBunny } from "../src/player-consumables.mjs";
import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);

test("shared Guardian placement admits one per world and preserves both tiles on duplicates",()=>{
  const world=LocalWorld.create("GUARD",10,10,{itemLookup}),item=itemLookup.byID.get(3616);
  const first=world.tileAt(2,0),second=world.tileAt(3,0);
  Object.assign(first,{fg:0,bg:0,flags:0});delete first.extra;
  Object.assign(second,{fg:10,bg:14,flags:0});delete second.extra;
  assert.equal(applyBasicTileAction(first,item,{world}).changed,true);
  first.flags|=0x40;
  const before=structuredClone(world.toJSON());
  assert.equal(applyBasicTileAction(second,item,{world}).reason,"guardian-pineapple-exists");
  assert.deepEqual(world.toJSON(),before);
  assert.equal(applyBasicTileAction(first,item,{world}).changed,false);
  assert.deepEqual(world.toJSON(),before,"placing onto the same Guardian preserves its active state");
  first.fg=0;first.flags=0;
  assert.equal(applyBasicTileAction(second,item,{world}).changed,true,"placement becomes available after the old Guardian is removed");
});

test("Guardian blocks every catalogue consumable type and leaves other item types usable",()=>{
  const world=LocalWorld.create("GUARD",10,10,{itemLookup});
  Object.assign(world.tileAt(0,0),{fg:3616,flags:0x40});
  for (const item of itemLookup.byID.values()) assert.equal(guardianBlocksConsumable(world,item),item.type===8,item.name);
  assert.equal(guardianBlocksConsumable(world,undefined),false);
  world.tileAt(0,0).flags=0;
  assert.equal(guardianBlocksConsumable(world,itemLookup.byID.get(196)),false);
  world.tileAt(0,0).fg=2;world.tileAt(0,0).flags=0x40;
  assert.equal(guardianBlocksConsumable(world,itemLookup.byID.get(196)),false);
});

test("Cuddly Bunny targets avatar overlap, consumes one and rejects missing target, inventory or active Guardian",()=>{
  const world=LocalWorld.create("BUNNY",10,10,{itemLookup}),inventory=new Map([[616,2]]),before=structuredClone(world.toJSON());
  const result=stageCuddlyBunny(world,inventory,2,2,64,64);
  assert.equal(result.accepted,true);assert.equal(result.inventory.get(616),1);
  assert.equal(result.message,"`4'Awwwww!'``");assert.equal(result.action,"/love");
  assert.equal(stageCuddlyBunny(world,new Map([[616,1]]),2,2,64,64).inventory.has(616),false);
  assert.equal(stageCuddlyBunny(world,inventory,3,2,76,64).accepted,false,"edge contact is not overlap");
  assert.equal(stageCuddlyBunny(world,inventory,3,2,77,64).accepted,true);
  assert.equal(stageCuddlyBunny(world,new Map(),2,2,64,64).reason,"bunny-not-owned");
  assert.equal(stageCuddlyBunny(world,inventory,2,2,NaN,64).reason,"person-required");
  assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(616),2);
  Object.assign(world.tileAt(0,0),{fg:3616,flags:0x40});
  sanitizeBasicWorld(world,itemLookup);
  assert.equal(world.tileAt(0,0).flags & 0x40,0x40);
  assert.equal(stageCuddlyBunny(world,inventory,2,2,64,64).reason,"consumables-blocked");
  world.tileAt(0,0).flags=0;
  assert.equal(stageCuddlyBunny(world,inventory,2,2,64,64).accepted,true);
});
