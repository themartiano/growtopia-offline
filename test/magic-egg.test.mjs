import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import { stageMagicEggPlacement, stageMagicEggSplice } from "../src/magic-egg.mjs";
import { buildSeedSpliceRecipeLookup } from "../src/seed-splice-recipes.mjs";
import { serializeBunnyEggExtra, sanitizeBunnyEggExtra } from "../src/magic-egg-extra.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
function fixture() {const world=LocalWorld.create("EGG",10,10,{itemLookup});Object.assign(world.tileAt(2,2),{fg:0,flags:0});delete world.tileAt(2,2).extra;Object.assign(world.tileAt(2,3),{fg:2,flags:0});delete world.tileAt(2,3).extra;return world;}

test("Magic Egg splicing consumes one owned egg and stages the tree without mutating live state",()=>{
  const world=fixture(),inventory=new Map([[611,2]]),nowMs=1000000;
  Object.assign(world.tileAt(2,2),{fg:437,extra:{kind:"seed",placedAtMs:nowMs,fruitCount:3,willSpawnSeed:false}});
  const options={itemLookup,recipeLookup:buildSeedSpliceRecipeLookup(itemLookup),nowMs};
  const before=structuredClone(world.toJSON());
  const result=stageMagicEggSplice(world,inventory,2,2,options);
  assert.equal(result.changed,true);assert.equal(result.world.tileAt(2,2).fg,499);assert.equal(result.inventory.get(611),1);
  assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(611),2);
  assert.equal(stageMagicEggSplice(result.world,result.inventory,2,2,options).reason,"splice-third-seed");
  assert.equal(stageMagicEggSplice(world,new Map(),2,2,options).reason,"egg-not-owned");
  assert.equal(stageMagicEggSplice(world,inventory,2,2,{...options,recipeLookup:new Map()}).reason,"splice-no-recipe");
  assert.equal(stageMagicEggSplice(world,inventory,2,2,{...options,nowMs:nowMs+itemLookup.byID.get(437).growTime*1000}).reason,"splice-tree-mature");
  assert.equal(stageMagicEggSplice(world,new Map([[611,1]]),2,2,options).inventory.has(611),false);
  assert.deepEqual(world.toJSON(),before);
  Object.assign(world.tileAt(2,3),{fg:0,bg:0});
  const unsupported=structuredClone(world.toJSON());
  assert.equal(stageMagicEggSplice(world,inventory,2,2,options).reason,"egg-needs-support");
  assert.deepEqual(world.toJSON(),unsupported);assert.equal(inventory.get(611),2);
});

test("Bunny Egg exact extra survives full world normalization and serialization",()=>{
  for(const count of [0,1,999,2000,0xffffffff]) {
    const bytes=serializeBunnyEggExtra({eggCount:count});assert.equal(bytes.length,5);assert.equal(bytes[0],15);assert.equal(bytes.readUInt32LE(1),count);
  }
  for(const eggCount of [-1,0x100000000,0.1,"2",NaN]) assert.equal(sanitizeBunnyEggExtra({eggCount}).eggCount,0);
  const world=fixture();Object.assign(world.tileAt(2,2),{fg:610,extra:{kind:"bunny-egg",eggCount:1500}});
  assert.equal(sanitizeBasicWorld(world,itemLookup),0);
  const restored=LocalWorld.fromJSON(JSON.parse(JSON.stringify(world.toJSON())),{itemLookup});
  assert.equal(restored.serializeTile(2,2).toString("hex"),"62020000000001000fdc050000");
});

test("owned Magic Egg planting and growth use zero-based size and reject unsupported or full tiles atomically",()=>{
  const world=fixture(), inventory=new Map([[611,2]]), before=structuredClone(world.toJSON());
  const planted=stageMagicEggPlacement(world,inventory,2,2);assert.equal(planted.reason,"egg-planted");assert.equal(planted.eggCount,0);assert.equal(planted.inventory.get(611),1);
  const grown=stageMagicEggPlacement(planted.world,planted.inventory,2,2);assert.equal(grown.eggCount,1);assert.equal(grown.inventory.has(611),false);
  assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(611),2);
  assert.equal(stageMagicEggPlacement(grown.world,grown.inventory,2,2).reason,"egg-not-owned");
  grown.world.tileAt(2,2).extra.eggCount=1999;
  const full=stageMagicEggPlacement(grown.world,inventory,2,2);assert.equal(full.eggCount,2000);
  assert.equal(stageMagicEggPlacement(full.world,inventory,2,2).reason,"egg-full");
  assert.equal(applyBasicTileAction(full.world.tileAt(2,2),itemLookup.byID.get(18),{world:full.world}).reason,"bunny-egg-reward-unsupported");
  assert.equal(applyBasicTileAction(full.world.tileAt(2,2),itemLookup.byID.get(2),{world:full.world}).changed,false);
  world.tileAt(2,3).fg=0;assert.equal(stageMagicEggPlacement(world,inventory,2,2).reason,"egg-needs-support");
  world.tileAt(2,3).fg=2;world.tileAt(2,2).fg=2;assert.equal(stageMagicEggPlacement(world,inventory,2,2).reason,"egg-needs-empty-tile");
  assert.equal(stageMagicEggPlacement(world,inventory,-1,2).accepted,false);
});

test("Bunny Egg growth and inventory debit share a recoverable world/player transaction",()=>{
  const dir=mkdtempSync(join(tmpdir(),"growtopia-egg-save-"));
  try {
    const store=new LocalSandboxStore(dir,{itemLookup}), world=fixture(), inventory=new Map([[611,2]]);
    store.saveWorldAndPlayerState(world,{inventory});
    const staged=stageMagicEggPlacement(world,inventory,2,2);
    const blocked=store.transactionJournalPath()+".tmp";mkdirSync(blocked);
    assert.throws(()=>store.saveWorldAndPlayerState(staged.world,{inventory:staged.inventory}));
    assert.equal(store.loadWorld("EGG").tileAt(2,2).fg,0);assert.equal(store.loadPlayerState().inventory.get(611),2);
    rmSync(blocked,{recursive:true});store.saveWorldAndPlayerState(staged.world,{inventory:staged.inventory});
    const restored=new LocalSandboxStore(dir,{itemLookup});restored.recoverPendingTransaction();
    assert.deepEqual(restored.loadWorld("EGG").tileAt(2,2).extra,{kind:"bunny-egg",eggCount:0});
    assert.equal(restored.loadPlayerState().inventory.get(611),1);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
