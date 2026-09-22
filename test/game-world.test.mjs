import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { sanitizeGameTileExtra } from '../src/game-tile-extra.mjs';
import { startGameWorld, punchGameBlock, takeGameFlag, enterGameGoal, dieInGameWorld, stopGameWorld, advanceGameWorld, hitGamePlayer } from '../src/game-world.mjs';
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const rules=(overrides={})=>({teams:2,lives:3,timeSeconds:60,goalScore:0,minTeamSize:1,maxTeamSize:0,playerHits:3,blockHits:2,points:{kill:5,lastStanding:50,goal:2,flag:10,smash:1,die:-2},respawnOnScore:false,resetOnScore:false,ownerPlays:true,lateJoins:false,smashEnemyBlocks:true,smashOwnBlocks:false,...overrides});
function fixture(overrides={}){
 const world=LocalWorld.create('MATCH',40,24,{itemLookup});
 for(const [x,y,id,team] of [[3,2,1618,1],[4,2,1622,1],[5,2,1658,0],[6,2,1656,0],[7,2,1616,1],[8,2,5992,1],[9,2,5998,0]])Object.assign(world.tileAt(x,y),{fg:id,extra:sanitizeGameTileExtra({team})});
 const start=startGameWorld(world,rules(overrides),[{userID:1,staged:false},{userID:2,staged:false}],1,1000);assert.equal(start.accepted,true);return {world,state:start.state};
}
const index=(x,y=2)=>x+y*40;
const player=(result,id=1)=>result.state.match.players.find(p=>p.userID===id);

test('native game tiles persist team bytes through real world codecs without changing ordinary placement support',()=>{
 const {world}=fixture();const bytes=world.serializeTile(3,2);assert.equal(bytes.toString('hex'),'52060000000001001001');
 const copy=LocalWorld.fromJSON(world.toJSON(),{itemLookup});assert.deepEqual(copy.toJSON(),world.toJSON());assert.deepEqual(copy.serialize(),world.serialize());
 assert.equal(itemLookup.byID.get(1618).restoreTime,2);
});
test('match breaking uses shared hit count and own/enemy rules, creates no inventory or ground reward, and preserves inputs',()=>{
 const {world,state}=fixture(),before=world.toJSON(),beforeState=structuredClone(state);
 assert.equal(punchGameBlock(world,state,2,3,2,1001).reason,'game-block-team-protected');
 const first=punchGameBlock(world,state,1,3,2,1001);assert.equal(first.world.tiles[index(3)].fg,1618);
 const second=punchGameBlock(first.world,first.state,1,3,2,1002);assert.equal(second.world.tiles[index(3)].fg,1620);assert.equal(player(second).score,1);
 assert.deepEqual(second.world.droppedObjects,before.droppedObjects);assert.equal(Object.hasOwn(second,'inventory'),false);
 assert.deepEqual(world.toJSON(),before);assert.deepEqual(state,beforeState);
 assert.equal(punchGameBlock(second.world,second.state,1,3,2,1003).reason,'not-active-game-block');
 const restored=LocalWorld.fromJSON(second.world,{itemLookup});assert.equal(restored.serializeTile(3,2).readUInt16LE(0),1620);assert.equal(restored.tileAt(3,2).extra.team,1);
});
test('game block damage heals at the catalogue deadline, and zero block hits prevents damage',()=>{
 let {world,state}=fixture();let result=punchGameBlock(world,state,1,3,2,1001);
 result=punchGameBlock(result.world,result.state,1,3,2,3001);assert.equal(result.world.tiles[index(3)].fg,1618);assert.equal(result.state.blockHits[index(3)].hits,1);
 result=punchGameBlock(result.world,result.state,1,3,2,3002);assert.equal(result.world.tiles[index(3)].fg,1620);
 ({world,state}=fixture({blockHits:0}));assert.equal(punchGameBlock(world,state,1,3,2,1001).reason,'game-block-indestructible');
});
test('flag taking is exclusive, enemy-only and position checked; state uses missing source without inventory transfer',()=>{
 const {world,state}=fixture();assert.equal(takeGameFlag(world,state,2,index(4),4,2,1001).reason,'game-flag-unavailable');
 assert.equal(takeGameFlag(world,state,1,index(4),3,2,1001).reason,'game-flag-out-of-reach');
 const taken=takeGameFlag(world,state,1,index(4),4,2,1001);assert.equal(taken.world.tiles[index(4)].fg,1624);assert.equal(taken.state.flags[0].carrierUserID,1);assert.equal(taken.state.flags[0].status,'carried');
 assert.equal(takeGameFlag(taken.world,taken.state,1,index(4),4,2,1002).reason,'game-flag-unavailable');
 assert.equal(takeGameFlag(taken.world,taken.state,1,index(8),8,2,1002).reason,'game-flag-already-carried');assert.deepEqual(world.droppedObjects,taken.world.droppedObjects);
});
test('goals score once per entry and can score again after leaving, without awarding an enemy goal',()=>{
 const {world,state}=fixture();let result=enterGameGoal(world,state,1,5,2,1001);assert.equal(player(result).score,2);
 result=enterGameGoal(result.world,result.state,1,5,2,1002);assert.equal(result.changed,false);assert.equal(player(result).score,2);
 result=enterGameGoal(result.world,result.state,1,5,3,1003);assert.equal(result.changed,true);
 result=enterGameGoal(result.world,result.state,1,5,2,1004);assert.equal(player(result).score,4);
 result=enterGameGoal(result.world,result.state,2,5,2,1005);assert.equal(player(result,2).score,0);
});
test('delivery accounts goal and flag in one transition before the win test; captured flag stays missing until reset',()=>{
 const {world,state}=fixture({goalScore:10});const taken=takeGameFlag(world,state,1,index(4),4,2,1001);
 const scored=enterGameGoal(taken.world,taken.state,1,5,2,1002);assert.equal(player(scored).score,12);assert.equal(scored.state.match.status,'finished');assert.equal(scored.world.tiles[index(4)].fg,1622);assert.equal(scored.state.flags[0].status,'home');
 const endless=fixture();let r=takeGameFlag(endless.world,endless.state,1,index(4),4,2,1001);r=enterGameGoal(r.world,r.state,1,5,2,1002);assert.equal(r.state.flags[0].status,'captured');assert.equal(r.world.tiles[index(4)].fg,1624);
 r=enterGameGoal(r.world,r.state,1,5,2,1003);assert.equal(player(r).score,12);
});
test('flag and Bunny egg delivery require the corresponding goal family',()=>{
 const {world,state}=fixture();let r=takeGameFlag(world,state,1,index(8),8,2,1001);r=enterGameGoal(r.world,r.state,1,5,2,1002);assert.equal(player(r).score,2);assert.equal(r.state.flags[1].status,'carried');
 r=enterGameGoal(r.world,r.state,1,9,2,1003);assert.equal(player(r).score,14);assert.equal(r.state.flags[1].status,'captured');assert.equal(r.world.tiles[index(8)].fg,5994);
});
test('death drops a carried flag at the death position without overwriting any foreground, and it can be recovered',()=>{
 const {world,state}=fixture();let r=takeGameFlag(world,state,1,index(4),4,2,1001);r=dieInGameWorld(r.world,r.state,1,2,3,2,1002);
 assert.equal(player(r).lives,2);assert.equal(r.state.flags[0].status,'dropped');assert.equal(r.world.tiles[index(3)].fg,1618);assert.equal(r.state.flags[0].x,3);
 assert.equal(takeGameFlag(r.world,r.state,1,index(4),4,2,1003).reason,'game-flag-out-of-reach');r=takeGameFlag(r.world,r.state,1,index(4),3,2,1003);assert.equal(r.state.flags[0].status,'carried');
});
test('reset-on-score restores game foregrounds and flags while retaining score, water, background and objects',()=>{
 const {world,state}=fixture({resetOnScore:true});world.tileAt(3,2).bg=14;world.tileAt(3,2).flags|=1024;
 let r=takeGameFlag(world,state,1,index(4),4,2,1001);r=punchGameBlock(r.world,r.state,1,3,2,1002);r=punchGameBlock(r.world,r.state,1,3,2,1003);
 assert.equal(player(r).score,1);assert.equal(r.world.tiles[index(3)].fg,1618);assert.equal(r.world.tiles[index(3)].bg,14);assert.equal(r.world.tiles[index(3)].flags&1024,1024);assert.equal(r.world.tiles[index(4)].fg,1622);assert.equal(r.state.flags[0].carrierUserID,null);
 assert.deepEqual(r.state.blockHits,{});assert.deepEqual(r.state.goalContacts,{});
});
test('manual stop and deadline restore only owned foregrounds; a conflicting replacement fails atomically',()=>{
 const {world,state}=fixture();let r=takeGameFlag(world,state,1,index(4),4,2,1001);r.world.tiles[index(4)].bg=14;r.world.tiles[index(4)].flags|=1024;
 const stopped=stopGameWorld(r.world,r.state);assert.equal(stopped.world.tiles[index(4)].fg,1622);assert.equal(stopped.world.tiles[index(4)].bg,14);assert.equal(stopped.world.tiles[index(4)].flags&1024,1024);assert.equal(stopped.state.match.status,'finished');
 const timed=advanceGameWorld(r.world,r.state,61000);assert.equal(timed.state.match.status,'finished');assert.equal(timed.world.tiles[index(4)].fg,1622);
 r.world.tiles[index(4)].fg=2;const before=structuredClone(r.world);assert.equal(stopGameWorld(r.world,r.state).reason,'game-world-changed');assert.deepEqual(r.world,before);
});
test('expired actions only settle the match; they never take flags, damage blocks or score after time',()=>{
 const {world,state}=fixture();for(const action of [()=>takeGameFlag(world,state,1,index(4),4,2,61000),()=>punchGameBlock(world,state,1,3,2,61000),()=>enterGameGoal(world,state,1,5,2,61000)]){
  const result=action();assert.equal(result.state.match.status,'finished');assert.equal(player(result).score,0);assert.equal(result.world.tiles[index(4)].fg,1622);assert.equal(result.world.tiles[index(3)].fg,1618);
 }
});
test('a source containing unrecovered temporary tiles cannot start a second match',()=>{
 const {world}=fixture();world.tileAt(3,2).fg=1620;assert.equal(startGameWorld(world,rules(),[{userID:1,staged:false},{userID:2,staged:false}],1,1000).reason,'game-world-needs-recovery');
});

test('configured player hit count awards one death, drops the flag and resets victim damage',()=>{
 const {world,state}=fixture();let r=takeGameFlag(world,state,1,index(4),4,2,1001);
 for(let hit=1;hit<=2;hit++){r=hitGamePlayer(r.world,r.state,2,1,10,2,1001+hit);assert.equal(player(r).hits,hit);assert.equal(player(r).lives,3);assert.equal(player(r).lastPuncherUserID,2);}
 r=hitGamePlayer(r.world,r.state,2,1,10,2,1004);assert.equal(player(r).lives,2);assert.equal(player(r).hits,0);assert.equal(player(r).score,-2);assert.equal(player(r,2).score,5);assert.equal(r.state.flags[0].status,'dropped');assert.equal(r.state.flags[0].x,10);
});
test('disabled player damage, inactive players and self/team punches leave the match untouched',()=>{
 let {world,state}=fixture({playerHits:0});assert.equal(hitGamePlayer(world,state,2,1,10,2,1001).reason,'game-player-damage-disabled');
 ({world,state}=fixture());const before=structuredClone(state);assert.equal(hitGamePlayer(world,state,1,1,10,2,1001).reason,'game-friendly-player');assert.equal(hitGamePlayer(world,state,3,1,10,2,1001).reason,'game-player-inactive');assert.deepEqual(state,before);
 state.match.players[1].team=0;assert.equal(hitGamePlayer(world,state,2,1,10,2,1001).reason,'game-friendly-player');
});
test('a mid-match world and runtime round trip keeps a carried flag and partial damage recoverable',()=>{
 const {world,state}=fixture();let r=takeGameFlag(world,state,1,index(4),4,2,1001);r=punchGameBlock(r.world,r.state,1,3,2,1002);
 const reloadedWorld=LocalWorld.fromJSON(JSON.parse(JSON.stringify(r.world)),{itemLookup}),reloadedState=JSON.parse(JSON.stringify(r.state));
 r=punchGameBlock(reloadedWorld,reloadedState,1,3,2,1003);assert.equal(r.world.tiles[index(3)].fg,1620);assert.equal(r.state.flags[0].carrierUserID,1);
 r=stopGameWorld(r.world,r.state);assert.equal(r.world.tiles[index(3)].fg,1618);assert.equal(r.world.tiles[index(4)].fg,1622);assert.equal(r.state.flags[0].carrierUserID,null);
});
