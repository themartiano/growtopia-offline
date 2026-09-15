import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyFriendships, validateFriendships, planFriendshipChange, planFriendLastSeen, friendLastSeenLabel } from "../src/friendships.mjs";
import { LocalFriendshipStore } from "../src/friendship-store.mjs";
import { createFriendNotifications } from "../src/friend-notifications.mjs";

test("friend last seen migrates unknown legacy times and formats reference unit boundaries",()=>{
 const old={schema:1,pairs:[{users:[1,2],settings:[{mute:true,blockTrade:false},{mute:false,blockTrade:true}]}]};
 const migrated=validateFriendships(old);assert.deepEqual(migrated.pairs[0].lastSeen,[null,null]);assert.equal(old.schema,1);
 for(const [seconds,label] of [[0,"0s"],[59,"59s"],[60,"1m"],[3599,"59m"],[3600,"1h"],[86399,"23h"],[86400,"1d"],[172800,"2d"]])assert.equal(friendLastSeenLabel(100,100+seconds),label);
 assert.equal(friendLastSeenLabel(null,100),null);assert.equal(friendLastSeenLabel(200,100),"0s");
 for(const lastSeen of [Array(2),[],[1],[null,-1],[0,1.1],["1",0],[0,Infinity]])assert.throws(()=>validateFriendships({...migrated,pairs:[{...migrated.pairs[0],lastSeen}]}));
});
test("logout observations update only observing friends and removal clears timestamps",()=>{
 let state=planFriendshipChange(emptyFriendships(),1,2,"add",null,100).state;
 state=planFriendshipChange(state,1,3,"add",null,101).state;
 const result=planFriendLastSeen(state,1,[2,4],150);assert.deepEqual(result.state.pairs[0].lastSeen,[100,150]);assert.deepEqual(result.state.pairs[1].lastSeen,[101,101]);assert.deepEqual(state.pairs[0].lastSeen,[100,100]);
 assert.equal(planFriendLastSeen(result.state,1,[2],150).changed,false);
 const removed=planFriendshipChange(result.state,1,2,"remove").state;
 assert.deepEqual(planFriendshipChange(removed,1,2,"add",null,200).state.pairs[0].lastSeen,[200,200]);
});
test("last seen survives reload and failed atomic writes preserve both settings and observations",t=>{
 const directory=mkdtempSync(join(tmpdir(),"growtopia-last-seen-"));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 let now=100;const store=new LocalFriendshipStore(directory,{now:()=>now});store.change(1,2,"add");
 now=160;store.recordLogout(2,[1]);assert.deepEqual(new LocalFriendshipStore(directory).load().pairs[0].lastSeen,[160,100]);
 const before=readFileSync(store.path,"utf8");mkdirSync(`${store.path}.tmp`);now=200;assert.throws(()=>store.recordLogout(2,[1]));assert.equal(readFileSync(store.path,"utf8"),before);
 rmSync(`${store.path}.tmp`,{recursive:true});store.recordLogout(2,[1]);assert.deepEqual(store.load().pairs[0].lastSeen,[200,100]);
 const legacy=JSON.parse(before);legacy.schema=1;delete legacy.pairs[0].lastSeen;writeFileSync(store.path,JSON.stringify(legacy));assert.deepEqual(store.load().pairs[0].lastSeen,[null,null]);
 store.recordLogout(2,[1]);assert.equal(JSON.parse(readFileSync(store.path)).schema,2);
});
test("notifications-disabled observers still save last seen before feedback, and failed saves emit nothing",()=>{
 const state=planFriendshipChange(emptyFriendships(),1,2,"add").state;
 const players=[1,2,3].map(userID=>({userID,connectionID:String(userID),identityName:String(userID),loggedIn:true})),events=[];
 let fail=false;
 const controller=createFriendNotifications({store:{load:()=>state,options:()=>({notifications:false}),recordLogout:(id,observers)=>{if(fail)throw Error("disk full");events.push([id,observers]);}},players:()=>players,connected:()=>true,send:()=>events.push("text"),sound:()=>events.push("sound")});
 players.forEach(p=>controller.enter(p));controller.disconnect(players[1]);assert.deepEqual(events,[[2,[1]]]);
 controller.enter(players[1]);events.length=0;fail=true;assert.throws(()=>controller.disconnect(players[1]),/disk full/);assert.deepEqual(events,[]);
});
