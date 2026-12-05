import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {decodeItemCatalog,buildItemLookup} from '../src/item-catalog.mjs';
import {LocalWorld} from '../src/local-sandbox.mjs';
import {applyBasicTileAction,sanitizeBasicWorld,localRequiredBreakHits} from '../src/sandbox-protocol.mjs';
import {sanitizeVIPEntranceExtra,serializeVIPEntranceExtra,mayPassVIPEntrance} from '../src/vip-entrance-extra.mjs';
import {buildVIPEntranceDialog,applyVIPEntranceSettings} from '../src/vip-entrance.mjs';
import {stageOwnedPlacement} from '../src/owned-placement.mjs';
import {stageOrdinaryFistBreak} from '../src/loot-transactions.mjs';
import {pickupTilePassage,validateWorldObjectAccess} from '../src/object-pickup-access.mjs';
import {tileBuildPermission} from '../src/lock-permissions.mjs';
import {convertPlannerWorld} from '../src/planner-world-import.mjs';
import {planPlannerRestoration} from '../src/planner-restoration.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const item=itemLookup.byID.get(3798);
function fixture(){const w=LocalWorld.create('VIP',40,24,{itemLookup});applyBasicTileAction(w.tileAt(30,0),itemLookup.byID.get(242),{world:w,playerUserID:1});applyBasicTileAction(w.tileAt(3,2),item,{world:w,playerUserID:1});return w;}
const fields=(extra={})=>({buttonClicked:'Save',checkbox_public:'0',...extra});
test('VIP has native extra44, owner/list/count framing, parent/facing and six-hit recoverable durability',()=>{
 const w=fixture(),t=w.tileAt(3,2);assert.equal(w.serializeTile(3,2).toString('hex'),'d60e0000000001002c000100000000000000');
 t.extra.accessIDs=[2,0x12345678];t.flags=32|128|1024;t.parent=1;
 assert.equal(w.serializeTile(3,2).toString('hex'),'d60e00000100a30401002c0001000000020000000200000078563412');
 t.parent=0;assert.equal(sanitizeBasicWorld(w,itemLookup),0);assert.deepEqual(LocalWorld.fromJSON(w.toJSON(),{itemLookup}).serialize(),w.serialize());
 assert.equal(localRequiredBreakHits(item),6);assert.equal(localRequiredBreakHits(item,{blockDamage:2}),5);assert.equal(item.restoreTime,4);assert.ok(item.flags&512);
});
test('VIP extras accept only bounded positive unique account IDs and 26 entries',()=>{
 assert.deepEqual(sanitizeVIPEntranceExtra({ownerUserID:3,accessIDs:[3,2,2,0,-1,'4',Infinity,0x80000000,0x7fffffff]}),{kind:'vip-entrance',ownerUserID:3,accessIDs:[2,0x7fffffff]});
 assert.equal(sanitizeVIPEntranceExtra({ownerUserID:1,accessIDs:Array.from({length:40},(_,i)=>i+2)}).accessIDs.length,26);
 assert.equal(serializeVIPEntranceExtra({ownerUserID:1,accessIDs:Array.from({length:26},(_,i)=>i+2)}).length,114);
 assert.equal(sanitizeVIPEntranceExtra({ownerUserID:-1}).ownerUserID,0);
});
test('owned placement and breaking require the world owner, not public, area-owner or admin access',()=>{
 const w=fixture(),inventory=new Map([[3798,2],[18,1]]),lock=w.tileAt(30,0);lock.extra.accessIDs=[2];lock.flags|=128;
 for(const playerUserID of [2,3]){
  assert.equal(stageOwnedPlacement(w,inventory,item,4,2,{playerUserID}).reason,'vip-owner-required');
  assert.equal(stageOrdinaryFistBreak(w,3,2,itemLookup.byID.get(18),itemLookup,{inventory,playerUserID}).reason,'vip-owner-required');
 }
 const placed=stageOwnedPlacement(w,inventory,item,4,2,{playerUserID:1});assert.equal(placed.changed,true);assert.equal(placed.inventory.get(3798),1);assert.equal(placed.world.tileAt(4,2).extra.ownerUserID,1);
 w.tileAt(30,0).fg=0;assert.equal(stageOwnedPlacement(w,inventory,item,4,2).reason,'vip-world-lock-required');assert.equal(tileBuildPermission(w,w.tileAt(3,2),{operation:'break'}).reason,'vip-world-lock-required');
});
test('VIP world-owner requirement preserves foreign area-lock precedence for placement, editing and removal',()=>{
 const w=fixture();applyBasicTileAction(w.tileAt(5,2),itemLookup.byID.get(202),{world:w,playerUserID:2});
 const parent=5+2*w.width;w.tileAt(3,2).parent=parent;w.tileAt(4,2).parent=parent;
 for(const operation of ['place','break']){
  assert.equal(tileBuildPermission(w,w.tileAt(operation==='place'?4:3,2),{playerUserID:1,item,operation}).accepted,false);
  assert.equal(tileBuildPermission(w,w.tileAt(operation==='place'?4:3,2),{playerUserID:2,item,operation}).reason,'vip-owner-required');
 }
 assert.equal(applyVIPEntranceSettings(w,3,2,fields(),{playerUserID:1}).accepted,false);
 assert.equal(applyVIPEntranceSettings(w,3,2,fields(),{playerUserID:2}).accepted,false);
});
test('VIP membership grants passage only; world public/admin access does not grant VIP passage',()=>{
 const w=fixture(),t=w.tileAt(3,2),lock=w.tileAt(30,0);t.extra.accessIDs=[2];lock.extra.accessIDs=[3];lock.flags=128;
 for(const [id,expected] of [[1,true],[2,true],[3,false],[4,false],[0,false]]){
  assert.equal(mayPassVIPEntrance(t,id),expected);assert.equal(pickupTilePassage(w,t,itemLookup,{playerUserID:id}).passable,expected);
 }
 t.flags=128;assert.equal(mayPassVIPEntrance(t,4),true);assert.equal(mayPassVIPEntrance(t,0),false);
 lock.flags=0;t.flags=0;assert.equal(tileBuildPermission(w,w.tileAt(4,2),{playerUserID:2,item:itemLookup.byID.get(2)}).accepted,false);
 assert.equal(applyVIPEntranceSettings(w,3,2,fields({checkbox_public:'1'}),{playerUserID:2}).reason,'vip-owner-required');
});
test('VIP pickup destination and enclosed route both follow the actual list and public bit',()=>{
 const w=fixture(),t=w.tileAt(3,2);t.extra.accessIDs=[2];
 const object={x:104,y:72},options={itemLookup,sessionX:64,sessionY:64,playerUserID:3};
 assert.equal(validateWorldObjectAccess(w,object,options).accepted,false);assert.equal(validateWorldObjectAccess(w,object,{...options,playerUserID:2}).accepted,true);
 for(const [x,y] of [[4,1],[5,2],[4,3]])applyBasicTileAction(w.tileAt(x,y),itemLookup.byID.get(2),{world:w});
 assert.equal(validateWorldObjectAccess(w,{x:136,y:72},options).accepted,false);t.flags|=128;assert.equal(validateWorldObjectAccess(w,{x:136,y:72},options).accepted,true);
});
test('VIP editor adds known targets immediately, removes unchecked entries, saves public state, and protects settings',()=>{
 const w=fixture();assert.match(buildVIPEntranceDialog(w,3,2),/add_player_picker/);assert.match(buildVIPEntranceDialog(w,3,2,{playerUserID:2}),/end_dialog\|vip_view/);
 assert.equal(applyVIPEntranceSettings(w,3,2,{buttonClicked:'vip_add'},{targetUserID:2}).changed,true);
 assert.equal(applyVIPEntranceSettings(w,3,2,{playerNetID:'42|'},{targetUserID:3}).changed,true);
 const before=w.toJSON();for(const options of [{targetUserID:2},{targetUserID:0},{targetUserID:1}])assert.equal(applyVIPEntranceSettings(w,3,2,{buttonClicked:'vip_add'},options).accepted,false);
 assert.equal(applyVIPEntranceSettings(w,3,2,fields({checkbox_public:'2',vip_2:'1',vip_3:'1'})).accepted,false);assert.equal(applyVIPEntranceSettings(w,3,2,fields({checkbox_public:'1'})).accepted,false);
 assert.equal(applyVIPEntranceSettings(w,3,2,fields({buttonClicked:'Cancel',checkbox_public:'1'})).changed,false);assert.deepEqual(w.toJSON(),before);
 assert.equal(applyVIPEntranceSettings(w,3,2,fields({checkbox_public:'1|',vip_2:'0|',vip_3:'1|',ownerUserID:'99',accessIDs:'99'})).changed,true);
 assert.deepEqual(w.tileAt(3,2).extra.accessIDs,[3]);assert.equal(w.tileAt(3,2).extra.ownerUserID,1);assert.equal(w.tileAt(3,2).flags&128,128);
});
test('full VIP lists reject new members without evicting old ones; owner recovery conserves the item',()=>{
 const w=fixture(),tile=w.tileAt(3,2);tile.extra.accessIDs=Array.from({length:26},(_,i)=>i+2);const before=w.toJSON();
 assert.equal(applyVIPEntranceSettings(w,3,2,{buttonClicked:'vip_add'},{targetUserID:100}).reason,'vip-list-full');assert.deepEqual(w.toJSON(),before);assert.doesNotMatch(buildVIPEntranceDialog(w,3,2),/add_player_picker/);
 const inventory=new Map([[3798,199],[18,1]]),b=stageOrdinaryFistBreak(w,3,2,itemLookup.byID.get(18),itemLookup,{inventory,playerUserID:1});assert.equal(b.changed,true);assert.equal(b.inventory.get(3798),200);assert.equal(b.afterWorld.tileAt(3,2).fg,0);
 inventory.set(3798,200);assert.equal(stageOrdinaryFistBreak(w,3,2,itemLookup.byID.get(18),itemLookup,{inventory,playerUserID:1}).changed,false);assert.deepEqual(w.toJSON(),before);
});
test('three source VIP Entrances restore only unchanged House Entrance substitutes and retain later lists', PLANNER_PRESETS,()=>{
 let count=0;const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));
 for(const preset of presets){const {world:w,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup});assert.equal(report.substitutions.some(r=>r.originalID===3798),false);
  const desired=w.toJSON(),saved=structuredClone(desired),rows=[];desired.tiles.forEach((t,i)=>{if(t.fg===3798){count++;saved.tiles[i].fg=224;saved.tiles[i].flags|=128;delete saved.tiles[i].extra;rows.push({x:i%w.width,y:Math.floor(i/w.width),layer:'fg',originalID:3798,replacementID:224});}});
  const plan=planPlannerRestoration(saved,desired,rows);assert.equal(plan.restored.length,rows.length);assert.deepEqual(plan.after,desired);
  if(rows.length){const i=rows[0].x+rows[0].y*w.width;plan.after.tiles[i].extra.accessIDs=[12];assert.equal(planPlannerRestoration(plan.after,desired,rows).restored.length,0);saved.tiles[i].flags&=~128;assert.equal(planPlannerRestoration(saved,desired,rows).skipped.length,1);}
 }assert.equal(count,3);
});
const exe=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned native type84/extra44 and collision6 owner/list/public checks match server framing',{skip:!existsSync(exe)},()=>{
 const binary=readFileSync(exe);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');let arm;
 for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
 assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+82*2),0xaa4124);assert.equal(0xaa01f8+4*arm.readUInt16LE(0x12be340+43*2),0xaa0c38);
 for(const [off,hex] of [[0xaa4124,'88058052'],[0xaa0c3c,'88260091'],[0xaa0c6c,'890e40b9'],[0xaa1b14,'4a2fc8a9'],[0xa92310,'1f190071'],[0xa9232c,'ec480094'],[0xaa46fc,'a8003837'],[0xaa4704,'880e40b9'],[0xaa47b4,'0a796ab8']])assert.equal(arm.subarray(off,off+4).toString('hex'),hex);
});
