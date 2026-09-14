import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import { validateAreaLockParents } from "../src/lock-behavior.mjs";
import { stageOwnedDoorMove } from "../src/door-mover.mjs";
import { buildWorldLockDialog } from "../src/interactive-tiles.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
const fields={dialog_name:"lock_edit",tilex:"2",tiley:"0",checkbox_public:"0",checkbox_ignore:"1",buttonClicked:"lock_reapply"};
function fixture(id=202) {
  const world=LocalWorld.create("IGNOREAIR",40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(id),{world});
  Object.assign(world.tileAt(3,0),{fg:2});Object.assign(world.tileAt(4,0),{bg:14});
  Object.assign(world.tileAt(5,0),{fg:2});Object.assign(world.tileAt(7,0),{fg:2});
  return world;
}
const stage=(world,options={})=>stageInteractiveDialogReturn(world,{...fields,...options},{itemLookup});
test("all area locks can ignore empty gaps while locking connected foreground and background",()=>{
  for(const id of [202,204,206,4994]) {
    const world=fixture(id),before=structuredClone(world.toJSON());
    world.tileAt(2,0).extra.settings=0xc0;before.tiles[2].extra.settings=0xc0;
    assert.match(buildWorldLockDialog(world.tileAt(2,0),2,0),/checkbox_ignore\|Ignore empty air\|0/);
    const result=stage(world);
    assert.equal(result.accepted,true);assert.equal(result.world.tileAt(2,0).extra.settings,0xc1);
    assert.deepEqual(result.lockedTileIndices,[3,4,5]);
    assert.equal(result.world.tileAt(7,0).parent,0);assert.equal(result.world.tileAt(2,1).parent,0);
    assert.deepEqual(world.toJSON(),before);
    assert.equal(sanitizeBasicWorld(result.world,itemLookup),0);
    const normal=stage(result.world,{checkbox_ignore:"0"});
    assert.equal(normal.world.tileAt(2,0).extra.settings,0xc0);
    assert.equal(normal.lockedTileIndices.length,id===202?10:id===204?48:200);
  }
});
test("Save changes the setting without reapplying; saved gaps and broken bridges survive sanitizing",()=>{
  const world=fixture(),parents=world.tiles.map(t=>t.parent);
  const saved=stage(world,{buttonClicked:"OK"});
  assert.equal(saved.changed,true);assert.deepEqual(saved.world.tiles.map(t=>t.parent),parents);
  assert.equal(sanitizeBasicWorld(saved.world,itemLookup),0);
  assert.deepEqual(saved.world.tiles.map(t=>t.parent),parents);
  const applied=stage(saved.world);applied.world.tileAt(4,0).bg=0;
  assert.equal(sanitizeBasicWorld(applied.world,itemLookup),0);
  assert.equal(applied.world.tileAt(5,0).parent,2);
  assert.equal(applied.world.tileAt(4,0).parent,2);
  assert.deepEqual(stage(applied.world).lockedTileIndices,[3]);
  const empty=fixture();empty.tileAt(3,0).fg=0;
  assert.deepEqual(stage(empty).lockedTileIndices,[]);
});
test("lock settings reject cancellation, invalid fields and nonowners without partial changes",()=>{
  const world=fixture(),before=structuredClone(world.toJSON());
  for(const options of [{buttonClicked:"Cancel"},{buttonClicked:"Close"},{checkbox_ignore:"bad"},{checkbox_public:"bad"}]) {
    const result=stage(world,options);assert.equal(result.accepted,false);assert.deepEqual(world.toJSON(),before);
  }
  world.tileAt(2,0).extra.ownerUserID=2;
  assert.equal(stage(world).reason,"lock-owner-required");
  assert.doesNotMatch(buildWorldLockDialog(world.tileAt(2,0),2,0),/checkbox_ignore/);
});
test("saved-parent validation removes invalid references without filling or moving valid boundaries",()=>{
  const world=fixture();world.tileAt(10,0).parent=9000;world.tileAt(11,0).parent=3;
  world.tileAt(2,0).parent=2;world.tileAt(15,0).fg=8;world.tileAt(15,0).parent=2;
  const before=world.tiles.map(t=>t.parent),result=validateAreaLockParents(world);
  for(const i of [2,10,11,15])assert.ok(result.changedTileIndices.includes(i));
  for(const [i,tile] of world.tiles.entries())if(!result.changedTileIndices.includes(i))assert.equal(tile.parent,before[i]);
});
test("ignore-air setting and coverage persist together after retrying a failed world save",()=>{
  const directory=mkdtempSync(join(tmpdir(),"growtopia-ignore-air-"));
  try {
    const store=new LocalSandboxStore(directory,{itemLookup}),world=fixture();store.saveWorld(world);
    const result=stage(world),blocked=store.worldPath(world.name)+".tmp";mkdirSync(blocked);
    assert.throws(()=>store.saveWorld(result.world));rmSync(blocked,{recursive:true});
    assert.deepEqual(new LocalSandboxStore(directory,{itemLookup}).loadWorld(world.name).toJSON(),world.toJSON());
    store.saveWorld(result.world);
    const restored=new LocalSandboxStore(directory,{itemLookup}).loadWorld(world.name);
    assert.equal(sanitizeBasicWorld(restored,itemLookup),0);assert.deepEqual(restored.toJSON(),result.world.toJSON());
  } finally {rmSync(directory,{recursive:true,force:true});}
});

test("moving the entrance does not reapply unrelated ignore-air coverage",()=>{
  const world=stage(fixture()).world;
  world.tileAt(4,0).bg=0;
  applyBasicTileAction(world.tileAt(20,0),itemLookup.byID.get(242),{world});
  const parents=world.tiles.map(tile=>tile.parent);
  const result=stageOwnedDoorMove(world,new Map([[1404,1]]),itemLookup.byID.get(1404),10,2,{itemLookup});
  assert.equal(result.accepted,true);
  assert.deepEqual(result.world.tiles.map(tile=>tile.parent),parents);
  assert.equal(result.world.tileAt(5,0).parent,2);
});
