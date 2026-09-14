import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { stageOwnedLockPlacement } from "../src/owned-lock-placement.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);

test("owned World and area locks stage one-item debit with ownership and reject failed placement without mutation",()=>{
  for(const id of [242,202,204,206]) {
    const world=LocalWorld.create("LOCK",40,24,{itemLookup}),inventory=new Map([[id,1]]),item=itemLookup.byID.get(id);
    const before=structuredClone(world.toJSON());
    const result=stageOwnedLockPlacement(world,inventory,item,3,0);
    assert.equal(result.changed,true);assert.equal(result.inventory.has(id),false);
    assert.equal(result.world.tileAt(3,0).extra.ownerUserID,1);
    if(id!==242)assert.ok(result.lockedTileIndices.length>0);
    assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(id),1);
    assert.equal(stageOwnedLockPlacement(world,new Map(),item,3,0).reason,"lock-not-owned");
    assert.equal(stageOwnedLockPlacement(result.world,inventory,item,3,0).reason,"lock-needs-blank");
    if(id===242)assert.equal(stageOwnedLockPlacement(result.world,inventory,item,4,0).reason,"world-lock-exists");
  }
});

test("failed lock journal write preserves inventory and world, then retry commits both",()=>{
  const dir=mkdtempSync(join(tmpdir(),"growtopia-owned-lock-"));
  try {
    const store=new LocalSandboxStore(dir,{itemLookup}),world=LocalWorld.create("LOCK",40,24,{itemLookup}),inventory=new Map([[242,1]]);
    store.saveWorldAndPlayerState(world,{inventory});
    const result=stageOwnedLockPlacement(world,inventory,itemLookup.byID.get(242),3,0);
    const blocked=store.transactionJournalPath()+".tmp";mkdirSync(blocked);
    assert.throws(()=>store.saveWorldAndPlayerState(result.world,{inventory:result.inventory}));
    assert.equal(store.loadWorld("LOCK").tileAt(3,0).fg,0);assert.equal(store.loadPlayerState().inventory.get(242),1);
    rmSync(blocked,{recursive:true});store.saveWorldAndPlayerState(result.world,{inventory:result.inventory});
    const reopened=new LocalSandboxStore(dir,{itemLookup});reopened.recoverPendingTransaction();
    assert.equal(reopened.loadWorld("LOCK").tileAt(3,0).fg,242);assert.equal(reopened.loadPlayerState().inventory.has(242),false);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
