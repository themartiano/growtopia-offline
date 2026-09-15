import assert from "node:assert/strict";
import test from "node:test";
import { createFriendMenus } from "../src/friend-menus.mjs";
import { emptyFriendships, planFriendshipChange, friendshipSettings } from "../src/friendships.mjs";
function fixture(){
 let locationShared=true;
 let state=planFriendshipChange(emptyFriendships(),1,2,"add").state, fail=false;
 state=planFriendshipChange(state,1,3,"add").state;
 const a={userID:1,connectionID:"a",loggedIn:true,inWorld:true,worldName:"LAB"},b={userID:2,connectionID:"b",loggedIn:true,inWorld:true,worldName:"OTHER"},events=[];
 const controller=createFriendMenus({store:{load:()=>state,change:(...args)=>{if(fail)throw Error("disk full");const r=planFriendshipChange(state,...args);state=r.state;events.push(["save"]);return r;}},identities:()=>[{userID:1,name:"Alice"},{userID:2,name:"Bob"},{userID:3,name:"Offline"}],players:()=>[a,b],send:(p,...v)=>events.push([p.userID,...v]),sendMessage:(p,id,message)=>events.push([p.userID,"message",id,message]),warp:(p,world)=>events.push([p.userID,"warp",world]),options:()=>({showLocation:locationShared}),fatal:e=>events.push(["fatal",e.message])});
 const dialog=()=>events.findLast(e=>e[0]===1&&e[1]==="OnDialogRequest")[2];
 const reply=(clicked,override={})=>{const text=dialog();controller.handle(a,{action:"dialog_return",dialog_name:/end_dialog\|([^|]+)/.exec(text)[1],friend_token:/embed_data\|friend_token\|([^\n]+)/.exec(text)[1],buttonClicked:clicked,...override});};
 const detail=()=>{controller.handle(a,{action:"friends"});reply("friend_2");};
 return {a,b,events,controller,reply,dialog,detail,state:()=>state,hide:()=>{locationShared=false;},fail:()=>{fail=true;}};
}

test("friends menu shows online and offline views and confirms directional settings",()=>{
 const f=fixture();f.controller.handle(f.a,{action:"friends"});assert.match(f.dialog(),/1 of 2 Friends Online/);assert.doesNotMatch(f.dialog(),/friend_3/);
 f.reply("friend_all");assert.match(f.dialog(),/friend_3\|Offline \(offline\)/);
 f.reply("friend_2");f.reply("mute");assert.equal(friendshipSettings(f.state(),1,2).mute,false);
 f.reply("back");assert.equal(friendshipSettings(f.state(),1,2).mute,false);
 f.reply("mute");f.reply("confirm",{friend_token:"forged"});assert.equal(friendshipSettings(f.state(),1,2).mute,false);
 f.reply("confirm");assert.equal(friendshipSettings(f.state(),1,2).mute,true);assert.equal(friendshipSettings(f.state(),2,1).mute,false);
 f.reply("block_trade");f.reply("confirm");assert.equal(friendshipSettings(f.state(),1,2).blockTrade,true);
});

test("friend removal changes both sides after confirmation, rejects replay and clears expired contexts",()=>{
 const f=fixture();f.detail();f.reply("remove");const old=f.dialog();f.controller.cancel(f.a);f.reply("confirm");assert.ok(friendshipSettings(f.state(),1,2));
 f.detail();f.reply("remove");f.reply("confirm");assert.equal(friendshipSettings(f.state(),1,2),null);assert.equal(friendshipSettings(f.state(),2,1),null);assert.ok(friendshipSettings(f.state(),1,3));
 const save=f.events.findIndex(e=>e[0]==="save"),alert=f.events.findIndex(e=>e[0]===2&&e[1]==="OnConsoleMessage");assert.ok(save<alert);
 const count=f.events.length;f.controller.handle(f.a,{action:"dialog_return",dialog_name:"friend_confirm",friend_token:/friend_token\|([^\n]+)/.exec(old)[1],buttonClicked:"confirm"});assert.equal(f.events.length,count);
});

test("friend menu save failure publishes neither a saved setting nor success dialog",()=>{
 const g=fixture();g.detail();g.reply("mute");const text=g.dialog();g.events.length=0;g.fail();
 g.controller.handle(g.a,{action:"dialog_return",dialog_name:"friend_confirm",friend_token:/friend_token\|([^\n]+)/.exec(text)[1],buttonClicked:"confirm"});
 assert.deepEqual(g.events,[["fatal","disk full"]]);assert.equal(friendshipSettings(g.state(),1,2).mute,false);
});


test("friend composer binds a friend, bounds Unicode, rejects Cancel/replay and disables offline or muted recipients",()=>{
 const f=fixture();f.detail();f.reply("msg");assert.match(f.dialog(),/add_text_input\|message\|\|\|80/);
 f.reply("Close",{message:"canceled"});assert.equal(f.events.some(e=>e[1]==="message"),false);
 f.detail();f.reply("msg");const text=f.dialog();f.reply("send",{message:"🌱".repeat(81),friendID:"3"});
 assert.deepEqual(f.events.filter(e=>e[1]==="message"),[[1,"message",2,"🌱".repeat(80)]]);
 f.controller.handle(f.a,{action:"dialog_return",dialog_name:"friend_message",friend_token:/friend_token\|([^\n]+)/.exec(text)[1],buttonClicked:"send",message:"replay"});
 assert.equal(f.events.filter(e=>e[1]==="message").length,1);
 f.detail();f.reply("msg");f.b.loggedIn=false;f.reply("send",{message:"offline"});
 assert.equal(f.events.filter(e=>e[1]==="message").length,1);
 f.b.loggedIn=true;f.detail();f.reply("mute");f.reply("confirm");f.reply("msg");assert.match(f.dialog(),/Cannot message a muted friend\|disabled/);
});


test("friend warp rechecks live target location, sharing and friendship instead of trusting old labels or fields",()=>{
 const f=fixture();f.detail();assert.match(f.dialog(),/goto\|Warp to OTHER/);
 f.b.worldName="LATEST";f.reply("goto",{worldName:"FORGED"});assert.deepEqual(f.events.filter(e=>e[1]==="warp"),[[1,"warp","LATEST"]]);
 f.detail();f.hide();f.reply("goto");assert.equal(f.events.filter(e=>e[1]==="warp").length,1);
 const g=fixture();g.detail();g.b.inWorld=false;g.reply("goto");assert.equal(g.events.some(e=>e[1]==="warp"),false);
 g.b.inWorld=true;g.b.worldName="LAB";g.detail();g.reply("goto");assert.equal(g.events.some(e=>e[1]==="warp"),false);
 const h=fixture();h.detail();h.state().pairs=[];h.reply("goto");assert.equal(h.events.some(e=>e[1]==="warp"),false);
});
