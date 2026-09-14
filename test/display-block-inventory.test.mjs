import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, isClientInventorySafeItem } from "../src/sandbox-protocol.mjs";
import { planDisplayBlockTransfer } from "../src/display-block-inventory.mjs";
import { buildDisplayBlockDialog } from "../src/interactive-tiles.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { stageOrdinaryFistBreak } from "../src/loot-transactions.mjs";
import { encodeItemDepositEffect } from "../src/item-recovery-effect.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
const hat=[...itemLookup.byID.values()].find(i=>i.type===20&&i.bodyPart===0&&!(i.flags&0x8000)).id;
function fixture(locked=true) {
  const world=LocalWorld.create("DISPLAY",40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(2946),{world});
  if(locked)applyBasicTileAction(world.tileAt(20,0),itemLookup.byID.get(242),{world});
  return world;
}
const plan=(world,inventory,options={})=>planDisplayBlockTransfer(world,world.tileAt(2,0),inventory,{itemLookup,...options});
const put={dialog_name:"displayblock_put",tilex:"2",tiley:"0",put:String(hat)};
const take={dialog_name:"displayblock_edit",tilex:"2",tiley:"0",buttonClicked:"Pick it up"};
const smash=(world,inventory)=>stageOrdinaryFistBreak(world,2,0,itemLookup.byID.get(18),itemLookup,{inventory,sample:0,positionSamples:[0,0]});
test("display eligibility applies across every catalog family and takes exactly one owned item",()=>{
  const world=fixture(),before=structuredClone(world.toJSON());
  for(const item of itemLookup.byID.values()) {
    const inventory=new Map([[item.id,1]]),result=plan(world,inventory,{putItemID:item.id});
    const allowed=isClientInventorySafeItem(item)&&!(item.flags&0x8000)&&![3,61,64].includes(item.type)&&![18,32,1424,5816].includes(item.id);
    assert.equal(result.accepted,allowed,item.name);
    if(allowed){assert.equal(result.extra.displayedItemID,item.id);assert.equal(result.inventory.has(item.id),false);}
    assert.equal(inventory.get(item.id),1);
  }
  assert.deepEqual(world.toJSON(),before);
  for(const count of [0,-1,201,1.5,NaN])assert.equal(plan(world,new Map([[hat,count]]),{putItemID:hat}).reason,"item-not-owned");
  const result=plan(world,new Map([[hat,1]]),{putItemID:hat,playerClothing:{hat}});
  assert.equal(result.playerClothing.hat,0);assert.equal(result.clothingChanged,true);
  assert.equal(plan(world,new Map([[hat,2]]),{putItemID:hat,playerClothing:{hat}}).clothingChanged,false);
});
test("deposits need a lock owner, listed/public access is insufficient, and area ownership overrides the world",()=>{
  const world=fixture(false),inventory=new Map([[hat,1]]);
  assert.equal(plan(world,inventory,{putItemID:hat}).reason,"display-lock-required");
  applyBasicTileAction(world.tileAt(20,0),itemLookup.byID.get(242),{world});
  const lock=world.tileAt(20,0);lock.extra.ownerUserID=2;lock.extra.accessIDs=[1];lock.flags=0x80;
  assert.equal(plan(world,inventory,{putItemID:hat}).reason,"display-owner-required");
  world.tileAt(2,0).extra.displayedItemID=hat;
  assert.equal(plan(world,inventory).reason,"display-owner-required");
  assert.equal(smash(world,inventory).reason,"display-owner-required");
  const dialog=buildDisplayBlockDialog(world.tileAt(2,0),2,0,"Hat",{world});
  assert.match(dialog,/displayblock_view/);assert.ok(!dialog.includes("Pick it up"));
  applyBasicTileAction(world.tileAt(3,0),itemLookup.byID.get(202),{world});
  world.tileAt(2,0).parent=3;
  assert.equal(plan(world,inventory).accepted,true);
  world.tileAt(20,0).extra.ownerUserID=1;world.tileAt(3,0).extra.ownerUserID=2;
  assert.equal(plan(world,inventory).reason,"display-owner-required");
  world.tileAt(3,0).fg=0;world.tileAt(20,0).fg=0;world.tileAt(2,0).parent=0;
  assert.equal(plan(world,inventory).accepted,true,"unlocked old displays can be retrieved");
});
test("occupied displays reject replacement; cancellation and forged checkbox edits preserve contents",()=>{
  const world=fixture();world.tileAt(2,0).extra.displayedItemID=hat;
  const inventory=new Map([[2,1]]),before=structuredClone(world.toJSON());
  assert.equal(plan(world,inventory,{putItemID:2}).reason,"display-occupied");
  for(const buttonClicked of ["Leave it","Cancel","Close","Update",undefined]) {
    const result=stageInteractiveDialogReturn(world,{...take,buttonClicked,checkbox_clear:"1"},{itemLookup,inventory});
    assert.equal(result.changed,false);assert.deepEqual(result.inventory,inventory);
  }
  assert.deepEqual(world.toJSON(),before);
});
test("retrieval and breaking reject full stacks or backpacks without losing the displayed item or block",()=>{
  const world=fixture();world.tileAt(2,0).extra.displayedItemID=hat;
  const before=structuredClone(world.toJSON()),inventory=new Map([[hat,200]]);
  assert.equal(plan(world,inventory).reason,"display-backpack-full");
  assert.equal(smash(world,inventory).reason,"display-backpack-full");
  assert.equal(plan(world,new Map([[2,1]]),{maximumInventoryEntries:1}).reason,"display-backpack-full");
  inventory.set(hat,199);
  const result=smash(world,inventory);
  assert.equal(result.accepted,true);assert.equal(result.inventory.get(hat),200);
  assert.equal(result.recoveredItemID,hat);assert.equal(result.afterWorld.tileAt(2,0).fg,0);
  assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(hat),199);
  const taken=stageInteractiveDialogReturn(world,take,{itemLookup,inventory});
  assert.equal(taken.world.tileAt(2,0).fg,2946);assert.equal(taken.world.tileAt(2,0).extra.displayedItemID,0);
  assert.equal(taken.inventory.get(hat),200);
});
test("display put, take and break recover one world/player transaction across journal and after-image write failures",()=>{
  for(const direction of ["put","take","break"])for(const phase of ["journal","world","player"]) {
    const directory=mkdtempSync(join(tmpdir(),"growtopia-display-transfer-"));
    try {
      const store=new LocalSandboxStore(directory,{itemLookup}),world=fixture();
      if(direction!=="put")world.tileAt(2,0).extra.displayedItemID=hat;
      store.saveWorldAndPlayerState(world,{inventory:new Map(direction==="put"?[[hat,1]]:[]),clothing:direction==="put"?{hat}:{},gems:123});
      const player=store.loadPlayerState(),result=direction==="break"?smash(world,player.inventory):stageInteractiveDialogReturn(world,direction==="put"?put:take,{itemLookup,inventory:player.inventory,playerClothing:player.clothing});
      assert.equal(result.accepted,true);
      const afterWorld=result.world??result.afterWorld,afterPlayer={...player,inventory:result.inventory,clothing:result.playerClothing??player.clothing};
      const blocked=(phase==="journal"?store.transactionJournalPath():phase==="world"?store.worldPath(world.name):join(directory,"player.json"))+".tmp";
      mkdirSync(blocked);assert.throws(()=>store.saveWorldAndPlayerState(afterWorld,afterPlayer));rmSync(blocked,{recursive:true});
      const reopened=new LocalSandboxStore(directory,{itemLookup});assert.equal(reopened.recoverPendingTransaction().recovered,phase!=="journal");
      if(phase==="journal") {assert.deepEqual(reopened.loadWorld(world.name).toJSON(),world.toJSON());reopened.saveWorldAndPlayerState(afterWorld,afterPlayer);}
      assert.deepEqual(reopened.loadWorld(world.name).toJSON(),afterWorld.toJSON());assert.deepEqual(reopened.loadPlayerState().inventory,result.inventory);assert.equal(reopened.loadPlayerState().gems,123);
      if(direction==="put")assert.equal(reopened.loadPlayerState().clothing.hat,0);
    }finally{rmSync(directory,{recursive:true,force:true});}
  }
});
test("display deposit feedback sends an outbound mode-4 item effect at the block center",()=>{
  const frame=encodeItemDepositEffect(hat,80,16);
  assert.equal(frame.length,60);assert.equal(frame.readUInt32LE(0),4);assert.equal(frame[4],19);assert.equal(frame[7],4);
  assert.equal(frame.readInt32LE(12),1);assert.equal(frame.readInt32LE(48),hat);assert.equal(frame.readInt32LE(52),1);
  assert.equal(frame.readFloatLE(28),80);assert.equal(frame.readFloatLE(32),16);
});
