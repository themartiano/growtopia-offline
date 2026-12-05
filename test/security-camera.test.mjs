import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld, localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { stageOwnedPlacement } from '../src/owned-placement.mjs';
import { stageOrdinaryFistBreak } from '../src/loot-transactions.mjs';
import { SECURITY_CAMERA_IDS, CAMERA_SETTING_KEYS, MAX_CAMERA_LOG_ENTRIES, sanitizeCameraExtra, cameraSettingsSnapshot } from '../src/security-camera-extra.mjs';
import { recordCameraEvent, mayReadCamera, buildCameraDialog, applyCameraSettings } from '../src/security-camera.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const actor=(userID=1)=>({userID,displayName:`User${userID}`});
function fixture(){const w=LocalWorld.create('CAMERAS',40,24,{itemLookup});applyBasicTileAction(w.tileAt(30,0),itemLookup.byID.get(242),{world:w});for(const [i,id] of [...SECURITY_CAMERA_IDS].entries())applyBasicTileAction(w.tileAt(3+i,2),itemLookup.byID.get(id),{world:w});return w;}
const settings=(extra={})=>({buttonClicked:'Save',camera_clear:'0',...Object.fromEntries(CAMERA_SETTING_KEYS.map(key=>['camera_'+key,key.startsWith('hide')?'0':'1'])),...extra});

test('all three cameras have native extra7/subtype8, facing, recovery hardness, and private logs',()=>{
 const w=fixture();for(const [i,id] of [...SECURITY_CAMERA_IDS].entries()){
  const x=3+i,tile=w.tileAt(x,2),bytes=w.serializeTile(x,2);assert.equal(bytes.length,16);assert.equal(bytes.readUInt16LE(0),id);assert.equal(bytes.subarray(6).toString('hex'),'01000700000000000008');
  assert.equal(localRequiredBreakHits(itemLookup.byID.get(id)),12);assert.equal(localRequiredBreakHits(itemLookup.byID.get(id),{blockDamage:2}),9);
  tile.flags=32|1024;tile.parent=1;assert.equal(w.serializeTile(x,2).readUInt16LE(6),0x423);tile.parent=0;
 }
 const before=w.serialize();assert.equal(recordCameraEvent(w,'enter',actor(2),{},1234),3);assert.deepEqual(w.serialize(),before);assert.equal(sanitizeBasicWorld(w,itemLookup),0);
 assert.deepEqual(LocalWorld.fromJSON(w.toJSON(),{itemLookup}).toJSON(),w.toJSON());
});
test('eight-camera limit is shared across the family and rejected placement retains inventory',()=>{
 const w=fixture(),inventory=new Map([...SECURITY_CAMERA_IDS].map(id=>[id,10]));
 for(let i=0;i<5;i++)assert.equal(applyBasicTileAction(w.tileAt(i,4),itemLookup.byID.get([...SECURITY_CAMERA_IDS][i%3]),{world:w}).changed,true);
 const before=w.toJSON();for(const id of SECURITY_CAMERA_IDS)assert.equal(stageOwnedPlacement(w,inventory,itemLookup.byID.get(id),10,2).reason,'camera-world-full');assert.deepEqual(w.toJSON(),before);assert.equal(inventory.get(1436),10);
 const recovered=stageOrdinaryFistBreak(w,3,2,itemLookup.byID.get(18),itemLookup,{inventory});assert.equal(recovered.changed,true);assert.equal(recovered.inventory.get(1436),11);
 assert.equal(stageOwnedPlacement(recovered.afterWorld,recovered.inventory,itemLookup.byID.get(1436),10,2).changed,true);
 inventory.set(1436,200);assert.equal(stageOrdinaryFistBreak(w,3,2,itemLookup.byID.get(18),itemLookup,{inventory}).changed,false);assert.deepEqual(w.toJSON(),before);
});
test('camera reads/settings require direct lock access; public and foreign area ownership do not leak logs',()=>{
 const w=fixture(),t=w.tileAt(3,2),lock=w.tileAt(30,0);lock.flags|=128;lock.extra.accessIDs=[2];recordCameraEvent(w,'enter',actor(4),{},1234);
 for(const id of [1,2])assert.equal(mayReadCamera(w,t,id),true);for(const id of [0,3])assert.equal(mayReadCamera(w,t,id),false);
 const dialog=buildCameraDialog(w,3,2,{playerUserID:3});assert.match(dialog,/camera_view/);assert.doesNotMatch(dialog,/User4|camera_enter|1234/);
 assert.equal(applyCameraSettings(w,3,2,settings({camera_clear:'1'}),{playerUserID:3}).accepted,false);
 applyBasicTileAction(w.tileAt(6,2),itemLookup.byID.get(202),{world:w,playerUserID:3});t.parent=86;
 assert.equal(mayReadCamera(w,t,1),false);assert.equal(mayReadCamera(w,t,2),false);assert.equal(mayReadCamera(w,t,3),true);
});
test('camera settings filter each event and owner/admin/visitor independently per camera',()=>{
 const w=fixture();w.tileAt(30,0).extra.accessIDs=[2];
 applyCameraSettings(w,3,2,settings({camera_hideOwner:'1',camera_hideAdmins:'1'}));
 applyCameraSettings(w,4,2,settings({camera_hideVisitors:'1',camera_exit:'0'}));
 for(const userID of [1,2,3])for(const event of ['enter','exit','pickup','drop','purchase'])recordCameraEvent(w,event,actor(userID),{itemID:4,count:2,cost:3},1000);
 assert.equal(w.tileAt(3,2).extra.entries.length,5);assert.ok(w.tileAt(3,2).extra.entries.every(e=>e.role==='visitor'));
 assert.equal(w.tileAt(4,2).extra.entries.length,8);assert.ok(w.tileAt(4,2).extra.entries.every(e=>e.role!=='visitor'&&e.event!=='exit'));
 assert.equal(w.tileAt(5,2).extra.entries.length,15);
 w.tileAt(30,0).flags|=128;recordCameraEvent(w,'enter',actor(4),{},1001);assert.equal(w.tileAt(3,2).extra.entries.at(-1).role,'visitor');
});
test('settings cancel/invalid input conserve history; activity does not expire editor; changes and replacements do',()=>{
 const w=fixture(),t=w.tileAt(3,2),snapshot=cameraSettingsSnapshot(t);recordCameraEvent(w,'drop',actor(),{itemID:4,count:3},1234);assert.equal(cameraSettingsSnapshot(t),snapshot);
 const before=w.toJSON();for(const fields of [settings({camera_enter:'2'}),{},settings({camera_clear:'NaN'})])assert.equal(applyCameraSettings(w,3,2,fields).accepted,false);
 assert.equal(applyCameraSettings(w,3,2,settings({buttonClicked:'Cancel',camera_clear:'1'})).changed,false);assert.deepEqual(w.toJSON(),before);
 applyCameraSettings(w,3,2,settings({camera_clear:'1',camera_enter:'0'}));assert.equal(t.extra.entries.length,0);assert.notEqual(cameraSettingsSnapshot(t),snapshot);
 const previous=t.extra.instanceID;applyBasicTileAction(t,itemLookup.byID.get(1436),{world:w});assert.notEqual(t.extra.instanceID,previous);
});
test('bounded chronological history, native icons, pagination, safe text and purchase cost survive reload',()=>{
 const w=fixture();for(let i=0;i<MAX_CAMERA_LOG_ENTRIES+2;i++)recordCameraEvent(w,'purchase',{userID:2,displayName:'Bob|\n`4'},{itemID:4,count:3,cost:6},1000+i);
 const extra=w.tileAt(3,2).extra;assert.equal(extra.entries.length,MAX_CAMERA_LOG_ENTRIES);assert.equal(extra.entries[0].atMs,1002);
 const dialog=buildCameraDialog(w,3,2);assert.match(dialog,/bought 3 Lava for 6 World Locks/);assert.match(dialog,/left\|13812\|/);assert.match(dialog,/page 1\/50/);assert.match(dialog,/camera_older/);assert.doesNotMatch(dialog,/Bob\|/);
 const last=buildCameraDialog(w,3,2,{page:99});assert.match(last,/page 50\/50/);assert.doesNotMatch(last,/camera_older/);assert.match(last,/camera_newer/);
 assert.deepEqual(LocalWorld.fromJSON(w.toJSON(),{itemLookup}).tileAt(3,2).extra,extra);
});
test('malformed events cannot poison camera saves or timestamps',()=>{
 const w=fixture(),before=w.toJSON();for(const [event,userID,details,now] of [['trade',1,{},1],['enter',0,{},1],['pickup',1,{itemID:4,count:0},1],['purchase',1,{itemID:4,count:1,cost:-1},1],['enter',1,{},Infinity]])assert.equal(recordCameraEvent(w,event,actor(userID),details,now),0);
 assert.deepEqual(w.toJSON(),before);assert.equal(sanitizeCameraExtra({entries:[{event:'enter',userID:1,atMs:1,role:'owner',name:'Good'},{event:'enter',userID:1,atMs:1e20,role:'owner'}]}).entries.length,1);
});
test('planner restores five cameras from untouched televisions and keeps later recordings', PLANNER_PRESETS,()=>{
 const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));let count=0;
 for(const preset of presets){const {world,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup});assert.equal(report.substitutions.some(r=>r.originalID===1436),false);
  const desired=world.toJSON(),saved=structuredClone(desired),rows=[];
  desired.tiles.forEach((tile,i)=>{if(tile.fg===1436){count++;saved.tiles[i].fg=1448;delete saved.tiles[i].extra;rows.push({x:i%world.width,y:Math.floor(i/world.width),layer:'fg',originalID:1436,replacementID:1448});}});
  const plan=planPlannerRestoration(saved,desired,rows);assert.equal(plan.restored.length,rows.length);assert.deepEqual(plan.after,desired);
  if(rows.length){recordCameraEvent(world,'enter',actor(),{},1);assert.equal(planPlannerRestoration(world.toJSON(),desired,rows).restored.length,0);saved.tiles[rows[0].x+rows[0].y*world.width].flags^=32;assert.equal(planPlannerRestoration(saved,desired,rows).skipped.length,1);}
 }assert.equal(count,5);
});
const exe=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned native type50 creates extra7/subtype8 and serializes three short strings then the subtype',{skip:!existsSync(exe)},()=>{
 const binary=readFileSync(exe);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');let arm;
 for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
 assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+48*2),0xaa3ea4);assert.equal(0xaa01f8+4*arm.readUInt16LE(0x12be340+6*2),0xaa0244);
 for(const [offset,hex] of [[0xaa3ea4,'e8008152'],[0xaa3edc,'68120079'],[0xaa024c,'80420091'],[0xaa0260,'80a20091'],[0xaa0274,'80020191'],[0xaa028c,'88260091'],[0xb64384,'966a6878']])assert.equal(arm.subarray(offset,offset+4).toString('hex'),hex);
});
