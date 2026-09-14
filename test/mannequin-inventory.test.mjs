import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { MANNEQUIN_ITEM_IDS, MANNEQUIN_NO_PANTS_OR_SHOES_ITEM_IDS } from "../src/tile-extra.mjs";
import { planMannequinTransfer } from "../src/mannequin-inventory.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { stageOrdinaryFistBreak } from "../src/loot-transactions.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
const hats=[...itemLookup.byID.values()].filter(i=>i.type===20&&i.bodyPart===0&&!(i.flags&0x8000));
const hat=hats[0].id,otherHat=hats[1].id;
function fixture(id=1420) {
  const world=LocalWorld.create("DRESSED",40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(id),{world});return world;
}
const fields={dialog_name:"mannequin_put",tilex:"2",tiley:"0",buttonClicked:"Yes",put:String(hat)};
const plan=(world,inventory,options={})=>planMannequinTransfer(world,world.tileAt(2,0),inventory,{itemLookup,...options});
test("every mannequin uses one owned copy in supported slots and preserves the input state",()=>{
  for(const id of MANNEQUIN_ITEM_IDS)for(let slot=0;slot<9;slot++) {
    const item=[...itemLookup.byID.values()].find(i=>i.type===20&&i.bodyPart===slot&&!(i.flags&0x8000));
    const world=fixture(id),inventory=new Map([[item.id,1]]),before=structuredClone(world.toJSON());
    const result=plan(world,inventory,{putItemID:item.id});
    if(MANNEQUIN_NO_PANTS_OR_SHOES_ITEM_IDS.has(id)&&[2,3].includes(slot))assert.equal(result.reason,"unsupported-mannequin-slot");
    else {assert.equal(result.accepted,true);assert.equal(result.extra.clothing[slot],item.id);assert.equal(result.inventory.has(item.id),false);}
    assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(item.id),1);
  }
});
test("swaps credit the old outfit before debit, require capacity, and unequip the last supplied copy",()=>{
  const world=fixture();world.tileAt(2,0).extra.clothing[0]=otherHat;
  assert.equal(plan(world,new Map([[hat,1]]),{putItemID:hat,maximumInventoryEntries:1}).reason,"mannequin-backpack-full");
  const inventory=new Map([[hat,1],[otherHat,199]]);
  const result=plan(world,inventory,{putItemID:hat,playerClothing:{hat}});
  assert.equal(result.inventory.get(otherHat),200);assert.equal(result.inventory.has(hat),false);
  assert.equal(result.playerClothing.hat,0);assert.equal(result.clothingChanged,true);
  assert.equal(world.tileAt(2,0).extra.clothing[0],otherHat);assert.equal(inventory.get(hat),1);
  assert.equal(plan(world,new Map([[hat,1],[otherHat,200]]),{putItemID:hat}).reason,"mannequin-backpack-full");
  assert.equal(plan(world,new Map([[otherHat,1]]),{putItemID:otherHat}).reason,"mannequin-identical-items");
});
test("missing/untradeable supplies and private lock access reject transfer; public and listed access permit it",()=>{
  const world=fixture();
  for(const count of [0,-1,201,1.5,NaN])assert.equal(plan(world,new Map([[hat,count]]),{putItemID:hat}).reason,"item-not-owned");
  const bound=[...itemLookup.byID.values()].find(i=>i.type===20&&i.flags&0x8000);
  assert.equal(plan(world,new Map([[bound.id,1]]),{putItemID:bound.id}).reason,"mannequin-clothing-not-transferable");
  applyBasicTileAction(world.tileAt(20,0),itemLookup.byID.get(242),{world});world.tileAt(20,0).extra.ownerUserID=2;
  assert.equal(plan(world,new Map([[hat,1]]),{putItemID:hat}).reason,"mannequin-access-required");
  world.tileAt(20,0).extra.accessIDs=[1];assert.equal(plan(world,new Map([[hat,1]]),{putItemID:hat}).accepted,true);
  world.tileAt(20,0).extra.accessIDs=[];world.tileAt(20,0).flags=0x80;assert.equal(plan(world,new Map([[hat,1]]),{putItemID:hat}).accepted,true);
});
test("returns are atomic, filled mannequins resist destruction and transfer failure cannot change labels",()=>{
  const world=fixture();world.tileAt(2,0).extra.clothing[0]=hat;
  const inventory=new Map([[hat,200]]),before=structuredClone(world.toJSON());
  const clear={dialog_name:"mannequin_edit",tilex:"2",tiley:"0",mannequin_clear_all:"1",mannequin_label:"changed",buttonClicked:"Update"};
  const denied=stageInteractiveDialogReturn(world,clear,{itemLookup,inventory});
  assert.equal(denied.reason,"mannequin-backpack-full");assert.deepEqual(world.toJSON(),before);
  assert.equal(stageOrdinaryFistBreak(world,2,0,itemLookup.byID.get(18),itemLookup,{inventory,sample:0}).reason,"mannequin-clothing-present");
  inventory.set(hat,199);
  const returned=stageInteractiveDialogReturn(world,clear,{itemLookup,inventory});
  assert.equal(returned.inventory.get(hat),200);assert.equal(returned.world.tileAt(2,0).extra.clothing[0],0);
  assert.equal(returned.world.tileAt(2,0).extra.label,"changed");assert.equal(inventory.get(hat),199);
});
test("deposit and return world/player after-images recover together across failed journal, world and player writes",()=>{
  for(const direction of ["put","take"])for(const phase of ["journal","world","player"]) {
    const directory=mkdtempSync(join(tmpdir(),"growtopia-mannequin-transfer-"));
    try {
      const store=new LocalSandboxStore(directory,{itemLookup}),world=fixture();
      if(direction==="take")world.tileAt(2,0).extra.clothing[0]=hat;
      store.saveWorldAndPlayerState(world,{inventory:new Map(direction==="put"?[[hat,1]]:[]),gems:123});
      const player=store.loadPlayerState(),result=stageInteractiveDialogReturn(world,direction==="put"?fields:{dialog_name:"mannequin_edit",tilex:"2",tiley:"0",mannequin_clear_all:"1"},{itemLookup,inventory:player.inventory});
      assert.equal(result.accepted,true);
      const blocked=(phase==="journal"?store.transactionJournalPath():phase==="world"?store.worldPath(world.name):join(directory,"player.json"))+".tmp";
      mkdirSync(blocked);assert.throws(()=>store.saveWorldAndPlayerState(result.world,{...player,inventory:result.inventory}));rmSync(blocked,{recursive:true});
      const reopened=new LocalSandboxStore(directory,{itemLookup});assert.equal(reopened.recoverPendingTransaction().recovered,phase!=="journal");
      if(phase==="journal") {assert.deepEqual(reopened.loadWorld(world.name).toJSON(),world.toJSON());reopened.saveWorldAndPlayerState(result.world,{...player,inventory:result.inventory});}
      assert.deepEqual(reopened.loadWorld(world.name).toJSON(),result.world.toJSON());assert.deepEqual(reopened.loadPlayerState().inventory,result.inventory);assert.equal(reopened.loadPlayerState().gems,123);
    } finally {rmSync(directory,{recursive:true,force:true});}
  }
});

test("clearing a complete outfit rolls back earlier credits when a later return cannot fit",()=>{
  const world=fixture(),shirt=[...itemLookup.byID.values()].find(i=>i.type===20&&i.bodyPart===1&&!(i.flags&0x8000)).id;
  world.tileAt(2,0).extra.clothing[0]=hat;world.tileAt(2,0).extra.clothing[1]=shirt;
  const inventory=new Map([[shirt,200]]),before=structuredClone(world.toJSON());
  const result=stageInteractiveDialogReturn(world,{dialog_name:"mannequin_edit",tilex:"2",tiley:"0",mannequin_clear_all:"1"},{itemLookup,inventory});
  assert.equal(result.reason,"mannequin-backpack-full");assert.equal(result.inventory,undefined);
  assert.equal(inventory.has(hat),false);assert.equal(inventory.get(shirt),200);assert.deepEqual(world.toJSON(),before);
});
