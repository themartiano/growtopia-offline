import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeItemCatalog, buildItemLookup } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld, localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { isPunchToggleDeadlyItem } from '../src/mechanical-tiles.mjs';
import { planMechanicalPunch, mechanicalDialogName } from '../src/mechanical-interactions.mjs';
import { findDeadlyHazard } from '../src/hazards.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";

const lookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const eye=lookup.byID.get(1226);
function fixture() {
  const world=LocalWorld.create('EYES',40,24,{itemLookup:lookup});
  const tile=world.tileAt(3,2);Object.assign(tile,{fg:0,bg:14,parent:0,flags:0});delete tile.extra;
  assert.equal(applyBasicTileAction(tile,eye,{world}).supported,true);
  return {world,tile};
}

test('Evil Eye uses no extra record, starts closed and retains toggles through normalization/restart',()=>{
  const {world,tile}=fixture();
  assert.equal(world.serializeTile(3,2).toString('hex'),'ca040e0000000000');
  assert.equal(mechanicalDialogName(eye),null);
  assert.equal(localRequiredBreakHits(eye),6);assert.equal(localRequiredBreakHits(eye,{blockDamage:2}),5);
  tile.flags=0x2040;
  assert.equal(sanitizeBasicWorld(world,lookup),0);
  const copy=LocalWorld.fromJSON(structuredClone(world.toJSON()),{itemLookup:lookup});
  assert.equal(copy.serializeTile(3,2).toString('hex'),'ca040e0000004020');
  assert.deepEqual(copy.serialize(),world.serialize());
  for(const id of [3772,4712,6154,6398])assert.equal(isPunchToggleDeadlyItem(lookup.byID.get(id)),false);
});

test('Evil Eye contact follows saved ON state, including avatar edge overlap; paint alone is harmless',()=>{
  const {world,tile}=fixture();
  for(const flags of [0,0x2000,0x40,0x2040]) {
    tile.flags=flags;
    assert.equal(findDeadlyHazard(world,96,64,lookup).hazard?.itemID??null,flags&0x40?1226:null);
    assert.equal(findDeadlyHazard(world,76,64,lookup).hazard,null);
    assert.equal(findDeadlyHazard(world,76.01,64,lookup).hazard?.itemID??null,flags&0x40?1226:null);
  }
});

test('Evil Eye shared damage, healing and permissions do not allow visitor destruction',()=>{
  const {world,tile}=fixture();
  applyBasicTileAction(world.tileAt(30,0),lookup.byID.get(242),{world,playerUserID:2});
  assert.equal(planMechanicalPunch(world,tile,eye,null,{}, {playerUserID:1}).accepted,false);
  let previous;
  for(let hit=1;hit<=6;hit++) {
    const next=planMechanicalPunch(world,tile,eye,previous,{}, {playerUserID:2,nowMs:1000+hit});
    assert.equal(next.breaks,hit===6);assert.equal(next.damage,6);
    assert.equal(Boolean(next.flags&0x40),hit%2===1);tile.flags=next.flags;previous=next.progress;
  }
  const healed=planMechanicalPunch(world,tile,eye,{damage:30,lastHitAtMs:1000},{},{playerUserID:2,nowMs:4000});
  assert.equal(healed.breaks,false);assert.equal(healed.progress.damage,6);
  tile.flags|=0x80;
  const publicUse=planMechanicalPunch(world,tile,eye,{damage:30,lastHitAtMs:1000},{},{playerUserID:1,instantBreak:true,nowMs:1001});
  assert.equal(publicUse.accepted,true);assert.equal(publicUse.damage,0);assert.equal(publicUse.breaks,false);
});

const executable=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned client type 45 has no extra data, punch XORs bit 6, and active collision takes the deadly branch',{skip:!existsSync(executable)},()=>{
  const binary=readFileSync(executable);
  assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');
  let arm;
  for(let i=0;i<binary.readUInt32BE(4);i++) {const row=8+i*20;if(binary.readUInt32BE(row)===0x0100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
  assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+43*2),0xaa42c0);
  assert.equal(arm.subarray(0xa8f1a0,0xa8f1a8).toString('hex'),'1fb5007161020054');
  assert.equal(arm.subarray(0xa8f1c4,0xa8f1d0).toString('hex'),'68a6407908011a5268a60079');
  assert.equal(arm.subarray(0x9bfaec,0x9bfafc).toString('hex'),'1fb50071a1000054c9a6407989fc3737');
});

test('all 164 pinned Evil Eyes convert without placeholders; restoration preserves edits and is idempotent', PLANNER_PRESETS,()=>{
  const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));
  let total=0;
  for(const preset of presets) {
    const {world,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup:lookup});
    assert.equal(report.substitutions.some(row=>row.originalID===1226),false);
    const desired=world.toJSON(),saved=structuredClone(desired),rows=[];
    desired.tiles.forEach((tile,index)=>{if(tile.fg===1226){total++;saved.tiles[index].fg=714;rows.push({x:index%world.width,y:Math.floor(index/world.width),layer:'fg',originalID:1226,replacementID:714});}});
    const restored=planPlannerRestoration(saved,desired,rows);
    assert.equal(restored.restored.length,rows.length);assert.deepEqual(restored.after,desired);
    assert.equal(planPlannerRestoration(restored.after,desired,rows).restored.length,0);
    if(rows.length){const {x,y}=rows[0];saved.tiles[x+y*world.width].bg=2;const edited=planPlannerRestoration(saved,desired,rows);assert.equal(edited.skipped.length,1);assert.equal(edited.after.tiles[x+y*world.width].bg,2);}
  }
  assert.equal(total,164);
});
