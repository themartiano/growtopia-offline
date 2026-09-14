import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { stageOwnedTileFinish } from "../src/owned-tile-finishes.mjs";
import { sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const brush = { equippedHandItem: itemLookup.byID.get(3494) };
const finish = (world, inventory, id, options = brush) => stageOwnedTileFinish(world, inventory, itemLookup.byID.get(id), 3, 0, options);
function fixture(fg = 2, bg = 14, flags = 0) {
  const world = LocalWorld.create("FINISHES", 40, 24, { itemLookup });
  Object.assign(world.tileAt(3,0), { fg, bg, flags });
  return world;
}

test("each paint and varnish consumes its last bucket without consuming the brush or changing input state", () => {
  for (const id of [3478,3480,3482,3484,3486,3488,3490,3492]) {
    const world = fixture(2,14,id === 3492 ? 0xe800 : 0x800);
    const inventory = new Map([[id,1],[3494,1]]), before = structuredClone(world.toJSON());
    const result = finish(world,inventory,id);
    assert.equal(result.changed,true);assert.equal(result.consumedAmount,1);
    assert.equal(result.inventory.has(id),false);assert.equal(result.inventory.get(3494),1);
    assert.equal(result.world.tileAt(3,0).flags & 0x800,0x800);
    assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(id),1);
    assert.equal(finish(result.world,result.inventory,id).reason,"item-not-owned");
  }
});

test("glue consumes on application to blocks, background and empty space; removal requires but preserves a bottle", () => {
  for (const [fg,bg] of [[2,14],[0,14],[0,0]]) {
    const world = fixture(fg,bg), inventory = new Map([[1866,2]]);
    const applied = finish(world,inventory,1866);
    assert.equal(applied.world.tileAt(3,0).flags,0x800);assert.equal(applied.inventory.get(1866),1);
    assert.equal(sanitizeBasicWorld(applied.world,itemLookup),0);
    assert.equal(finish(applied.world,new Map(),1866).reason,"item-not-owned");
    const removed = finish(applied.world,applied.inventory,1866);
    assert.equal(removed.world.tileAt(3,0).flags,0);assert.equal(removed.inventory.get(1866),1);
    assert.equal(removed.consumedAmount,0);
    const reapplied = finish(removed.world,removed.inventory,1866);
    assert.equal(reapplied.inventory.has(1866),false);
    assert.equal(finish(reapplied.world,reapplied.inventory,1866).reason,"item-not-owned");
  }
});

test("invalid finish targets, missing brush, no-op paint and Guardian consume nothing", () => {
  for (const [world,id,options,reason] of [
    [fixture(),3478,{},"paintbrush-required"],
    [fixture(0,0),3478,brush,"finish-needs-block"],
    [fixture(3,0),1866,brush,"glue-needs-foreground"],
    [fixture(2,0,0x2000),3478,brush,"block-painted"],
    [fixture(),3492,brush,"paint-removed"],
  ]) {
    const inventory = new Map([[id,1]]), before = structuredClone(world.toJSON());
    const result = finish(world,inventory,id,options);
    assert.equal(result.changed,false);assert.equal(result.reason,reason);
    assert.equal(result.inventory,undefined);assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(id),1);
  }
  const world = fixture();Object.assign(world.tileAt(6,0),{fg:3616,flags:0x40});
  for (const id of [1866,3478,3492]) assert.equal(finish(world,new Map([[id,1]]),id).reason,"consumables-blocked");
});

test("failed finish journal leaves tile and inventory unchanged; retry and restart preserve empty-space glue and debit", () => {
  const directory = mkdtempSync(join(tmpdir(),"growtopia-owned-finish-"));
  try {
    const store = new LocalSandboxStore(directory,{itemLookup}), world = fixture(0,0), inventory = new Map([[1866,1]]);
    store.saveWorldAndPlayerState(world,{inventory});
    const result = finish(world,inventory,1866), blocked = store.transactionJournalPath()+".tmp";
    mkdirSync(blocked);assert.throws(()=>store.saveWorldAndPlayerState(result.world,{inventory:result.inventory}));
    assert.equal(store.loadWorld("FINISHES").tileAt(3,0).flags,0);assert.equal(store.loadPlayerState().inventory.get(1866),1);
    rmSync(blocked,{recursive:true});store.saveWorldAndPlayerState(result.world,{inventory:result.inventory});
    const reopened = new LocalSandboxStore(directory,{itemLookup});reopened.recoverPendingTransaction();
    const restored = reopened.loadWorld("FINISHES");
    assert.equal(sanitizeBasicWorld(restored,itemLookup),0);assert.equal(restored.tileAt(3,0).flags,0x800);
    assert.equal(reopened.loadPlayerState().inventory.has(1866),false);
  } finally { rmSync(directory,{recursive:true,force:true}); }
});

test("all finishes respect private, public and listed lock access with area precedence", () => {
  for (const id of [1866,3478,3480,3482,3484,3486,3488,3490,3492]) {
    for (const mode of ["private","owner","listed","public"]) {
      const world=fixture(2,14,id===3492?0xe000:0),inventory=new Map([[id,1]]);
      Object.assign(world.tileAt(8,0),{fg:242,flags:mode==="public"?0x80:0,
        extra:{ownerUserID:mode==="owner"?1:2,accessIDs:mode==="listed"?[1,-120]:[-120]}});
      const before=structuredClone(world.toJSON()),result=finish(world,inventory,id);
      assert.equal(result.changed,mode!=="private",`${id}: ${mode}`);
      assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(id),1);
      if(mode==="private") {assert.equal(result.reason,"finish-access-required");assert.equal(result.inventory,undefined);}
      Object.assign(world.tileAt(10,0),{fg:202,flags:0,extra:{ownerUserID:3,accessIDs:[]}});
      world.tileAt(3,0).parent=10;
      assert.equal(finish(world,inventory,id).reason,"finish-access-required");
      world.tileAt(10,0).extra.accessIDs=[1];
      assert.equal(finish(world,inventory,id).changed,true);
    }
  }
});

test("removing glue also requires access; public blocks do not bypass finish permissions",()=>{
  const world=fixture(2,14,0x800),inventory=new Map([[1866,1]]);
  Object.assign(world.tileAt(8,0),{fg:242,extra:{ownerUserID:2,accessIDs:[]}});
  assert.equal(finish(world,inventory,1866).reason,"finish-access-required");
  world.tileAt(8,0).extra.accessIDs=[1];
  const removed=finish(world,inventory,1866);
  assert.equal(removed.changed,true);assert.equal(removed.inventory.get(1866),1);
  world.tileAt(8,0).extra.accessIDs=[];
  world.tileAt(3,0).fg=[...itemLookup.byID.values()].find(item=>item.flags&0x1000&&item.type===17).id;
  assert.equal(finish(world,new Map([[3478,1]]),3478).reason,"finish-access-required");
});
