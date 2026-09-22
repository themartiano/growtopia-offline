import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { stageOrdinaryFistBreak } from '../src/loot-transactions.mjs';
import { planDestroyedTileLoot } from '../src/loot-drops.mjs';
import { blockGemAmount, stageTileGems } from '../src/gem-loot.mjs';
import { stageTemporaryConsumable, temporaryEffectsToJSON, temporaryEffectsFromJSON, activeTemporaryPowers } from '../src/temporary-effects.mjs';
import { resolveWearableEffects, XENONITE_FLAGS_2 } from '../src/wearable-effects.mjs';
import { buildPlayerInfoDialog } from '../src/player-info.mjs';
const lookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const block=lookup.byID.get(340),clover=lookup.byID.get(528);

test('Clover consumes one item, persists its 30-minute deadline, refreshes without stacking and shows status',()=>{
 const inventory=new Map([[528,2]]),r=stageTemporaryConsumable(inventory,new Map(),clover,{nowMs:1000});
 assert.equal(r.accepted,true);assert.equal(r.inventory.get(528),1);assert.equal(inventory.get(528),2);
 assert.equal(r.expiresAt,1801000);
 const effects=temporaryEffectsFromJSON(temporaryEffectsToJSON(r.effects),{nowMs:1800999});assert.deepEqual(activeTemporaryPowers(effects,{nowMs:1800999}),['lucky']);
 assert.deepEqual(activeTemporaryPowers(effects,{nowMs:1801000}),[]);
 const refreshed=stageTemporaryConsumable(r.inventory,r.effects,clover,{nowMs:2000});assert.equal(refreshed.effects.size,1);assert.equal(refreshed.expiresAt,1802000);
 assert.match(buildPlayerInfoDialog({temporaryEffects:r.effects,itemLookup:lookup,effectiveTemporaryPowers:['lucky']},{nowMs:1000}),/Lucky! - Lucky Clover - 30m 0s remaining/);
 assert.ok(resolveWearableEffects({temporaryPowers:['lucky']}).temporaryPowers.includes('lucky'));
 assert.equal(resolveWearableEffects({temporaryPowers:['lucky'],xenonite:{flags2:XENONITE_FLAGS_2.BLOCK_TEMPORARY_POWERUPS}}).temporaryPowers.includes('lucky'),false);
});

test('a successful luck roll yields the block, independently permits a seed, and preserves catalog exclusions',()=>{
 const loot=(item,seed=0)=>planDestroyedTileLoot(item,lookup,{sample:0.9,lucky:true,luckySeedSample:seed});
 assert.deepEqual(loot(block).rewards.map(r=>r.itemID),[340,341]);
 assert.deepEqual(loot(block,0.25).rewards.map(r=>r.itemID),[340]);
 for(const id of [242,6,542,528])assert.equal(loot(lookup.byID.get(id)).rewards.length,0);
 assert.equal(loot(block,NaN).accepted,false);
 assert.equal(planDestroyedTileLoot(block,lookup,{sample:0.9,lucky:false}).rewards.length,0);
});

test('lucky gems follow reference rarity thresholds and stack with Gemmin Juice without affecting trees or excluded blocks',()=>{
 const options={sample:0,bonusSample:0.9,amountSample:0.9999,lucky:true};
 assert.equal(blockGemAmount(lookup.byID.get(2),options),1);
 assert.equal(blockGemAmount(block,options),105);
 assert.equal(blockGemAmount(block,{...options,doubleChanceActive:true,doubleSample:0}),210);
 assert.equal(blockGemAmount({...block,rarity:998},{...options,doubleChanceActive:true,doubleSample:0}),2490);
 for(const id of [242,2478,341,528])assert.equal(blockGemAmount(lookup.byID.get(id),options),0);
 const world=LocalWorld.create('LUCK',40,24,{itemLookup:lookup});
 const gems=stageTileGems(world,3,2,2490,lookup);assert.equal(gems.accepted,true);assert.equal(gems.objects.reduce((s,o)=>s+o.count,0),2490);
 assert.equal(stageTileGems(world,3,2,2491,lookup).accepted,false);
});

test('ten-percent boundary stages item, seed and gems atomically; failed entropy or exhausted object IDs preserve the tile',()=>{
 const world=LocalWorld.create('LUCK',40,24,{itemLookup:lookup});world.tileAt(3,2).fg=340;
 const before=structuredClone(world.toJSON());
 const options={sample:0.9,luckyActive:true,luckySample:0.099999,luckySeedSample:0,gemAmountSample:0.99,positionSamples:[0.5,0.5,0.5,0.5]};
 const stage=extra=>stageOrdinaryFistBreak(world,3,2,lookup.byID.get(18),lookup,{...options,...extra});
 const r=stage({});assert.equal(r.accepted,true);assert.equal(r.gemAmount,105);assert.deepEqual(r.rewards.map(r=>r.itemID),[340,341,112]);assert.deepEqual(world.toJSON(),before);
 assert.equal(stage({luckySample:0.1}).gemAmount,20);assert.equal(stage({luckyActive:false,luckySample:0}).gemAmount,20);
 assert.equal(stage({luckySeedSample:NaN}).accepted,false);assert.equal(stage({positionSamples:[0.5,0.5]}).accepted,false);
 world.lastDroppedObjectUID=0x7fffffff;const snapshot=structuredClone(world.toJSON());assert.equal(stage({}).accepted,false);assert.deepEqual(world.toJSON(),snapshot);
});
