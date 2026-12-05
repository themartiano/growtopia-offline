import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildItemLookup,decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction,sanitizeBasicWorld,localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { STEAM_CONDUCTOR_IDS,createSteamRuntime,activateSteamSource,advanceSteam,nextSteamDirection,steamPacket } from '../src/steam-system.mjs';
import { planMechanicalPunch,buildMechanicalDialog } from '../src/mechanical-interactions.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";
const lookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const world=()=>LocalWorld.create('STEAM',120,24,{itemLookup:lookup});
const place=(w,id,x,y,opts={})=>applyBasicTileAction(w.tileAt(x,y),lookup.byID.get(id),{world:w,...opts});
test('all eleven audited conductors place, normalize, serialize without extras and retain facing',()=>{
 for(const id of STEAM_CONDUCTOR_IDS){const w=world();assert.equal(place(w,id,3,2,{tankState:16}).changed,true);assert.equal(sanitizeBasicWorld(w,lookup),0);assert.equal(w.serializeTile(3,2).length,8);assert.deepEqual(LocalWorld.fromJSON(w.toJSON(),{itemLookup:lookup}).serialize(),w.serialize());}
 const w=world();place(w,3258,3,2,{tankState:16});assert.equal(w.serializeTile(3,2).toString('hex'),'ba0c000000002000');
 for(const id of [3270,3496]){assert.equal(lookup.byID.get(id).animationMs,2000);assert.equal(lookup.byID.get(id).extraFile,'audio/hiss2.wav');}
 assert.equal(localRequiredBreakHits(lookup.byID.get(3258)),7);assert.equal(localRequiredBreakHits(lookup.byID.get(3258),{blockDamage:2}),6);
 for(const id of [3280,3412,3414])assert.equal(place(w,id,4,2).supported,false);
});
test('steam travels straight, then right, then left without splitting or ordinary reversal',()=>{
 const w=world();for(const [x,y] of [[3,3],[4,3],[3,4],[3,2],[2,3]])place(w,3258,x,y);
 assert.equal(nextSteamDirection(w,3,3,0),0);
 w.tileAt(4,3).fg=0;assert.equal(nextSteamDirection(w,3,3,0),1);
 w.tileAt(3,4).fg=0;assert.equal(nextSteamDirection(w,3,3,0),3);
 w.tileAt(3,2).fg=0;assert.equal(nextSteamDirection(w,3,3,0),null);
 assert.equal(nextSteamDirection(w,0,0,2),null);
 w.tileAt(3,3).fg=0;assert.equal(nextSteamDirection(w,3,3,2),null);
});
test('native funnels, both crossover facings and crank input/output restrictions',()=>{
 const w=world();for(const [x,y] of [[3,3],[4,3],[3,4],[3,2],[2,3]])place(w,3258,x,y);
 for(const [id,flags,expected] of [[3752,0,0],[3752,32,2],[3754,0,3],[3756,0,1]]){Object.assign(w.tileAt(3,3),{fg:id,flags});for(let d=0;d<4;d++)assert.equal(nextSteamDirection(w,3,3,d),expected);}
 for(const flags of [0,32]){Object.assign(w.tileAt(3,3),{fg:3766,flags});assert.deepEqual([0,1,2,3].map(d=>nextSteamDirection(w,3,3,d)),flags?[3,2,1,0]:[1,0,3,2]);}
 Object.assign(w.tileAt(3,3),{fg:3768,flags:0});assert.equal(nextSteamDirection(w,2,3,0),null);assert.equal(nextSteamDirection(w,3,2,1),1);assert.equal(nextSteamDirection(w,3,3,0),1);
 w.tileAt(3,3).flags=64;assert.equal(nextSteamDirection(w,2,3,0),0);w.tileAt(2,2).fg=0;w.tileAt(4,2).fg=0;assert.equal(nextSteamDirection(w,3,2,1),null);
});
test('contact sources use subtype 32 actions, reject remote/replayed requests, and doors terminate a pulse',()=>{
 const w=world(),r=createSteamRuntime();place(w,3270,3,2);place(w,3258,3,3);place(w,3592,3,4);place(w,3286,3,5);
 assert.equal(activateSteamSource(w,r,3,2,{x:0,y:0},{nowMs:0}).accepted,false);
 const start=activateSteamSource(w,r,3,2,{x:96,y:64},{nowMs:0});assert.equal(start.accepted,true);
 assert.equal(start.packet.toString('hex'),steamPacket(3,2,0).toString('hex'));assert.equal(start.packet[4],32);assert.equal(start.packet[7],0);assert.equal(start.packet.readInt32LE(48),3);assert.equal(start.packet.readInt32LE(52),2);
 assert.equal(activateSteamSource(w,r,3,2,{x:96,y:64},{nowMs:2000}).reason,'steam-source-cooling');
 assert.equal(advanceSteam(w,r,399).packets.length,0);const before=w.toJSON(),result=advanceSteam(w,r,400);
 assert.equal(result.packets[0][7],4);assert.equal(result.changes[0].flags,64);assert.equal(r.pulses.length,0);assert.deepEqual(w.toJSON(),before);
 w.tileAt(3,5).flags=64;activateSteamSource(w,r,3,2,{x:96,y:64},{nowMs:2001});const close=advanceSteam(w,r,2401);
 assert.equal(close.packets[0][7],5);assert.deepEqual(close.closedDoors,[{x:3,y:5}]);
 place(w,3496,7,5);const up=activateSteamSource(w,r,7,5,{x:224,y:160},{nowMs:3000});assert.equal(up.packet[7],16);assert.equal(r.pulses[0].direction,3);
});
test('99-conductor reach, fifty native pulse slots and bounded catch-up',()=>{
 const w=world();for(let x=1;x<118;x++)place(w,3258,x,2);
 place(w,3258,0,2);const r=createSteamRuntime();r.pulses=[{x:0,y:2,direction:0,remaining:100}];r.lastStepMs=0;
 for(let time=100;time<=9900;time+=100)advanceSteam(w,r,time);
 assert.equal(r.pulses[0].x,99);advanceSteam(w,r,10000);assert.equal(r.pulses.length,0);
 const capped=createSteamRuntime();place(w,3270,0,1);
 for(let i=0;i<51;i++){place(w,3270,i,1);activateSteamSource(w,capped,i,1,{x:i*32,y:32},{nowMs:0});}
 assert.equal(capped.pulses.length,50);assert.equal(capped.pulses[0].x,50);
 const stalled=createSteamRuntime();stalled.pulses=[{x:0,y:2,direction:0,remaining:100}];stalled.lastStepMs=0;advanceSteam(w,stalled,100000);assert.equal(stalled.pulses[0].remaining,90);
});
test('Steam Crank punches rotate, accumulate damage and obey private/public access',()=>{
 const w=world();place(w,3768,3,2);place(w,242,30,0,{playerUserID:1});const tile=w.tileAt(3,2),item=lookup.byID.get(3768);
 assert.equal(planMechanicalPunch(w,tile,item,null,{}, {playerUserID:2}).accepted,false);
 tile.flags|=128;const visitor=planMechanicalPunch(w,tile,item,null,{}, {playerUserID:2});assert.equal(visitor.damage,0);assert.equal(visitor.flags,192);
 const owner=planMechanicalPunch(w,tile,item,null,{}, {playerUserID:1});assert.ok(owner.damage>0);assert.equal(owner.flags,192);
 assert.match(buildMechanicalDialog(w,tile,item,3,2,{playerUserID:1}),/checkbox_public/);
 assert.equal(sanitizeBasicWorld(w,lookup),0);
});
test('new pulses cannot travel through old catch-up ticks or a removed current conductor',()=>{
 const w=world(),r=createSteamRuntime();place(w,3270,3,2);place(w,3258,3,3);place(w,3258,3,4);
 r.lastStepMs=0;activateSteamSource(w,r,3,2,{x:96,y:64},{nowMs:950});
 advanceSteam(w,r,999);assert.equal(r.pulses[0].y,2);
 advanceSteam(w,r,1000);assert.equal(r.pulses[0].y,3);
 w.tileAt(3,3).fg=0;advanceSteam(w,r,1100);assert.equal(r.pulses.length,0);
});
test('15 planner gears restore original facing and preserve edited tiles', PLANNER_PRESETS,()=>{
 const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));let count=0;
 for(const preset of presets){const {world:w,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup:lookup});assert.equal(report.substitutions.some(r=>r.originalID===3258),false);
  const desired=w.toJSON(),saved=structuredClone(desired),rows=[];desired.tiles.forEach((tile,i)=>{if(tile.fg===3258){count++;saved.tiles[i].fg=324;saved.tiles[i].flags&=~32;rows.push({x:i%w.width,y:Math.floor(i/w.width),layer:'fg',originalID:3258,replacementID:324});}});
  const plan=planPlannerRestoration(saved,desired,rows);assert.equal(plan.restored.length,rows.length);assert.deepEqual(plan.after,desired);assert.equal(planPlannerRestoration(plan.after,desired,rows).restored.length,0);
 }
 assert.equal(count,15);
});
const exe=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned native no-extra constructor, steam dispatch, contact activation, routes and limits',{skip:!existsSync(exe)},()=>{
 const binary=readFileSync(exe);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');
 let arm;for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
 assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+67*2),0xaa42c0);assert.equal(0x7f8334+4*arm.readUInt16LE(0x12b8f8c+32*2),0x7f865c);
 assert.deepEqual([...arm.subarray(0x12bdad0,0x12bdad8)],[1,0,255,0,0,1,0,255]);
 for(const [offset,hex] of [[0x7fdf2c,'350c4039'],[0x7fdf30,'28884529'],[0x803144,'e8008052'],[0xa88778,'3fc900f1'],[0xa887ac,'8b0c8052'],[0xa87a44,'08910111'],[0xa88510,'29070011'],[0xa8f170,'08011a52']])assert.equal(arm.subarray(offset,offset+4).toString('hex'),hex);
});
