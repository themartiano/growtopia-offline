import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld, localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { stageOwnedPlacement } from '../src/owned-placement.mjs';
import { stageOrdinaryFistBreak } from '../src/loot-transactions.mjs';
import { blockGemAmount } from '../src/gem-loot.mjs';
import { planDestroyedTileLoot } from '../src/loot-drops.mjs';
import { planTreasureItemLoot, treasureGemAmount } from '../src/treasure-rewards.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { resolveWearableEffects, CHARACTER_STATE, CHARACTER_STATE_2 } from '../src/wearable-effects.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";
const lookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const pot=lookup.byID.get(542),mystery=lookup.byID.get(120);

test('treasures use ordinary native tiles, catalogue durability and owned facing-preserving placement',()=>{
 for(const [id,hits,toolHits] of [[120,3,3],[542,10,8]]) {
  const world=LocalWorld.create('TREASURE',40,24,{itemLookup:lookup});
  const r=stageOwnedPlacement(world,new Map([[id,1]]),lookup.byID.get(id),3,2,{applyPlacement:(tile,afterWorld,item)=>applyBasicTileAction(tile,item,{world:afterWorld,tankState:16})});
  assert.equal(r.changed,true);assert.equal(r.inventory.has(id),false);assert.equal(world.tileAt(3,2).fg,0);
  assert.equal(r.world.serializeTile(3,2).toString('hex'),id===542?'1e02000000002000':'7800000000000000');
  assert.equal(localRequiredBreakHits(lookup.byID.get(id)),hits);assert.equal(localRequiredBreakHits(lookup.byID.get(id),{blockDamage:2}),toolHits);
  assert.equal(sanitizeBasicWorld(r.world,lookup),0);assert.deepEqual(LocalWorld.fromJSON(r.world.toJSON(),{itemLookup:lookup}).serialize(),r.world.serialize());
 }
 for(const id of [2478,3604,3608,7628,9386]){const world=LocalWorld.create('OTHER',40,24,{itemLookup:lookup});assert.equal(applyBasicTileAction(world.tileAt(3,2),lookup.byID.get(id),{world}).supported,false);}
});

test('treasure reward ranges are independent of ordinary rarity, seedless flags and the normal item roll',()=>{
 for(const [item,min,max] of [[mystery,10,50],[pot,0,200]]) {
  assert.equal(treasureGemAmount(item,0),min);assert.equal(treasureGemAmount(item,0.999999),max);
  assert.equal(blockGemAmount(item,{sample:0,amountSample:0.999999}),max);
  assert.equal(blockGemAmount(item,{sample:0.9,amountSample:0.999999,lucky:true,doubleChanceActive:true,doubleSample:0}),max*10);
  assert.equal(treasureGemAmount(item,1),null);
  for(const sample of [0,0.1,0.5,0.99])assert.equal(planDestroyedTileLoot(item,lookup,{sample}).rewards.some(r=>[item.id,item.id+1].includes(r.itemID)),false);
 }
});

test('rare treasure identities and Clover eligibility are verified, while local estimated odds remain explicit',()=>{
 const plan=options=>planTreasureItemLoot(pot,lookup,{sample:0.5,scarfSample:0.5,...options});
 assert.deepEqual(plan({sample:0.000999}).rewards.map(r=>r.itemID),[2574]);assert.equal(plan({sample:0.001}).rewards.length,0);
 assert.equal(plan({scarfSample:0}).rewards.length,0);
 assert.deepEqual(plan({cloverActive:true,scarfSample:0.000999}).rewards.map(r=>r.itemID),[15232]);
 assert.equal(plan({cloverActive:true,scarfSample:0.001}).rewards.length,0);
 assert.deepEqual(plan({sample:0,cloverActive:true,scarfSample:0}).rewards.map(r=>r.itemID),[2574,15232]);
 assert.equal(plan({scarfSample:NaN}).accepted,false);
 const broken={byID:new Map(lookup.byID)};broken.byID.delete(15232);
 assert.equal(planTreasureItemLoot(pot,broken,{sample:0.5,cloverActive:true,scarfSample:0}).accepted,false);
});

test('treasure removal and every reward stage together, rejecting insufficient object capacity and private visitors',()=>{
 const world=LocalWorld.create('TREASURE',40,24,{itemLookup:lookup});world.tileAt(3,2).fg=542;
 const before=structuredClone(world.toJSON());
 const options={sample:0,treasureScarfSample:0,luckyActive:true,luckySample:0.5,gemAmountSample:0.99999,positionSamples:[0.5,0.5,0.5,0.5]};
 const stage=()=>stageOrdinaryFistBreak(world,3,2,lookup.byID.get(18),lookup,options);
 const result=stage();assert.equal(result.accepted,true);assert.equal(result.gemAmount,200);assert.deepEqual(result.rewards.map(r=>r.itemID),[2574,15232,112]);assert.deepEqual(world.toJSON(),before);
 assert.equal(result.afterWorld.tileAt(3,2).fg,0);assert.equal(result.afterWorld.droppedObjects.filter(o=>o.itemID===112).reduce((sum,o)=>sum+o.count,0),200);
 world.lastDroppedObjectUID=0x7fffffff;assert.equal(stage().accepted,false);assert.equal(world.tileAt(3,2).fg,542);
 world.lastDroppedObjectUID=0;applyBasicTileAction(world.tileAt(30,0),lookup.byID.get(242),{world,playerUserID:2});assert.equal(stage().accepted,false);
});

test('reward wearables grant Speedy and the shared Silk Scarf double-jump/slow-fall powers',()=>{
 const ride=resolveWearableEffects({equipped:[2574]});assert.ok(ride.powers.includes('speedy'));
 for(const id of [10632,10634,15232]) {
  const result=resolveWearableEffects({equipped:[id]});
  assert.ok(result.charState&CHARACTER_STATE.DOUBLE_JUMP);assert.ok(result.char2State&CHARACTER_STATE_2.SLOW_FALL);
 }
});

const executable=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned native type-five constructor has no extra record',{skip:!existsSync(executable)},()=>{
 const binary=readFileSync(executable);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');
 let arm;for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x0100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
 assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+3*2),0xaa42c0);
});

test('all 50 recorded pots restore with source facing; edited tiles and repeat runs are preserved', PLANNER_PRESETS,()=>{
 const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));let total=0;
 for(const preset of presets){
  const {world,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup:lookup});
  assert.equal(report.substitutions.some(r=>r.originalID===542),false);
  const desired=world.toJSON(),saved=structuredClone(desired),rows=[];
  desired.tiles.forEach((tile,index)=>{if(tile.fg===542){total++;saved.tiles[index].fg=260;saved.tiles[index].flags&=~0x20;rows.push({x:index%world.width,y:Math.floor(index/world.width),layer:'fg',originalID:542,replacementID:260});}});
  const result=planPlannerRestoration(saved,desired,rows);assert.equal(result.restored.length,rows.length);assert.deepEqual(result.after,desired);assert.equal(planPlannerRestoration(result.after,desired,rows).restored.length,0);
  if(rows.length){const i=rows[0].x+rows[0].y*world.width;saved.tiles[i].bg=14;const edited=planPlannerRestoration(saved,desired,rows);assert.equal(edited.skipped.length,1);assert.equal(edited.after.tiles[i].bg,14);}
 }
 assert.equal(total,50);
});
