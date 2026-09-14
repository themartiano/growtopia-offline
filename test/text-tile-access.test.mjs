import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { DOOR_ITEM_IDS, PORTAL_ITEM_IDS, SIGN_ITEM_IDS } from "../src/tile-extra.mjs";
import { PATH_MARKER_ITEM_IDS } from "../src/path-marker-extra.mjs";
import { buildDoorDialog, buildSignDialog, buildPathMarkerDialog } from "../src/interactive-tiles.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
const families=[
  {ids:[...DOOR_ITEM_IDS,...PORTAL_ITEM_IDS],build:buildDoorDialog,fields:{dialog_name:"door_edit",door_name:"Hello",door_target:':AWAY',door_id:"HOME",checkbox_locked:"0"}},
  {ids:[...SIGN_ITEM_IDS],build:buildSignDialog,fields:{dialog_name:"sign_edit",sign_text:"Hello"}},
  {ids:[...PATH_MARKER_ITEM_IDS],build:buildPathMarkerDialog,fields:{dialog_name:"path_marker_edit",marker_id:"HOME"}},
];
function fixture(id,role="owner",area=false) {
  const world=LocalWorld.create("TEXTACCESS",40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(id),{world});
  if(role!=="unlocked") {
    applyBasicTileAction(world.tileAt(20,0),itemLookup.byID.get(242),{world});
    let lock=world.tileAt(20,0);
    if(area) {
      lock.flags=0x80;
      applyBasicTileAction(world.tileAt(3,0),itemLookup.byID.get(202),{world});
      world.tileAt(2,0).parent=3;lock=world.tileAt(3,0);
    }
    lock.extra.ownerUserID=role==="owner"?1:2;
    lock.extra.accessIDs=role==="admin"?[1]:[];
    lock.flags=role==="public"?0x80:0;
  }
  return world;
}
const edit=(world,family,fields={})=>stageInteractiveDialogReturn(world,{...family.fields,tilex:"2",tiley:"0",buttonClicked:"OK",...fields},{itemLookup,inventory:new Map([[2,5]])});
test("all supported signs, doors, portals and markers apply owner/listed/public/unlocked access with area precedence",()=>{
  for(const family of families)for(const id of family.ids)for(const role of ["unlocked","owner","admin","public","private"])for(const area of [false,true]) {
    const world=fixture(id,role,area),before=structuredClone(world.toJSON()),result=edit(world,family);
    assert.equal(result.accepted,role!=="private",`${id} ${role} area=${area}`);
    if(role==="private")assert.equal(result.reason,"tile-edit-access-required");
    else {assert.equal(result.changed,true);assert.equal(result.inventory.get(2),5);}
    assert.deepEqual(world.toJSON(),before);
  }
});
test("private visitors can read sign text and door labels but cannot see editable fields or destination IDs",()=>{
  for(const family of families) {
    const world=fixture(family.ids[0],"private");
    Object.assign(world.tileAt(2,0).extra,{text:"PUBLIC NOTICE",label:"PUBLIC LABEL",destination:"SECRET:ROOM",id:"SECRETID"});
    const dialog=family.build(world.tileAt(2,0),2,0,"Example",{world});
    assert.match(dialog,/_view\|Close/);assert.ok(!dialog.includes("add_text_input"));assert.ok(!dialog.includes("add_checkbox"));
    assert.ok(!dialog.includes("SECRET"));
    if(family.fields.dialog_name==="sign_edit")assert.match(dialog,/PUBLIC NOTICE/);
    if(family.fields.dialog_name==="door_edit")assert.match(dialog,/PUBLIC LABEL/);
  }
});
test("Cancel and Close ignore changed fields, including native trailing separators",()=>{
  for(const family of families)for(const buttonClicked of ["Cancel","Cancel|","Close","Close||"]) {
    const world=fixture(family.ids[0]),before=structuredClone(world.toJSON());
    const result=edit(world,family,{buttonClicked});
    assert.equal(result.accepted,true);assert.equal(result.changed,false);assert.deepEqual(result.world.toJSON(),before);
  }
});
test("submissions recheck revoked lock access and do not change any field on denial",()=>{
  for(const family of families) {
    const world=fixture(family.ids[0],"admin");
    assert.match(family.build(world.tileAt(2,0),2,0,"Example",{world}),/add_text_input/);
    world.tileAt(20,0).extra.accessIDs=[];
    const before=structuredClone(world.toJSON()),result=edit(world,family);
    assert.equal(result.reason,"tile-edit-access-required");assert.deepEqual(world.toJSON(),before);
    world.tileAt(20,0).extra.ownerUserID=7;
    assert.equal(stageInteractiveDialogReturn(world,{...family.fields,tilex:"2",tiley:"0"},{itemLookup,playerUserID:7}).accepted,true);
  }
});
test("failed world saves leave live text/destinations intact and a retry persists the complete edit",()=>{
  for(const family of families) {
    const directory=mkdtempSync(join(tmpdir(),"growtopia-text-access-"));
    try {
      const store=new LocalSandboxStore(directory,{itemLookup}),world=fixture(family.ids[0]);store.saveWorld(world);
      const before=structuredClone(world.toJSON()),result=edit(world,family);
      const blocked=store.worldPath(world.name)+".tmp";mkdirSync(blocked);
      assert.throws(()=>store.saveWorld(result.world));rmSync(blocked,{recursive:true});
      assert.deepEqual(world.toJSON(),before);assert.deepEqual(new LocalSandboxStore(directory,{itemLookup}).loadWorld(world.name).toJSON(),before);
      store.saveWorld(result.world);assert.deepEqual(new LocalSandboxStore(directory,{itemLookup}).loadWorld(world.name).toJSON(),result.world.toJSON());
    }finally{rmSync(directory,{recursive:true,force:true});}
  }
});
