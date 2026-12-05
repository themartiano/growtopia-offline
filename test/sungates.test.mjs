import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeItemCatalog, buildItemLookup } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld, localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { activateObelisk, activeObeliskCount, sungateEntry, expireObelisks, obeliskAnimationPacket } from '../src/sungates.mjs';
import { resolveDoorActivation, applyDoorDialogReturn, buildDoorDialog } from '../src/interactive-tiles.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const make=()=>{const w=LocalWorld.create('SUNGATE',40,24,{itemLookup});for(let x=2;x<10;x++)applyBasicTileAction(w.tileAt(x,2),itemLookup.byID.get(974),{world:w});applyBasicTileAction(w.tileAt(10,2),itemLookup.byID.get(976),{world:w});return w;};
test('Sungate uses native Door extra1 while Obelisks stay plain, with catalogue hardness and audio',()=>{
 const w=make();assert.equal(sanitizeBasicWorld(w,itemLookup),0);assert.equal(w.serializeTile(10,2).toString('hex'),'d00300000000010001000000');assert.equal(w.serializeTile(2,2).toString('hex'),'ce03000000000000');
 assert.equal(itemLookup.byID.get(974).animationMs,15000);assert.equal(itemLookup.byID.get(974).extraFile,'audio/obelisk.wav');assert.equal(itemLookup.byID.get(976).extraFile,'audio/sungate.wav');
 assert.equal(localRequiredBreakHits(itemLookup.byID.get(976)),20);assert.equal(localRequiredBreakHits(itemLookup.byID.get(976),{blockDamage:2}),15);assert.equal(localRequiredBreakHits(itemLookup.byID.get(974)),10);
 assert.deepEqual(LocalWorld.fromJSON(w.toJSON(),{itemLookup}).serialize(),w.serialize());
});
test('seven distinct active Obelisks, exact expiration, no extension, and removal govern Sungates',()=>{
 const w=make(),timers=new Map(),player={x:320,y:64};
 for(let x=2;x<8;x++)assert.equal(activateObelisk(w,timers,x,2,1000),true);
 assert.equal(activeObeliskCount(w,timers,1001),6);assert.equal(sungateEntry(w,timers,10,2,player,1001).reason,'sungate-uncharged');
 assert.equal(activateObelisk(w,timers,2,2,5000),false);assert.equal(timers.get(82),16000);
 activateObelisk(w,timers,8,2,1500);assert.equal(sungateEntry(w,timers,10,2,player,15999).accepted,true);
 assert.equal(sungateEntry(w,timers,10,2,player,16000).accepted,false);assert.equal(activeObeliskCount(w,timers,16000),1);
 assert.equal(activateObelisk(w,timers,2,2,16000),false);assert.equal(activateObelisk(w,timers,2,2,16001),true);
 for(let x=3;x<10;x++)activateObelisk(w,timers,x,2,16001);
 assert.equal(activeObeliskCount(w,timers,16002),8);w.tileAt(2,2).fg=0;assert.equal(activeObeliskCount(w,timers,16002),7);w.tileAt(3,2).fg=0;assert.equal(sungateEntry(w,timers,10,2,player,16002).accepted,false);
 assert.equal(activateObelisk(w,timers,10,2,16002),false);assert.equal(sungateEntry(w,new Map(),10,2,player,16002).accepted,false);
});
test('gate entry validates contact and charge before EXIT, fallback or loading another world',()=>{
 const w=make(),timers=new Map();for(let x=2;x<9;x++)activateObelisk(w,timers,x,2,1000);
 const options={obeliskTimers:timers,player:{x:320,y:64},nowMs:1001};let loads=0;
 const load=()=>{loads++;return LocalWorld.create('OTHER',40,24,{itemLookup});};
 for(const destination of ['',':TARGET','OTHER:TARGET','EXIT']){
  w.tileAt(10,2).extra.destination=destination;
  assert.equal(resolveDoorActivation(w,10,2,load,{...options,player:{x:300,y:64}}).reason,'sungate-too-far');
  assert.equal(resolveDoorActivation(w,10,2,load,{...options,nowMs:16000}).reason,'sungate-uncharged');
 }assert.equal(loads,0);
 w.tileAt(10,2).extra.destination='';assert.equal(resolveDoorActivation(w,10,2,load,options).kind,'teleport');
 w.tileAt(10,2).extra.destination='OTHER:TARGET';assert.equal(resolveDoorActivation(w,10,2,load,options).worldName,'OTHER');assert.equal(loads,1);
 w.tileAt(10,2).extra.destination='EXIT';assert.equal(resolveDoorActivation(w,10,2,load,options).kind,'exit');
 applyBasicTileAction(w.tileAt(30,0),itemLookup.byID.get(242),{world:w,playerUserID:2});w.tileAt(10,2).extra.flags=8;
 assert.equal(resolveDoorActivation(w,10,2,load,options).reason,'door-locked');assert.equal(resolveDoorActivation(w,10,2,load,{...options,playerUserID:2}).kind,'exit');
});
test('gate labels, IDs and destinations share protected door editing and persist',()=>{
 const w=make(),fields={dialog_name:'door_edit',tilex:'10',tiley:'2',door_name:'Sun',door_id:'FROM',door_target:':AWAY',checkbox_locked:'1',buttonClicked:'OK'};
 assert.match(buildDoorDialog(w.tileAt(10,2),10,2,'Sungate',{world:w}),/door_edit/);
 assert.equal(applyDoorDialogReturn(w,fields).accepted,true);assert.equal(w.serializeTile(10,2).subarray(8).toString('hex'),'01030053756e00');
 assert.equal(LocalWorld.fromJSON(w.toJSON(),{itemLookup}).tileAt(10,2).extra.destination,':AWAY');
 applyBasicTileAction(w.tileAt(30,0),itemLookup.byID.get(242),{world:w,playerUserID:2});assert.equal(applyDoorDialogReturn(w,{...fields,door_name:'Tampered'},{playerUserID:1}).accepted,false);
});
test('thirteen source Sungates replace only untouched Dragon Gate placeholders and preserve later links', PLANNER_PRESETS,()=>{
 const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));let count=0;
 for(const preset of presets){const {world:w,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup});assert.equal(report.substitutions.some(r=>r.originalID===976),false);
  const desired=w.toJSON(),saved=structuredClone(desired),rows=[];desired.tiles.forEach((tile,i)=>{if(tile.fg===976){count++;saved.tiles[i].fg=598;delete saved.tiles[i].extra;rows.push({x:i%w.width,y:Math.floor(i/w.width),layer:'fg',originalID:976,replacementID:598});}});
  const plan=planPlannerRestoration(saved,desired,rows);assert.equal(plan.restored.length,rows.length);assert.deepEqual(plan.after,desired);
  if(rows.length){const i=rows[0].x+rows[0].y*w.width;plan.after.tiles[i].extra.destination='MYWORLD';assert.equal(planPlannerRestoration(plan.after,desired,rows).restored.length,0);saved.tiles[i].flags^=64;assert.equal(planPlannerRestoration(saved,desired,rows).skipped.length,1);}
 }assert.equal(count,13);
});
const exe=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned native constructor, timer, count threshold, and contact branches',{skip:!existsSync(exe)},()=>{
 const binary=readFileSync(exe);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');let arm;
 for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
 assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+41*2),0xaa3ac0);assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+9*2),0xaa42c0);
 for(const [off,hex] of [[0xa8cc14,'7fa200b9'],[0xaaaeb4,'3890ff97'],[0xaa3ac0,'28008052'],[0xa8f254,'883e41b9'],[0xa8f25c,'68a200b9'],[0xb3b3e0,'1f380f71'],[0xb3c5a0,'1f1d0071'],[0x9b54c0,'1f190071']])assert.equal(arm.subarray(off,off+4).toString('hex'),hex);
});

test('effect replay carries no avatar or damage and expiration never mutates saved tiles',()=>{
 const w=make(),timers=new Map(),before=w.toJSON();activateObelisk(w,timers,2,2,1000);activateObelisk(w,timers,3,2,1100);
 const packet=obeliskAnimationPacket(2,2);assert.equal(packet.length,60);assert.equal(packet.readUInt32LE(0),4);assert.equal(packet[4],8);assert.equal(packet.readInt32LE(8),-1);assert.equal(packet.readInt32LE(24),0);assert.equal(packet.readInt32LE(48),2);assert.equal(packet.readInt32LE(52),2);
 assert.deepEqual(expireObelisks(w,timers,16000),[]);assert.deepEqual(expireObelisks(w,timers,16001),[82]);assert.equal(activeObeliskCount(w,timers,16001),1);assert.deepEqual(w.toJSON(),before);
 w.tileAt(3,2).fg=2;assert.deepEqual(expireObelisks(w,timers,16002),[]);assert.equal(timers.size,0);
});
