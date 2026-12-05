import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validateGameRules, assignGamePlayers, createGameMatch, scoreGameEvent, gamePlayerDeath, advanceGameMatch, gameBlockPunchRule, gameScoreStandings, scoreGameEvents } from '../src/game-rules.mjs';
import { sanitizeGameTileExtra, serializeGameTileExtra } from '../src/game-tile-extra.mjs';
import { REFERENCE_APP } from "./fixtures.mjs";
const rules=(overrides={})=>({teams:2,lives:3,timeSeconds:60,goalScore:100,minTeamSize:1,maxTeamSize:0,playerHits:3,blockHits:4,points:{kill:5,lastStanding:50,goal:2,flag:10,smash:1,die:-2},respawnOnScore:false,resetOnScore:false,ownerPlays:true,lateJoins:false,smashEnemyBlocks:true,smashOwnBlocks:false,...overrides});
const candidates=(count=4)=>Array.from({length:count},(_,i)=>({userID:i+1,staged:false}));
const match=(overrides={})=>createGameMatch(rules(overrides),candidates(),1,1000).match;

test('rules accept signed point values and zero-disabled limits, rejecting incomplete and out-of-range inputs',()=>{
 assert.equal(validateGameRules(rules()).accepted,true);
 assert.equal(validateGameRules(rules({lives:0,timeSeconds:0,goalScore:0,maxTeamSize:0,blockHits:0,playerHits:0,teams:0})).accepted,true);
 for(const overrides of [{teams:5},{lives:101},{playerHits:21},{timeSeconds:-1},{minTeamSize:5,maxTeamSize:4},{respawnOnScore:1},{points:{}},{blockHits:NaN},{timeSeconds:1.5}])assert.equal(validateGameRules(rules(overrides)).accepted,false);
 assert.equal(validateGameRules({}).accepted,false);
 const raw=rules();const validated=validateGameRules(raw);validated.rules.points.kill=1000;assert.equal(raw.points.kill,5);
});
test('staging takes selection priority, explicit colors win, automatic slots balance, owner can watch',()=>{
 const players=[...candidates(4),{userID:5,staged:true,team:1},{userID:6,staged:true,team:0}];
 const assigned=assignGamePlayers(rules({maxTeamSize:2,ownerPlays:false}),players,1);
 assert.equal(assigned.accepted,true);assert.deepEqual(assigned.players.map(p=>[p.userID,p.team]),[[5,1],[6,0],[2,0],[3,1]]);assert.deepEqual(assigned.excludedUserIDs,[1,4]);
 assert.equal(assignGamePlayers(rules({minTeamSize:3}),players.slice(0,4),1).reason,'game-needs-players');
 assert.equal(assignGamePlayers(rules(),[{userID:1,staged:false},{userID:1,staged:false}],1).accepted,false);
 assert.equal(assignGamePlayers(rules(),[],1).accepted,false);
});
test('free-for-all uses native grey team but tracks individual scores; unlimited lives are not zero lives',()=>{
 let m=match({teams:0,lives:0,timeSeconds:0,goalScore:0});assert.ok(m.players.every(p=>p.team===4&&p.lives===null));assert.equal(m.deadlineMs,null);
 const result=scoreGameEvent(m,2,'flag',2000);assert.deepEqual(gameScoreStandings(result.match),[{id:2,score:10},{id:1,score:0},{id:3,score:0},{id:4,score:0}]);
 for(let i=0;i<200;i++){const next=gamePlayerDeath(m,1,null,2000);assert.equal(next.match.players[0].lives,null);assert.equal(next.match.status,'running');m=next.match;}assert.equal(m.players[0].score,-400);
});
test('team points aggregate before score victory and tied timer outcomes retain every tied side',()=>{
 let m=match({goalScore:4});m=scoreGameEvent(m,1,'goal',2000).match;assert.equal(m.status,'running');m=scoreGameEvent(m,3,'goal',2000).match;assert.equal(m.status,'finished');assert.deepEqual(m.outcome.winners,[0]);assert.equal(m.outcome.reason,'score');
 const tied=advanceGameMatch(match(),61000);assert.equal(tied.match.status,'finished');assert.deepEqual(tied.match.outcome.winners,[0,1]);assert.deepEqual(tied.effects,['restore-game-tiles']);
});
test('deadline is inclusive and scores arriving at expiry cannot race the timer or mutate the old match',()=>{
 const m=match(),before=structuredClone(m);assert.equal(advanceGameMatch(m,60999).changed,false);
 const result=scoreGameEvent(m,1,'flag',61000);assert.equal(result.match.status,'finished');assert.equal(result.match.players[0].score,0);assert.deepEqual(m,before);
 assert.equal(scoreGameEvent(result.match,1,'flag',61001).reason,'game-not-running');assert.equal(advanceGameMatch(m,999).reason,'invalid-game-clock');
});
test('positive score respawn does not cost a life or award death points; reset is a separate requested effect',()=>{
 const m=match({respawnOnScore:true,resetOnScore:true});const scored=scoreGameEvent(m,1,'goal',2000);
 assert.deepEqual(scored.effects,[{type:'respawn',userID:1,loseLife:false},'reset-players-and-game-tiles']);assert.equal(scored.match.players[0].lives,3);assert.equal(scored.match.players[0].score,2);
 const negative=scoreGameEvent(m,1,'die',2000);assert.deepEqual(negative.effects,['reset-players-and-game-tiles']);assert.equal(negative.match.players[0].lives,3);
});
test('block rules enforce own/enemy switches and configured hit count including indestructible zero',()=>{
 assert.deepEqual(gameBlockPunchRule(rules(),0,1),{accepted:true,requiredHits:4,points:1});assert.equal(gameBlockPunchRule(rules(),0,0).reason,'game-block-team-protected');
 assert.equal(gameBlockPunchRule(rules({smashOwnBlocks:true}),0,0).accepted,true);assert.equal(gameBlockPunchRule(rules({blockHits:0}),0,1).reason,'game-block-indestructible');
 assert.equal(gameBlockPunchRule(rules(),5,0).accepted,false);
});
test('a death applies victim penalty and last-puncher credit once; exhaustion eliminates and cannot replay',()=>{
 const m=match({lives:1,goalScore:0}),before=structuredClone(m);
 const result=gamePlayerDeath(m,1,2,2000);assert.equal(result.match.players[0].score,-2);assert.equal(result.match.players[1].score,5);assert.equal(result.match.players[0].lives,0);assert.deepEqual(m,before);
 assert.ok(result.effects.some(e=>e.type==='eliminate'&&e.userID===1));assert.equal(gamePlayerDeath(result.match,1,2,2001).reason,'game-player-inactive');
 const self=gamePlayerDeath(m,1,1,2000);assert.equal(self.match.players[0].score,-2);
});
test('kill points request a scoring respawn without consuming the killer life, and deaths trigger score reset',()=>{
 const result=gamePlayerDeath(match({respawnOnScore:true,resetOnScore:true}),1,2,2000);
 assert.ok(result.effects.some(e=>e.type==='respawn'&&e.userID===2&&e.loseLife===false));
 assert.ok(result.effects.includes('reset-players-and-game-tiles'));assert.equal(result.match.players[1].lives,3);assert.equal(result.match.players[0].lives,2);
});
test('last-puncher credit survives the puncher dying first',()=>{
 const m=match({lives:1,goalScore:0});m.players[1].lives=0;
 const result=gamePlayerDeath(m,1,2,2000);assert.equal(result.match.players[1].score,5);
});
test('last-standing points credit a team once, not once for each survivor',()=>{
 let m=match({lives:1,goalScore:0});m=gamePlayerDeath(m,1,null,2000).match;assert.equal(m.status,'running');m=gamePlayerDeath(m,3,null,2001).match;
 assert.equal(m.status,'finished');assert.equal(m.outcome.reason,'last-standing');assert.deepEqual(m.outcome.winners,[1]);assert.equal(gameScoreStandings(m)[0].score,50);
});
test('score arithmetic fails atomically before exceeding exact integer precision',()=>{
 const m=match({teams:0,goalScore:0});m.players[0].score=Number.MAX_SAFE_INTEGER;const before=structuredClone(m);
 assert.equal(scoreGameEvent(m,1,'flag',2000).reason,'game-score-overflow');assert.deepEqual(m,before);
});
test('native game tile extra16 has one team byte, defaults to grey and never accepts arbitrary teams',()=>{
 for(let team=0;team<=4;team++)assert.deepEqual(serializeGameTileExtra({team}),Buffer.from([16,team]));
 for(const team of [-1,5,'1',Infinity])assert.deepEqual(sanitizeGameTileExtra({team}),{kind:'game-tile',team:4});
});
const exe=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned client type52 constructor and extra16 codec establish team default and one-byte payload',{skip:!existsSync(exe)},()=>{
 const binary=readFileSync(exe);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');let arm;
 for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
 assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+50*2),0xaa3e88);assert.equal(0xaa01f8+4*arm.readUInt16LE(0x12be340+15*2),0xaa0334);
 for(const [offset,hex] of [[0xaa3e88,'08028052'],[0xaa3e90,'88008052'],[0xaa3e94,'68820139'],[0xaa0340,'89820191'],[0xaa0bf0,'49014039'],[0xaa0bfc,'08050011']])assert.equal(arm.subarray(offset,offset+4).toString('hex'),hex);
});

test('combined scoring checks the complete result and preserves positive-score effects even when awards cancel',()=>{
 const base=match({goalScore:5,respawnOnScore:true,resetOnScore:true,points:{...rules().points,goal:10,flag:-10}});
 const result=scoreGameEvents(base,1,['goal','flag'],2000);assert.equal(result.match.status,'running');assert.equal(result.match.players[0].score,0);assert.equal(result.changed,true);
 assert.ok(result.effects.some(e=>e.type==='respawn'&&e.loseLife===false));assert.ok(result.effects.includes('reset-players-and-game-tiles'));
 assert.equal(scoreGameEvents(base,1,['goal','goal'],2000).reason,'invalid-game-event');
});
