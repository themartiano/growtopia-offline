import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { PASSWORD_DOOR_ITEM_IDS, serializeKnownTileExtra, normalizeDoorPassword } from "../src/tile-extra.mjs";
import { buildDoorDialog, resolveDoorActivation } from "../src/interactive-tiles.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { buildPasswordDoorDialog, passwordDoorSnapshot, validatePasswordDoorReply } from "../src/password-doors.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
const longPassword="A123456789B123456789C123";
function fixture(id=762,password="SWORD123") {
  const world=LocalWorld.create("PASSWORDS",40,24,{itemLookup});
  applyBasicTileAction(world.tileAt(2,0),itemLookup.byID.get(id),{world});
  Object.assign(world.tileAt(2,0).extra,{label:"Guarded",id:password,destination:":LAND"});
  applyBasicTileAction(world.tileAt(4,0),itemLookup.byID.get(12),{world});world.tileAt(4,0).extra.id="LAND";
  return world;
}
const reply={dialog_name:"password_reply",tilex:"2|",tiley:"0|",password:"sword123",buttonClicked:"OK"};
const context=world=>({worldName:world.name,dialogName:"password_reply",x:2,y:0,passwordSnapshot:passwordDoorSnapshot(world.tileAt(2,0))});
const edit=(world,password)=>stageInteractiveDialogReturn(world,{dialog_name:"door_edit",tilex:"2",tiley:"0",door_name:"Guarded",door_target:":LAND",door_id:password,checkbox_locked:"1",buttonClicked:"OK"},{itemLookup});
test("both password door families prompt instead of traveling, keep passwords private, and compare case-insensitively",()=>{
  for(const id of PASSWORD_DOOR_ITEM_IDS) {
    const world=fixture(id),before=structuredClone(world.toJSON());
    assert.deepEqual(resolveDoorActivation(world,2,0),{kind:"password",x:2,y:0});
    const dialog=buildPasswordDoorDialog(world.tileAt(2,0),2,0);
    assert.match(dialog,/password_reply\|Cancel\|OK/);assert.match(dialog,/add_text_input\|password\|Password\|\|24/);
    assert.ok(!dialog.includes("SWORD123"));assert.ok(!dialog.includes(":LAND"));
    const editor=buildDoorDialog(world.tileAt(2,0),2,0,"Door",{world});assert.match(editor,/door_id\|Password\|SWORD123\|23/);
    for(const password of ["sword123","SwOrD123","SWORD123|"]) {
      const result=resolveDoorActivation(world,2,0,null,{password});assert.equal(result.kind,"teleport");assert.equal(result.x,4);
    }
    for(const password of ["wrong",""," SWORD123","SWORD123 ","SWORD123|injection","`2SWORD123","ſWORD123",123])assert.equal(resolveDoorActivation(world,2,0,null,{password}).reason,"wrong-password");
    assert.deepEqual(world.toJSON(),before);
    assert.ok(!serializeKnownTileExtra(id,world.tileAt(2,0).extra).includes(Buffer.from("SWORD123")));
  }
});
test("password settings accept 24 alphanumeric bytes, preserve longer values through world reload, and allow shared passwords",()=>{
  assert.equal(longPassword.length,24);
  for(const id of PASSWORD_DOOR_ITEM_IDS) {
    const world=fixture(id),result=edit(world,longPassword.toLowerCase());assert.equal(result.accepted,true);
    assert.equal(result.world.tileAt(2,0).extra.id,longPassword);
    const clone=LocalWorld.fromJSON(result.world.toJSON(),{itemLookup});assert.equal(clone.tileAt(2,0).extra.id,longPassword);
    assert.match(buildDoorDialog(clone.tileAt(2,0),2,0),new RegExp(longPassword));
    assert.equal(resolveDoorActivation(clone,2,0,null,{password:longPassword.toLowerCase()}).kind,"teleport");
    assert.equal(edit(world,longPassword+"X").reason,"invalid-door-fields");
    applyBasicTileAction(world.tileAt(3,0),itemLookup.byID.get(id),{world});world.tileAt(3,0).extra.id="SHARED";
    assert.equal(edit(world,"SHARED").accepted,true);
  }
  assert.equal(edit(fixture(12),longPassword).reason,"invalid-door-fields");
  for(const password of ["hello world","hello|world","hello\nworld","abc!", "é"])assert.equal(normalizeDoorPassword(password),null);
});
test("empty/unset passwords, empty destinations and source access are checked before any travel or world load",()=>{
  const world=fixture();world.tileAt(2,0).extra.destination="OTHER:LAND";
  const neverLoad=()=>assert.fail("password check must precede world loading");
  assert.equal(resolveDoorActivation(world,2,0,neverLoad).kind,"password");
  assert.equal(resolveDoorActivation(world,2,0,neverLoad,{password:"bad"}).reason,"wrong-password");
  world.tileAt(2,0).extra.id="";assert.equal(resolveDoorActivation(world,2,0,neverLoad).reason,"password-not-set");
  world.tileAt(2,0).extra.id="SWORD123";world.tileAt(2,0).extra.destination="";
  assert.equal(resolveDoorActivation(world,2,0,neverLoad,{password:"sword123"}).reason,"password-empty-destination");
  world.tileAt(2,0).extra.destination="EXIT";assert.equal(resolveDoorActivation(world,2,0,null,{password:"sword123"}).kind,"exit");
  applyBasicTileAction(world.tileAt(20,0),itemLookup.byID.get(242),{world});world.tileAt(20,0).extra.ownerUserID=2;world.tileAt(2,0).extra.flags=8;
  assert.equal(resolveDoorActivation(world,2,0,null,{password:"SWORD123"}).reason,"door-locked");
  world.tileAt(20,0).extra.accessIDs=[1];assert.equal(resolveDoorActivation(world,2,0).kind,"password");
  world.tileAt(20,0).extra.accessIDs=[];assert.equal(resolveDoorActivation(world,2,0,null,{password:"SWORD123"}).reason,"door-locked");
});
test("reply binding rejects changed passwords/targets/types/worlds/coordinates and cancellation changes nothing",()=>{
  const world=fixture(),bound=context(world),options={playerX:64,playerY:0};
  assert.equal(validatePasswordDoorReply(world,reply,bound,options).accepted,true);
  for(const fields of [{tilex:"3"},{tilex:"2|inject"},{tiley:"-1"},{dialog_name:"door_edit"}])assert.equal(validatePasswordDoorReply(world,{...reply,...fields},bound,options).reason,"password-prompt-expired");
  for(const change of [tile=>tile.extra.id="CHANGED",tile=>tile.extra.destination="EXIT",tile=>tile.fg=4190,tile=>tile.fg=0]) {
    const copy=LocalWorld.fromJSON(world.toJSON(),{itemLookup});change(copy.tileAt(2,0));assert.equal(validatePasswordDoorReply(copy,reply,bound,options).reason,"password-prompt-expired");
  }
  assert.equal(validatePasswordDoorReply(world,reply,{...bound,worldName:"OTHER"},options).reason,"password-prompt-expired");
  for(const buttonClicked of ["Cancel","Cancel|","Close"])assert.equal(validatePasswordDoorReply(world,{...reply,buttonClicked},bound,options).cancelled,true);
});
test("password reply reach matches truncated tile-origin distance and rejects invalid or distant positions",()=>{
  const world=fixture(),bound=context(world);
  for(const [playerX,playerY] of [[64,0],[0,0],[128,64],[159,95]])assert.equal(validatePasswordDoorReply(world,reply,bound,{playerX,playerY}).accepted,true);
  for(const [playerX,playerY] of [[160,0],[64,96],[-1,0],[NaN,0],[Infinity,0],[1280,0]])assert.equal(validatePasswordDoorReply(world,reply,bound,{playerX,playerY}).reason,"password-too-far");
});
test("failed password saves preserve the previous door and retry persists the complete new settings",()=>{
  for(const id of PASSWORD_DOOR_ITEM_IDS) {
    const directory=mkdtempSync(join(tmpdir(),"growtopia-password-door-"));
    try {
      const store=new LocalSandboxStore(directory,{itemLookup}),world=fixture(id);store.saveWorldAndPlayerState(world,{inventory:new Map([[2,5]]),gems:321});
      const player=store.loadPlayerState(),before=structuredClone(world.toJSON()),result=edit(world,longPassword);
      const blocked=store.worldPath(world.name)+".tmp";mkdirSync(blocked);assert.throws(()=>store.saveWorld(result.world));rmSync(blocked,{recursive:true});
      assert.deepEqual(store.loadWorld(world.name).toJSON(),before);assert.deepEqual(world.toJSON(),before);
      store.saveWorld(result.world);const reopened=new LocalSandboxStore(directory,{itemLookup});
      assert.equal(reopened.loadWorld(world.name).tileAt(2,0).extra.id,longPassword);assert.deepEqual(reopened.loadPlayerState(),player);
    }finally{rmSync(directory,{recursive:true,force:true});}
  }
});
