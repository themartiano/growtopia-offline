import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { stageWorldUnaccess, removeOwnLockAccess } from "../src/lock-access.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { buildWorldLockDialog } from "../src/interactive-tiles.mjs";
import { LOCK_ITEM_IDS } from "../src/tile-extra.mjs";
import { tileBuildPermission } from "../src/lock-permissions.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
function fixture() {
  const world=LocalWorld.create("UNACCESS",40,24,{itemLookup});
  for(const [x,id,owner] of [[2,242,2],[20,202,3],[30,202,1]]) {
    applyBasicTileAction(world.tileAt(x,0),itemLookup.byID.get(id),{world});
    Object.assign(world.tileAt(x,0).extra,{ownerUserID:owner,accessIDs:owner===1?[7,-120]:[1,7,-120]});
  }
  return world;
}
const fields={dialog_name:"lock_view",tilex:"2",tiley:"0",buttonClicked:"lock_remove_access"};
test("unaccess removes self from all foreign locks, preserves ownership, other entries and input state",()=>{
  const world=fixture(),before=structuredClone(world.toJSON());
  const result=stageWorldUnaccess(world);
  assert.deepEqual(result.affectedTileIndices,[2,20]);
  const expected=structuredClone(before);for(const i of [2,20])expected.tiles[i].extra.accessIDs=[7,-120];
  assert.deepEqual(result.world.toJSON(),expected);assert.deepEqual(world.toJSON(),before);
  assert.equal(tileBuildPermission(result.world,result.world.tileAt(10,0)).accepted,false);
  assert.equal(tileBuildPermission(result.world,result.world.tileAt(21,0)).accepted,false);
  assert.equal(stageWorldUnaccess(result.world).changed,false);
  for(const playerUserID of [0,-120,NaN,1.5])assert.equal(stageWorldUnaccess(world,{playerUserID}).accepted,false);
});
test("lock dialog removes only self from the selected lock and ignores forged identities/settings",()=>{
  const world=fixture();
  assert.match(buildWorldLockDialog(world.tileAt(2,0),2,0),/add_button\|lock_remove_access\|/);
  const result=stageInteractiveDialogReturn(world,{...fields,userID:"7",ownerUserID:"1",checkbox_public:"1"},{itemLookup});
  assert.equal(result.accepted,true);assert.deepEqual(result.world.tileAt(2,0).extra.accessIDs,[7,-120]);
  assert.deepEqual(result.world.tileAt(20,0),world.tileAt(20,0));assert.equal(result.world.tileAt(2,0).flags,0);
  assert.equal(stageInteractiveDialogReturn(result.world,fields,{itemLookup}).reason,"lock-access-not-listed");
  assert.doesNotMatch(buildWorldLockDialog(result.world.tileAt(2,0),2,0),/lock_remove_access/);
  assert.doesNotMatch(buildWorldLockDialog(world.tileAt(30,0),30,0),/lock_remove_access/);
  for(const buttonClicked of [undefined,"Close","Cancel","lock_reapply"])
    assert.equal(stageInteractiveDialogReturn(world,{...fields,buttonClicked},{itemLookup}).changed,false);
  assert.equal(stageInteractiveDialogReturn(world,{...fields,tilex:"30"},{itemLookup}).reason,"lock-owner-retained");
  assert.equal(stageInteractiveDialogReturn(world,{...fields,tilex:"10"},{itemLookup}).reason,"lock-gone");
  assert.equal(removeOwnLockAccess(world.tileAt(2,0),-120).changed,false);
});
test("failed world save preserves access and retry durably applies every removal without changing player state",()=>{
  const directory=mkdtempSync(join(tmpdir(),"growtopia-unaccess-"));
  try {
    const store=new LocalSandboxStore(directory,{itemLookup}),world=fixture();
    store.saveWorldAndPlayerState(world,{inventory:new Map([[242,1]]),gems:123});
    const player=store.loadPlayerState(),before=structuredClone(world.toJSON()),result=stageWorldUnaccess(world);
    const blocked=store.worldPath(world.name)+".tmp";mkdirSync(blocked);
    assert.throws(()=>store.saveWorld(result.world));
    assert.deepEqual(world.toJSON(),before);
    assert.deepEqual(new LocalSandboxStore(directory,{itemLookup}).loadWorld(world.name).toJSON(),before);
    rmSync(blocked,{recursive:true});store.saveWorld(result.world);
    const reopened=new LocalSandboxStore(directory,{itemLookup});
    assert.deepEqual(reopened.loadWorld(world.name).toJSON(),result.world.toJSON());
    assert.deepEqual(reopened.loadPlayerState(),player);
  } finally {rmSync(directory,{recursive:true,force:true});}
});

test("self-removal applies to every supported lock and retains public building",()=>{
  for(const id of LOCK_ITEM_IDS) {
    const world=fixture(),tile=world.tileAt(2,0);tile.fg=id;tile.flags=0x80;
    if(id===4994)tile.extra.settings=0x40;
    const before=structuredClone(tile);
    assert.match(buildWorldLockDialog(tile,2,0),/lock_remove_access/);
    assert.equal(removeOwnLockAccess(tile).changed,true);
    before.extra.accessIDs=[7,-120];assert.deepEqual(tile,before);
    // Target the affected area explicitly for area-lock families.
    world.tileAt(10,0).parent=2;
    assert.equal(tileBuildPermission(world,world.tileAt(10,0)).accepted,true);
  }
});
