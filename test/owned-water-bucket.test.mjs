import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { stageOwnedWaterBucket } from "../src/owned-water-bucket.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
const bucket=itemLookup.byID.get(822);
function fixture(flags=0,fg=2) {
  const world=LocalWorld.create("BUCKETS",40,24,{itemLookup});
  Object.assign(world.tileAt(3,0),{fg,bg:14,flags});
  return world;
}
const use=(world,inventory,options={})=>stageOwnedWaterBucket(world,inventory,bucket,3,0,options);

test("filling uses one owned bucket and preserves other tile state and original inputs",()=>{
  for(const fg of [0,2,3,20]) {
    const world=fixture(0xa800,fg),inventory=new Map([[822,1]]),before=structuredClone(world.toJSON());
    const result=use(world,inventory);
    assert.equal(result.accepted,true);assert.equal(result.inventory.has(822),false);
    assert.equal(result.world.tileAt(3,0).flags,0xac00);assert.equal(result.consumedAmount,1);
    assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(822),1);
    assert.equal(use(result.world,result.inventory).reason,"item-not-owned");
  }
});

test("scooping keeps held bucket, follows reference roll boundary, and never overflows full stacks",()=>{
  for(const scoopRoll of [0,74,75,100])for(const count of [1,199,200]) {
    const world=fixture(0xac00),inventory=new Map([[822,count]]);
    const result=use(world,inventory,{scoopRoll});
    const recovered=scoopRoll<75&&count<200?1:0;
    assert.equal(result.accepted,true);assert.equal(result.recoveredAmount,recovered);
    assert.equal(result.inventory.get(822),count+recovered);assert.equal(result.consumedAmount,0);
    assert.equal(result.world.tileAt(3,0).flags,0xa800);
    assert.equal(world.tileAt(3,0).flags,0xac00);assert.equal(inventory.get(822),count);
  }
  for(const scoopRoll of [-1,101,1.5,NaN])assert.equal(use(fixture(0x400),new Map([[822,1]]),{scoopRoll}).reason,"invalid-scoop-roll");
});

test("water rejects invalid supplies, protected targets, other owners and Guardian without mutation",()=>{
  for(const count of [0,-1,201,1.5,NaN])assert.equal(use(fixture(),new Map([[822,count]])).reason,"item-not-owned");
  for(const fg of [6,8,6548,6550]) {
    const world=fixture(0,fg),before=structuredClone(world.toJSON()),inventory=new Map([[822,1]]);
    assert.equal(use(world,inventory).reason,"water-target-protected");
    assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(822),1);
  }
  for(const lockID of [242,202]) {
    const world=fixture();applyBasicTileAction(world.tileAt(4,0),itemLookup.byID.get(lockID),{world});
    world.tileAt(4,0).extra.ownerUserID=2;
    assert.equal(use(world,new Map([[822,1]])).reason,"water-access-required");
  }
  const world=fixture();Object.assign(world.tileAt(6,0),{fg:3616,flags:0x40});
  assert.equal(use(world,new Map([[822,1]])).reason,"consumables-blocked");
});

test("bucket firefighting consumes once and stages the existing milestone reward before the debit",()=>{
  const world=fixture(0x3800),inventory=new Map([[822,1]]),before=structuredClone(world.toJSON());
  const result=use(world,inventory,{firesExtinguished:99});
  assert.equal(result.accepted,true);assert.equal(result.firesExtinguished,100);
  assert.equal(result.inventory.has(822),false);assert.equal(result.inventory.get(3090),1);
  assert.equal(result.world.tileAt(3,0).flags,0x2800);
  assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(822),1);
  const full=use(world,inventory,{firesExtinguished:99,maximumEntries:1});
  assert.equal(full.accepted,true);assert.equal(full.inventory.size,0);
  assert.equal(full.rewardDrop.itemID,3090);assert.equal(full.world.droppedObjects.length,1);
  assert.equal(use(world,new Map(),{firesExtinguished:99}).reason,"item-not-owned");
});

test("water, supply, fire count and reward recover together after interrupted writes",()=>{
  for(const mode of ["fill","scoop","fire"])for(const phase of ["journal","world","player"]) {
    const directory=mkdtempSync(join(tmpdir(),"growtopia-owned-water-"));
    try {
      const store=new LocalSandboxStore(directory,{itemLookup}),world=fixture(mode==="fill"?0:mode==="scoop"?0x400:0x1000);
      store.saveWorldAndPlayerState(world,{inventory:new Map([[822,1]]),gems:123,firesExtinguished:99});
      const player=store.loadPlayerState(),result=use(world,player.inventory,{firesExtinguished:99,scoopRoll:0});
      const blocked=(phase==="journal"?store.transactionJournalPath():phase==="world"?store.worldPath(world.name):join(directory,"player.json"))+".tmp";
      mkdirSync(blocked);assert.throws(()=>store.saveWorldAndPlayerState(result.world,{...player,inventory:result.inventory,firesExtinguished:result.firesExtinguished??99}));
      assert.equal(player.inventory.get(822),1);assert.equal(player.firesExtinguished,99);
      rmSync(blocked,{recursive:true});
      const reopened=new LocalSandboxStore(directory,{itemLookup});
      assert.equal(reopened.recoverPendingTransaction().recovered,phase!=="journal");
      if(phase==="journal") {
        assert.equal(reopened.loadPlayerState().inventory.get(822),1);
        assert.deepEqual(reopened.loadWorld(world.name).toJSON(),world.toJSON());
        reopened.saveWorldAndPlayerState(result.world,{...player,inventory:result.inventory,firesExtinguished:result.firesExtinguished??99});
      }
      const saved=reopened.loadPlayerState();
      assert.deepEqual(saved.inventory,result.inventory);assert.equal(saved.gems,123);
      assert.equal(saved.firesExtinguished,mode==="fire"?100:99);
      assert.deepEqual(reopened.loadWorld(world.name).toJSON(),result.world.toJSON());
    } finally {rmSync(directory,{recursive:true,force:true});}
  }
});

test("water honors listed access and area precedence without granting access from a public flag",()=>{
  const world=fixture(),inventory=new Map([[822,2]]);
  applyBasicTileAction(world.tileAt(4,0),itemLookup.byID.get(242),{world});
  const lock=world.tileAt(4,0);lock.extra.ownerUserID=2;lock.extra.accessIDs=[1];
  const filled=use(world,inventory);
  assert.equal(filled.accepted,true);assert.equal(filled.inventory.get(822),1);
  assert.equal(use(filled.world,filled.inventory,{scoopRoll:0}).inventory.get(822),2);
  lock.extra.accessIDs=[];lock.flags=0x80;
  assert.equal(use(world,inventory).reason,"water-access-required");
  lock.extra.accessIDs=[1];
  applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(202),{world});
  const area=world.tileAt(2,0);area.extra.ownerUserID=3;area.extra.accessIDs=[];area.flags=0x80;
  assert.equal(world.tileAt(3,0).parent,2);
  assert.equal(use(world,inventory).reason,"water-access-required");
  area.extra.accessIDs=[1];assert.equal(use(world,inventory).accepted,true);
  area.extra.accessIDs=[];world.tileAt(3,0).flags=0x1000;
  const fire=use(world,inventory,{firesExtinguished:0});
  assert.equal(fire.accepted,true);assert.equal(fire.inventory.get(822),1);assert.equal(fire.firesExtinguished,1);
});
