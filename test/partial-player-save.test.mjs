import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildItemLookup,decodeItemCatalog} from "../src/item-catalog.mjs";
import {LocalSandboxStore,LocalWorld} from "../src/local-sandbox.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);

test("inventory-only saves preserve equipment, controls, respawn, profile, currencies and XP",t=>{
  const directory=mkdtempSync(join(tmpdir(),'growtopia-partial-save-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const store=new LocalSandboxStore(directory,{itemLookup}),defaults=store.loadPlayerState();
  const world=LocalWorld.create('PARTIAL',20,20,{itemLookup});store.saveWorld(world);
  store.savePlayerState(new Map([[18,1],[32,1],[98,2]]),{hand:98},{feedbackSounds:false,cameraZoom:1500},
    {worldName:'PARTIAL',x:3,y:2},{displayName:'Keeper',level:17,skinColor:0xff224466},123,45,{level:17,xp:7});
  const before=store.loadPlayerState(),inventory=new Map([...before.inventory,[2,10]]);
  store.savePlayerState(inventory);
  assert.deepEqual(new LocalSandboxStore(directory,{itemLookup}).loadPlayerState(),{...before,inventory});
  inventory.set(2,9);store.saveWorldAndPlayerState(world,{inventory});
  assert.deepEqual(new LocalSandboxStore(directory,{itemLookup}).loadPlayerState(),{...before,inventory});
  // Explicit empty settings and null respawn still mean reset/clear.
  store.saveWorldAndPlayerState(world,{inventory,clothing:{},controls:{},respawn:null});
  const cleared=store.loadPlayerState();
  assert.deepEqual(cleared.clothing,defaults.clothing);assert.deepEqual(cleared.controls,defaults.controls);
  assert.equal(cleared.respawn,null);assert.deepEqual(cleared.profile,before.profile);
  assert.deepEqual(cleared.progression,before.progression);assert.equal(cleared.gems,123);
});
