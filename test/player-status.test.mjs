import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPlayerStatus} from '../src/player-status.mjs';
import {activateTemporaryEffect} from '../src/temporary-effects.mjs';
const player=()=>({loggedIn:true,inWorld:true,worldName:'LAB',displayName:'Alice',x:95,y:129,inventory:new Map([[2,200]])});
test('status reports actual capacity, tile coordinates, live population and newest-first private history without mutation',()=>{
 const p=player(),history={schema:1,recent:['OLD','LAB']},before=structuredClone([p,history]);
 const text=buildPlayerStatus(p,[p,{...player(),displayName:'Bob'},{...player(),worldName:'ELSE'},{...player(),loggedIn:false},{...player(),inWorld:false}],{history,formattedName:'`4Dr. Alice``'});
 assert.match(text,/Dr\. Alice/);assert.match(text,/LAB \(2, 4\) \(2 people\)/);assert.match(text,/Backpack slots: 500 \(1 item types held\)/);assert.match(text,/Last visited: LAB, OLD/);assert.deepEqual([p,history],before);
 p.inWorld=false;assert.match(buildPlayerStatus(p,[p],{history}),/World selector \(0 people\)/);p.loggedIn=false;assert.equal(buildPlayerStatus(p,[]),null);
});
test('status samples timed expiry, world suppression and mapped powers',()=>{
 const p=player();p.temporaryEffects=activateTemporaryEffect(new Map(),{id:196,type:8},{nowMs:1000}).effects;
 p.characterProfile={temporaryPowers:[],powers:['doubleJump','doubleJump','blueSkin']};
 const before=structuredClone(p);assert.match(buildPlayerStatus(p,[p],{nowMs:2000}),/Blue skin \(59m 59s left\) \(blocked in this world\)/);assert.match(buildPlayerStatus(p,[p],{nowMs:2000}),/Equipment\/world powers: Double Jump/);
 assert.doesNotMatch(buildPlayerStatus(p,[p],{nowMs:3601000}),/Blue skin/);assert.deepEqual(p,before);
});
