import test from 'node:test';
import assert from 'node:assert/strict';
import {planPlayerPull,resolvePullTarget} from '../src/player-pull.mjs';
function fixture(){
 const tiles=Array.from({length:20},()=>({fg:0,parent:0}));
 tiles[1]={fg:202,extra:{ownerUserID:1,accessIDs:[2]}};tiles[2].parent=1;
 const world={name:'PULL',width:5,height:4,tiles,tileAt(x,y){return tiles[x+y*5];}};
 const actor={userID:1,loggedIn:true,inWorld:true,worldName:'PULL',identityName:'Owner',x:96,y:64};
 const target={...actor,userID:3,identityName:'Guest',x:64,y:0};return{world,actor,target};
}
test('pull checks target coverage and live access rather than actor location or public editing',()=>{
 const {world,actor,target}=fixture();
 assert.deepEqual(planPlayerPull(world,actor,target),{accepted:true,x:96,y:64});
 assert.equal(planPlayerPull(world,{...actor,userID:2},target).accepted,true);
 world.tiles[1].extra.accessIDs=[];world.tiles[1].flags=0x80;
 assert.equal(planPlayerPull(world,{...actor,userID:2},target).reason,'target-access-required');
 assert.equal(planPlayerPull(world,actor,{...target,x:96}).accepted,false);
 assert.equal(planPlayerPull(world,{...actor,userID:2},{...target,userID:1}).accepted,false);
 world.tiles[1].extra.accessIDs=[2];
 assert.equal(planPlayerPull(world,{...actor,userID:2},{...target,userID:1}).reason,'lock-owner-protected');
 assert.deepEqual([actor.x,target.x],[96,64]);
});
test('pull rejects stale worlds, self and invalid destinations',()=>{
 const {world,actor,target}=fixture();
 assert.equal(planPlayerPull(world,actor,actor).reason,'self');
 for(const patch of [{inWorld:false},{loggedIn:false},{worldName:'OTHER'}])assert.equal(planPlayerPull(world,actor,{...target,...patch}).accepted,false);
 for(const x of [-1,160,NaN,Infinity])assert.equal(planPlayerPull(world,{...actor,x},target).accepted,false);
 world.tiles[2].fg=6;assert.equal(planPlayerPull(world,actor,target).accepted,false);
 world.tiles[4]={fg:242,extra:{ownerUserID:1}};assert.equal(planPlayerPull(world,actor,target).accepted,true);
});
test('pull command resolves exact handles before unique prefixes and rejects ambiguous or absent targets',()=>{
 const {actor,target}=fixture(),other={...target,userID:4,identityName:'GuestTwo'};
 assert.equal(resolvePullTarget(actor,[target,other],'gUeSt').target,target);
 assert.match(resolvePullTarget(actor,[target,other],'gue').reason,/More than one/);
 assert.equal(resolvePullTarget(actor,[target],'gue').target,target);
 assert.equal(resolvePullTarget(actor,[target],'owner').reason,'Ouch!');
 assert.match(resolvePullTarget(actor,[{...target,worldName:'OTHER'}],'Guest').reason,/not in/);
});
test('kick target resolution keeps action-specific usage and self-kick responses without selecting self',()=>{
 const {actor,target}=fixture();
 assert.match(resolvePullTarget(actor,[actor,target],'','kick').reason,/Usage: \/kick/);
 assert.match(resolvePullTarget(actor,[actor,target],'Owner','kick').reason,/boot to the backside/);
 assert.equal(resolvePullTarget(actor,[target],'guest','kick').target,target);
 assert.match(resolvePullTarget({...actor,inWorld:false},[target],'guest','kick').reason,/Enter a world/);
});
