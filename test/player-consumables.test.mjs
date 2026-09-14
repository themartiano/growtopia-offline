import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { guardianBlocksConsumable, stageCuddlyBunny } from "../src/player-consumables.mjs";
import { sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);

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
  assert.equal(result.message,"Awwww!");assert.equal(result.action,"/love");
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
