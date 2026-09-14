import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { BUNNY_EGG_FIXED_REWARDS, BUNNY_EGG_PASTEL_REWARDS, BUNNY_EGG_HAT_REWARDS, stageBunnyEggBreak } from "../src/bunny-egg-rewards.mjs";
import { MAX_DROPPED_OBJECT_UID } from "../src/dropped-objects.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
function fixture(count){const world=LocalWorld.create("BUNNY",10,10,{itemLookup});Object.assign(world.tileAt(3,0),{fg:610,bg:14,flags:0,extra:{kind:"bunny-egg",eggCount:count}});return world;}

test("fixed Bunny Egg reward intervals include both bounds and leave unknown intervals intact",()=>{
  assert.equal(BUNNY_EGG_FIXED_REWARDS.length,12);
  for(const row of BUNNY_EGG_FIXED_REWARDS)for(const count of [row.min,row.max]) {
    const world=fixture(count),before=structuredClone(world.toJSON());
    const result=stageBunnyEggBreak(world,3,0,{positionSamples:[0,0]});
    assert.equal(result.accepted,true);
    assert.equal(result.world.tileAt(3,0).fg,0);assert.equal(result.world.tileAt(3,0).bg,14);
    assert.equal(result.world.tileAt(3,0).extra,undefined);
    assert.deepEqual(result.objects.map(o=>[o.itemID,o.count,o.x,o.y]),[[row.itemID,row.amount,97,-3]]);
    assert.deepEqual(world.toJSON(),before);
    assert.equal(stageBunnyEggBreak(result.world,3,0).accepted,false);
  }
  for(const count of [0,99,350,699,1000,1199,2001]) {
    const world=fixture(count),before=structuredClone(world.toJSON());
    assert.equal(stageBunnyEggBreak(world,3,0).reason,"egg-reward-unverified");
    assert.deepEqual(world.toJSON(),before);
  }
});

test("egg rewards merge, conserve contents and preserve eggs on capacity or invalid entropy",()=>{
  const world=fixture(250);
  world.droppedObjects=[{uid:1,itemID:4624,count:194,x:104,y:8,flags:0}];world.lastDroppedObjectUID=MAX_DROPPED_OBJECT_UID;
  const before=structuredClone(world.toJSON());
  assert.equal(stageBunnyEggBreak(world,3,0).reason,"uid-exhausted");assert.deepEqual(world.toJSON(),before);
  world.droppedObjects[0].count=193;
  const result=stageBunnyEggBreak(world,3,0);assert.equal(result.accepted,true);assert.equal(result.objects.length,0);assert.equal(result.modifiedObjects[0].count,200);
  assert.equal(stageBunnyEggBreak(world,3,0,{positionSamples:[NaN,0]}).reason,"invalid-egg-entropy");
});

test("egg removal and reward objects survive saving together while failed writes preserve the egg",()=>{
  const dir=mkdtempSync(join(tmpdir(),"growtopia-egg-reward-"));
  try {
    const store=new LocalSandboxStore(dir,{itemLookup}),world=fixture(2000);store.saveWorld(world);
    const staged=stageBunnyEggBreak(world,3,0);
    // Resolve the exact world path from the store API rather than touching real saves.
    const blocked=store.worldPath("BUNNY")+".tmp";mkdirSync(blocked);
    assert.throws(()=>store.saveWorld(staged.world));assert.equal(store.loadWorld("BUNNY").tileAt(3,0).fg,610);
    rmSync(blocked,{recursive:true});store.saveWorld(staged.world);
    const restored=new LocalSandboxStore(dir,{itemLookup}).loadWorld("BUNNY");
    assert.equal(restored.tileAt(3,0).fg,0);assert.equal(restored.droppedObjects[0].itemID,9446);
  }finally{rmSync(dir,{recursive:true,force:true});}
});


test("pastel egg rewards select all seven catalogue colors in equal reference intervals",()=>{
  assert.deepEqual(BUNNY_EGG_PASTEL_REWARDS,[510,512,514,516,518,520,522]);
  for(const count of [100,199])for(const [index,itemID] of BUNNY_EGG_PASTEL_REWARDS.entries()) {
    for(const rewardSample of [(index+0.00001)/7,(index+0.99999)/7]) {
      const world=fixture(count),before=structuredClone(world.toJSON());
      const result=stageBunnyEggBreak(world,3,0,{rewardSample});
      assert.equal(result.accepted,true);assert.equal(result.reward.itemID,itemID);assert.equal(result.reward.amount,5);
      assert.equal(result.objects[0].count,5);assert.deepEqual(world.toJSON(),before);
    }
  }
  assert.equal(stageBunnyEggBreak(fixture(100),3,0,{rewardSample:0}).reward.itemID,510);
  assert.equal(stageBunnyEggBreak(fixture(199),3,0,{rewardSample:1-Number.EPSILON}).reward.itemID,522);
});

test("pastel rewards reject absent entropy or incomplete catalogues without removing the egg",()=>{
  const world=fixture(100),before=structuredClone(world.toJSON());
  for(const rewardSample of [undefined,null,"0.5",NaN,Infinity,-0.1,1]) {
    assert.equal(stageBunnyEggBreak(world,3,0,{rewardSample}).reason,"invalid-egg-reward-entropy");
    assert.deepEqual(world.toJSON(),before);
  }
  const byID=new Map(itemLookup.byID);byID.delete(522);
  assert.equal(stageBunnyEggBreak(world,3,0,{itemLookup:{byID},rewardSample:0}).reason,"egg-reward-catalogue-mismatch");
  assert.deepEqual(world.toJSON(),before);
});


test("40-percent eggs choose one of two hats at the reference half-probability boundary",()=>{
  assert.deepEqual(BUNNY_EGG_HAT_REWARDS,[8044,1548]);
  for(const count of [400,499])for(const [rewardSample,itemID] of [[0,8044],[0.5-Number.EPSILON,8044],[0.5,1548],[1-Number.EPSILON,1548]]) {
    const world=fixture(count),before=structuredClone(world.toJSON());
    const result=stageBunnyEggBreak(world,3,0,{rewardSample});
    assert.equal(result.accepted,true);assert.equal(result.reward.itemID,itemID);assert.equal(result.reward.amount,1);
    assert.equal(result.objects[0].itemID,itemID);assert.equal(result.objects[0].count,1);
    assert.deepEqual(world.toJSON(),before);
  }
  assert.equal(stageBunnyEggBreak(fixture(399),3,0,{rewardSample:0}).reason,"egg-reward-unverified");
  assert.equal(stageBunnyEggBreak(fixture(500),3,0,{rewardSample:0}).reason,"egg-reward-unverified");
  assert.equal(stageBunnyEggBreak(fixture(400),3,0,{rewardSample:1}).reason,"invalid-egg-reward-entropy");
  const byID=new Map(itemLookup.byID);byID.delete(1548);
  assert.equal(stageBunnyEggBreak(fixture(400),3,0,{itemLookup:{byID},rewardSample:0}).reason,"egg-reward-catalogue-mismatch");
});
