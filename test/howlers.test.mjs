import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildItemLookup,decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction,sanitizeBasicWorld,localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { sanitizeHowlerExtra } from '../src/howler-extra.mjs';
import { createHowlerRuntime,advanceHowlers,howlerBlastPacket,howlerSnapshotPacket,blastPosition,applyHowlerSettings,buildHowlerDialog } from '../src/howlers.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";
const lookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
function fixture({count=1,flip=false}={}) {
 const world=LocalWorld.create('HOWL',40,24,{itemLookup:lookup});
 for(let n=0;n<count;n++)applyBasicTileAction(world.tileAt(3,n+2),lookup.byID.get(4344),{world,tankState:flip?16:0});
 return world;
}
test('Howler serializes discriminator only, retains settings and facing, and uses ten/eight hits',()=>{
 const world=fixture({flip:true});
 assert.equal(world.serializeTile(3,2).toString('hex'),'f81000000000210034');
 assert.deepEqual(world.tileAt(3,2).extra,{kind:'howler',intervalSeconds:10,speed:100});
 world.tileAt(3,2).extra={kind:'howler',intervalSeconds:2,speed:255};
 assert.equal(sanitizeBasicWorld(world,lookup),0);
 assert.deepEqual(LocalWorld.fromJSON(world.toJSON(),{itemLookup:lookup}).toJSON(),world.toJSON());
 assert.equal(world.serializeTile(3,2).length,9);
 assert.equal(localRequiredBreakHits(lookup.byID.get(4344)),10);
 assert.equal(localRequiredBreakHits(lookup.byID.get(4344),{blockDamage:2}),8);
 assert.deepEqual(sanitizeHowlerExtra({speed:256,intervalSeconds:0}),{kind:'howler',intervalSeconds:10,speed:100});
});
test('Wrench settings require direct lock access, validate bounds and never grant access through public flags',()=>{
 const world=fixture();applyBasicTileAction(world.tileAt(30,0),lookup.byID.get(242),{world,playerUserID:2});
 world.tileAt(30,0).flags|=0x80;const before=world.toJSON();
 assert.match(buildHowlerDialog(world,3,2,1),/howler_view/);
 assert.equal(applyHowlerSettings(world,3,2,{interval:'2',speed:'255'},1).accepted,false);
 assert.deepEqual(world.toJSON(),before);
 world.tileAt(30,0).extra.accessIDs=[1];
 for(const fields of [{interval:'1',speed:'100'},{interval:'21',speed:'100'},{interval:'2',speed:'9'},{interval:'2',speed:'256'},{interval:'2x',speed:'100'}])assert.equal(applyHowlerSettings(world,3,2,fields,1).accepted,false);
 assert.equal(applyHowlerSettings(world,3,2,{interval:'2',speed:'255'},1).changed,true);
 assert.equal(applyHowlerSettings(world,3,2,{interval:'2',speed:'255'},1).changed,false);
 assert.match(buildHowlerDialog(world,3,2,1),/speed\|Blast speed.*\|255\|/);
});
test('native blasts encode action, identity, center, angle and integer speed at exact offsets',()=>{
 const world=fixture({flip:true}),runtime=createHowlerRuntime();world.tileAt(3,2).extra.intervalSeconds=2;
 assert.equal(advanceHowlers(world,runtime,1000).packets.length,0);
 assert.equal(advanceHowlers(world,runtime,2999).packets.length,0);
 const spawned=advanceHowlers(world,runtime,3000),p=spawned.packets[0];
 assert.equal(p.length,60);assert.equal(p.readUInt32LE(0),4);assert.deepEqual([...p.subarray(4,8)],[34,8,0,2]);
 assert.equal(p.readFloatLE(28),112);assert.equal(p.readFloatLE(32),80);assert.equal(p.readFloatLE(44),180);assert.equal(p.readInt32LE(52),100);
 const blast=runtime.blasts.get(0);assert.equal(blastPosition(blast,3500),62);
 assert.equal(howlerBlastPacket(blast,{nowMs:3500}).readFloatLE(28),62);
 assert.deepEqual([...howlerBlastPacket(blast,{remove:true}).subarray(4,8)],[34,8,0,1]);
});
test('late-join native snapshots retain moving blasts without replaying spawn sounds',()=>{
 const blast={id:7,x:112,y:80,speed:100,direction:-1,bornAtMs:1000};
 const p=howlerSnapshotPacket([blast],1500);assert.equal(p.length,91);assert.equal(p[4],34);assert.equal(p[7],0);
 assert.equal(p.readUInt32LE(16),8);assert.equal(p.readUInt32LE(56),31);
 assert.deepEqual([...p.subarray(60,63)],[1,8,7]);assert.equal(p.readFloatLE(63),62);assert.equal(p.readFloatLE(67),80);
 assert.equal(p.readInt32LE(83),100);assert.equal(p.readFloatLE(87),180);
 assert.equal(howlerSnapshotPacket([],1500).length,61);
});
test('stationary players are hit by swept projectiles, with misses above/below and symmetric left firing',()=>{
 for(const flip of [false,true]) {
  const world=fixture({flip}),runtime=createHowlerRuntime();world.tileAt(3,2).extra={kind:'howler',speed:255,intervalSeconds:2};
  const player={x:flip?32:192,y:64},above={x:player.x,y:0},below={x:player.x,y:96};
  advanceHowlers(world,runtime,0);advanceHowlers(world,runtime,2000);
  assert.deepEqual([...advanceHowlers(world,runtime,2400,[player,above,below]).hitPlayers],[player]);
 }
});
test('ten-blast world cap, no catch-up burst, source removal and boundary deletion remain bounded',()=>{
 const world=fixture({count:11}),runtime=createHowlerRuntime();
 for(const tile of world.tiles)if(tile.fg===4344)tile.extra={kind:'howler',intervalSeconds:2,speed:10};
 const original=world.toJSON();advanceHowlers(world,runtime,0);
 assert.equal(advanceHowlers(world,runtime,2000).packets.length,10);assert.equal(runtime.blasts.size,10);
 assert.equal(advanceHowlers(world,runtime,4000).packets.length,0);
 assert.deepEqual(world.toJSON(),original);
 for(const tile of world.tiles)if(tile.fg===4344){tile.fg=0;delete tile.extra;}
 const gone=advanceHowlers(world,runtime,130000);
 assert.equal(gone.packets.length,10);assert.ok(gone.packets.every(p=>p[7]===1));assert.equal(runtime.blasts.size,0);assert.equal(runtime.emitters.size,0);
 applyBasicTileAction(world.tileAt(3,2),lookup.byID.get(4344),{world});advanceHowlers(world,runtime,140000);
 assert.equal(advanceHowlers(world,runtime,10000000).packets.length,1);
});
test('settings edits restart firing schedule and active blasts keep their launch speed',()=>{
 const world=fixture(),runtime=createHowlerRuntime();advanceHowlers(world,runtime,0);advanceHowlers(world,runtime,10000);
 world.tileAt(3,2).extra={kind:'howler',intervalSeconds:2,speed:255};advanceHowlers(world,runtime,10500);
 assert.equal(runtime.blasts.get(0).speed,100);assert.equal(advanceHowlers(world,runtime,12499).packets.length,0);
 const packets=advanceHowlers(world,runtime,12500).packets;assert.equal(packets.filter(p=>p[7]===2).length,1);assert.equal(runtime.blasts.get(1).speed,255);
});
test('all 31 planner Howlers restore without losing facing or overwriting later settings', PLANNER_PRESETS,()=>{
 const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));let total=0;
 for(const preset of presets) {
  const {world,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup:lookup});
  assert.equal(report.substitutions.some(r=>r.originalID===4344),false);
  const desired=world.toJSON(),saved=structuredClone(desired),rows=[];
  desired.tiles.forEach((tile,index)=>{if(tile.fg===4344){total++;saved.tiles[index].fg=714;delete saved.tiles[index].extra;rows.push({x:index%world.width,y:Math.floor(index/world.width),layer:'fg',originalID:4344,replacementID:714});}});
  const plan=planPlannerRestoration(saved,desired,rows);assert.equal(plan.restored.length,rows.length);assert.deepEqual(plan.after,desired);
  if(rows.length){const i=rows[0].x+rows[0].y*world.width;plan.after.tiles[i].extra.speed=255;assert.equal(planPlannerRestoration(plan.after,desired,rows).restored.length,0);saved.tiles[i].bg=14;assert.equal(planPlannerRestoration(saved,desired,rows).skipped.length,1);}
 }
 assert.equal(total,31);
});
const exe=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned native Howler codec, defaults, NPC subtype and blast movement evidence',{skip:!existsSync(exe)},()=>{
 const binary=readFileSync(exe);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');
 let arm;for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
 assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+91*2),0xaa3ebc);
 assert.equal(0xaa01f8+4*arm.readUInt16LE(0x12be340+51*2),0xaa0fd0);
 assert.equal(0x7f8334+4*arm.readUInt16LE(0x12b8f8c+34*2),0x7f8b1c);
 for(const [offset,hex] of [[0xaa3ebc,'88268052'],[0xaa3ec4,'48018052'],[0xaa3ecc,'880c8052'],[0xaa0fd0,'d8090137'],[0x7fef0c,'d40a4039'],[0x7fef38,'c02a40bd'],[0x3aaef8,'622640bd']])assert.equal(arm.subarray(offset,offset+4).toString('hex'),hex);
});
