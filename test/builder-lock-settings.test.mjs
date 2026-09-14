import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { buildWorldLockDialog } from "../src/interactive-tiles.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { tileBuildPermission } from "../src/lock-permissions.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
function fixture() {
  const world=LocalWorld.create("BUILDER",40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(4994),{world});
  Object.assign(world.tileAt(3,0),{fg:2});
  return world;
}
const fields={dialog_name:"lock_edit",tilex:"2",tiley:"0",checkbox_public:"1",checkbox_ignore:"0",checkbox_buildonly:"1",checkbox_admins:"1",buttonClicked:"OK"};
test("Builder permissions cover every public, admin and action combination without limiting the owner",()=>{
  for(const isPublic of [false,true])for(const buildOnly of [false,true])for(const limitAdmins of [false,true]) {
    const world=fixture(),lock=world.tileAt(2,0);
    lock.flags=isPublic?0x80:0;Object.assign(lock.extra,{ownerUserID:2,accessIDs:[1],settings:(buildOnly?0x40:0)|(limitAdmins?0x80:0)});
    for(const playerUserID of [1,2,3])for(const operation of ["place","break"]) {
      const expected=playerUserID===2||(playerUserID===1&&!limitAdmins)||
        ((playerUserID===1||isPublic)&&buildOnly===(operation==="place"));
      assert.equal(tileBuildPermission(world,world.tileAt(3,0),{playerUserID,operation,item:itemLookup.byID.get(2)}).accepted,expected,
        JSON.stringify({isPublic,buildOnly,limitAdmins,playerUserID,operation}));
      assert.equal(tileBuildPermission(world,lock,{playerUserID,operation,item:itemLookup.byID.get(2)}).accepted,playerUserID===2);
    }
  }
});
test("Builder dialog saves both controls while retaining other settings, coverage and input state",()=>{
  const world=fixture();world.tileAt(2,0).extra.settings=0x11;
  const before=structuredClone(world.toJSON());
  const dialog=buildWorldLockDialog(world.tileAt(2,0),2,0);
  assert.match(dialog,/checkbox_buildonly\|Only allow building\|0/);
  assert.match(dialog,/checkbox_admins\|Admins are limited\|0/);
  const result=stageInteractiveDialogReturn(world,fields,{itemLookup});
  assert.equal(result.accepted,true);assert.equal(result.world.tileAt(2,0).extra.settings,0xd0);
  assert.equal(result.world.tileAt(2,0).flags,0x80);
  assert.deepEqual(result.world.tiles.map(t=>t.parent),world.tiles.map(t=>t.parent));
  assert.deepEqual(world.toJSON(),before);
  const reopened=buildWorldLockDialog(result.world.tileAt(2,0),2,0);
  assert.match(reopened,/checkbox_buildonly\|Only allow building\|1/);assert.match(reopened,/checkbox_admins\|Admins are limited\|1/);
  const reapplied=stageInteractiveDialogReturn(result.world,{...fields,buttonClicked:"lock_reapply",checkbox_buildonly:"0",checkbox_admins:"0",checkbox_ignore:"1"},{itemLookup});
  assert.equal(reapplied.world.tileAt(2,0).extra.settings,0x11);assert.deepEqual(reapplied.lockedTileIndices,[3]);
});
test("Builder edits reject invalid controls, cancellation and nonowners atomically; other locks ignore foreign fields",()=>{
  const world=fixture(),before=structuredClone(world.toJSON());
  for(const overrides of [{checkbox_buildonly:"invalid"},{checkbox_admins:"2"},{buttonClicked:"Cancel"}]) {
    assert.equal(stageInteractiveDialogReturn(world,{...fields,...overrides},{itemLookup}).accepted,false);
    assert.deepEqual(world.toJSON(),before);
  }
  world.tileAt(2,0).extra.ownerUserID=2;
  assert.equal(stageInteractiveDialogReturn(world,fields,{itemLookup}).reason,"lock-owner-required");
  assert.doesNotMatch(buildWorldLockDialog(world.tileAt(2,0),2,0),/checkbox_buildonly|checkbox_admins/);
  world.tileAt(2,0).fg=202;world.tileAt(2,0).extra.ownerUserID=1;world.tileAt(2,0).extra.settings=0x40;
  const other=stageInteractiveDialogReturn(world,{...fields,checkbox_buildonly:"0"},{itemLookup});
  assert.equal(other.world.tileAt(2,0).extra.settings,0x40);
  assert.doesNotMatch(buildWorldLockDialog(world.tileAt(2,0),2,0),/checkbox_buildonly|checkbox_admins/);
});
