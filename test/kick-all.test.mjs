import test from 'node:test';
import assert from 'node:assert/strict';
import { createKickAllController, KICK_ALL_DELAY_MS, KICK_ALL_COOLDOWN_MS } from '../src/kick-all.mjs';
function fixture() {
 const world={name:'WORLD',tiles:[{fg:242,extra:{ownerUserID:1,accessIDs:[2]}}]};
 const make=id=>({userID:id,connectionID:id,loggedIn:true,inWorld:true,worldName:'WORLD',world});
 const actor=make(1),admin=make(2),guest=make(3),players=[actor,admin,guest],jobs=[],kicked=[],announced=[];
 let now=1000;
 const request=createKickAllController({players:()=>players,kick:(a,p)=>kicked.push(p.userID),announce:()=>announced.push(true),now:()=>now,schedule:(fn,ms)=>jobs.push({fn,ms})});
 return {world,actor,admin,guest,players,jobs,kicked,announced,request,setTime:value=>{now=value;}};
}
test('kickall delays five seconds, protects current roles and resolves occupants at execution',()=>{
 const f=fixture();assert.equal(f.request(f.actor).accepted,true);assert.equal(f.jobs[0].ms,KICK_ALL_DELAY_MS);assert.deepEqual(f.kicked,[]);
 f.players.push({...f.guest,userID:4});f.world.tiles[0].extra.accessIDs.push(3);
 f.jobs[0].fn();assert.deepEqual(f.kicked,[4]);f.jobs[0].fn();assert.deepEqual(f.kicked,[4]);
});
test('cooldown is shared by world admins and ends at exactly ten minutes',()=>{
 const f=fixture();f.request(f.actor);assert.equal(f.request(f.admin).reason,'cooldown');
 f.setTime(1000+KICK_ALL_COOLDOWN_MS-1);assert.equal(f.request(f.actor).remainingMs,1);
 f.setTime(1000+KICK_ALL_COOLDOWN_MS);assert.equal(f.request(f.actor).accepted,true);
 assert.equal(f.jobs.length,2);assert.equal(f.announced.length,2);
});
test('departure, missing live connection, authority removal and ownership changes cancel pending actions',()=>{
 for(const change of [f=>f.request.cancel(f.actor),f=>f.players.shift(),f=>{f.actor.worldName='OTHER';},f=>{f.world.tiles[0].extra.ownerUserID=9;},f=>{f.world.tiles[0].fg=2;}]){
  const f=fixture();f.request(f.actor);change(f);f.jobs[0].fn();assert.deepEqual(f.kicked,[]);
 }
 const f=fixture();f.request(f.admin);f.world.tiles[0].extra.accessIDs=[];f.jobs[0].fn();assert.deepEqual(f.kicked,[]);
});
test('public and area-lock access cannot start kickall; other worlds and departed players are untouched',()=>{
 const f=fixture();f.world.tiles[0].flags=0x80;assert.equal(f.request(f.guest).accepted,false);
 f.request(f.actor);f.guest.worldName='OTHER';f.jobs[0].fn();assert.deepEqual(f.kicked,[]);
 f.world.tiles[0].fg=202;assert.equal(f.request(f.actor).accepted,false);
});
