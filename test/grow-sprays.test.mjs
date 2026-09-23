import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { stageOwnedGrowSpray, validWorldGrowSprayConfirmation, WORLD_GROW_SPRAY_DIALOG } from "../src/grow-sprays.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const NOW = 10_000_000_000;
function fixture({ locked = false } = {}) {
  const world = LocalWorld.create("SPRAYS", 40, 24, { itemLookup });
  for (const x of [3,4]) Object.assign(world.tileAt(x,0), {fg:543,extra:{kind:"seed",placedAtMs:NOW,fruitCount:4,willSpawnSeed:true}});
  Object.assign(world.tileAt(5,0), {fg:3,extra:{kind:"seed",placedAtMs:0,fruitCount:2,willSpawnSeed:false}});
  if (locked) applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(242),{world});
  return world;
}

test("all six grow sprays consume one item with exact growth and unchanged original state", () => {
  for (const [id, hours, worldWide] of [[228,1,false],[10672,1,false],[1778,24,false],[1062,720,false],[12600,720,true],[13574,24,true]]) {
    const world = fixture({ locked: worldWide }), inventory = new Map([[id,1]]), before = structuredClone(world.toJSON());
    const result = stageOwnedGrowSpray(world,inventory,itemLookup.byID.get(id),3,0,{nowMs:NOW});
    assert.equal(result.changed,true,`spray ${id}`);
    assert.equal(result.inventory.has(id),false);
    assert.equal(result.world.tileAt(3,0).extra.placedAtMs,NOW-hours*3_600_000);
    assert.equal(result.world.tileAt(4,0).extra.placedAtMs,worldWide?NOW-hours*3_600_000:NOW);
    assert.deepEqual(result.world.tileAt(5,0),world.tileAt(5,0));
    assert.equal(result.world.tileAt(3,0).extra.fruitCount,4);
    assert.equal(result.world.tileAt(3,0).extra.willSpawnSeed,true);
    assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(id),1);
    assert.equal(stageOwnedGrowSpray(result.world,result.inventory,itemLookup.byID.get(id),3,0,{nowMs:NOW}).reason,"item-not-owned");
  }
});

test("grow sprays reject empty inventory, mature trees, non-trees, nonowners and active Guardian without debit", () => {
  const world=fixture(), inventory=new Map([[228,2],[12600,1]]), before=structuredClone(world.toJSON());
  assert.equal(stageOwnedGrowSpray(world,new Map(),itemLookup.byID.get(228),3,0,{nowMs:NOW}).reason,"item-not-owned");
  assert.equal(stageOwnedGrowSpray(world,inventory,itemLookup.byID.get(228),5,0,{nowMs:NOW}).reason,"tree-already-mature");
  assert.equal(stageOwnedGrowSpray(world,inventory,itemLookup.byID.get(228),6,0,{nowMs:NOW}).reason,"grow-spray-needs-seed");
  assert.equal(stageOwnedGrowSpray(world,inventory,itemLookup.byID.get(12600),3,0,{nowMs:NOW}).reason,"world-spray-owner-required");
  assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(228),2);
  const locked=fixture({locked:true});
  assert.equal(stageOwnedGrowSpray(locked,inventory,itemLookup.byID.get(12600),3,0,{nowMs:NOW,playerUserID:2}).reason,"world-spray-owner-required");
  Object.assign(locked.tileAt(6,0),{fg:3616,flags:0x40});
  for(const id of [228,12600])assert.equal(stageOwnedGrowSpray(locked,inventory,itemLookup.byID.get(id),3,0,{nowMs:NOW}).reason,"consumables-blocked");
});

test("world spray consumes nothing when there are no growing trees", () => {
  const world=fixture({locked:true});for(const x of [3,4])world.tileAt(x,0).extra.placedAtMs=0;
  const inventory=new Map([[12600,1]]),before=structuredClone(world.toJSON());
  const result=stageOwnedGrowSpray(world,inventory,itemLookup.byID.get(12600),3,0,{nowMs:NOW});
  assert.equal(result.reason,"world-grow-spray-no-growing-trees");assert.equal(result.changed,false);assert.equal(result.inventory,undefined);
  assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(12600),1);
});

test("world spray cannot advance trees inside somebody else's area lock", () => {
  const world = fixture({ locked: true });
  assert.equal(applyBasicTileAction(world.tileAt(3, 1), itemLookup.byID.get(202), { world }).changed, true);
  world.tileAt(3, 1).extra.ownerUserID = 2;
  assert.equal(world.tileAt(3, 0).parent, 3 + world.width);
  const inventory = new Map([[12600, 1]]), before = structuredClone(world.toJSON());
  const result = stageOwnedGrowSpray(world, inventory, itemLookup.byID.get(12600), 4, 0, { nowMs: NOW, playerUserID: 1 });
  assert.equal(result.reason, "world-spray-area-access-required");
  assert.equal(result.changed, false);
  assert.deepEqual(world.toJSON(), before);
  assert.equal(inventory.get(12600), 1);
});

test("spray confirmation is bound to the current world and expires without accepting clock rollback", () => {
  const context={dialogName:WORLD_GROW_SPRAY_DIALOG,worldName:"SPRAYS",sprayItemID:12600,openedAt:NOW};
  assert.equal(validWorldGrowSprayConfirmation(context,"SPRAYS",NOW+59_999),true);
  for(const [value,name,time] of [[context,"OTHER",NOW],[context,"SPRAYS",NOW-1],[context,"SPRAYS",NOW+60_000],[{...context,sprayItemID:228},"SPRAYS",NOW],[null,"SPRAYS",NOW]])assert.equal(validWorldGrowSprayConfirmation(value,name,time),false);
});

test("failed spray journal preserves inventory and every tree until retry commits both", () => {
  const dir=mkdtempSync(join(tmpdir(),"growtopia-spray-"));
  try {
    const store=new LocalSandboxStore(dir,{itemLookup}),world=fixture({locked:true}),inventory=new Map([[13574,1]]);
    store.saveWorldAndPlayerState(world,{inventory});
    const result=stageOwnedGrowSpray(world,inventory,itemLookup.byID.get(13574),3,0,{nowMs:NOW});
    const blocked=store.transactionJournalPath()+".tmp";mkdirSync(blocked);
    assert.throws(()=>store.saveWorldAndPlayerState(result.world,{inventory:result.inventory}));
    assert.equal(store.loadWorld("SPRAYS").tileAt(3,0).extra.placedAtMs,NOW);assert.equal(store.loadPlayerState().inventory.get(13574),1);
    rmSync(blocked,{recursive:true});store.saveWorldAndPlayerState(result.world,{inventory:result.inventory});
    const reopened=new LocalSandboxStore(dir,{itemLookup});reopened.recoverPendingTransaction();
    assert.equal(reopened.loadWorld("SPRAYS").tileAt(3,0).extra.placedAtMs,NOW-86_400_000);assert.equal(reopened.loadPlayerState().inventory.has(13574),false);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
