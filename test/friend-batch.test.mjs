import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalFriendshipStore } from "../src/friendship-store.mjs";
import { friendshipSettings, planFriendBatch } from "../src/friendships.mjs";
import { createFriendMenus } from "../src/friend-menus.mjs";
function fixture(t) {
 const directory=mkdtempSync(join(tmpdir(),"growtopia-friend-batch-"));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const store=new LocalFriendshipStore(directory,{now:()=>100});for(const id of [2,3,4])store.change(1,id,"add");
 return {store,directory};
}
test("friend batch toggles each selected setting independently, preserves others and rejects partial selections",t=>{
 const {store}=fixture(t);store.change(1,2,"settings",{mute:true,blockTrade:false});const before=store.load();
 store.batch(1,[2,3],"mute");const state=store.load();assert.equal(friendshipSettings(state,1,2).mute,false);assert.equal(friendshipSettings(state,1,3).mute,true);assert.deepEqual(state.pairs[2],before.pairs[2]);
 for(const id of [2,3])assert.deepEqual(friendshipSettings(state,id,1),{mute:false,blockTrade:false});
 for(const selection of [[],[2,2],[2,9],[1],[2,"3"],Array(2)])assert.equal(planFriendBatch(state,1,selection,"remove").accepted,false);
 store.batch(1,[2,3],"block_trade");for(const id of [2,3])assert.equal(friendshipSettings(store.load(),1,id).blockTrade,true);
 store.batch(1,[2,3],"remove");assert.equal(store.load().pairs.length,1);assert.ok(friendshipSettings(store.load(),1,4));assert.equal(before.pairs.length,3);
});
test("friend batch uses one atomic save, survives reload and publishes no partial result on failure",t=>{
 const {store,directory}=fixture(t);let writes=0;const write=store.write.bind(store);store.write=(...args)=>{writes++;write(...args);};
 store.batch(1,[2,3],"mute");assert.equal(writes,1);assert.equal(friendshipSettings(new LocalFriendshipStore(directory).load(),1,3).mute,true);
 const before=readFileSync(store.path,"utf8");mkdirSync(`${store.path}.tmp`);assert.throws(()=>store.batch(1,[2,3],"remove"));assert.equal(readFileSync(store.path,"utf8"),before);
});
test("batch menus bind issued IDs, confirm selection, reject stale/canceled/replayed edits and fail before feedback",t=>{
 const {store}=fixture(t),a={userID:1,connectionID:"a",loggedIn:true},b={userID:2,connectionID:"b",loggedIn:true},events=[];
 const menus=createFriendMenus({store,identities:()=>[1,2,3,4].map(userID=>({userID,name:`Player${userID}`})),players:()=>[a,b],send:(p,...v)=>events.push([p.userID,...v]),fatal:e=>events.push(["fatal",e.message])});
 const dialog=()=>events.findLast(e=>e[0]===1&&e[1]==="OnDialogRequest")[2];
 const reply=(buttonClicked,fields={})=>{const text=dialog();menus.handle(a,{action:"dialog_return",dialog_name:/end_dialog\|([^|]+)/.exec(text)[1],friend_token:/friend_token\|([^\n]+)/.exec(text)[1],buttonClicked,...fields});};
 const open=()=>{menus.handle(a,{action:"friends"});reply("all_friends");};
 open();assert.match(dialog(),/cf_3\|Player3/);reply("mute");assert.match(dialog(),/not selected/);reply("confirm");assert.equal(friendshipSettings(store.load(),1,2).mute,false);
 for(const fields of [{cf_2:1,cf_9:1},{cf_2:2}]){open();reply("remove",fields);assert.match(dialog(),/end_dialog\|all_friends/);assert.equal(store.load().pairs.length,3);}
 open();reply("mute",{cf_2:1,cf_3:1});reply("Close");assert.equal(friendshipSettings(store.load(),1,2).mute,false);
 open();reply("mute",{cf_2:1,cf_3:1});store.change(1,3,"settings",{mute:true,blockTrade:false});reply("confirm");assert.equal(friendshipSettings(store.load(),1,2).mute,false);assert.match(dialog(),/end_dialog\|all_friends/);
 open();reply("mute",{cf_2:1,cf_3:1});const text=dialog();reply("confirm");assert.equal(friendshipSettings(store.load(),1,2).mute,true);assert.equal(friendshipSettings(store.load(),1,3).mute,false);
 reply("confirm",{dialog_name:"friend_batch_confirm",friend_token:/friend_token\|([^\n]+)/.exec(text)[1]});assert.equal(friendshipSettings(store.load(),1,2).mute,true);
 open();reply("remove",{cf_2:1,cf_3:1});menus.cancel(a);reply("confirm");assert.equal(store.load().pairs.length,3);
 open();reply("remove",{cf_2:1,cf_3:1});mkdirSync(`${store.path}.tmp`);const failedDialog=dialog();events.length=0;
 menus.handle(a,{action:"dialog_return",dialog_name:"friend_batch_confirm",friend_token:/friend_token\|([^\n]+)/.exec(failedDialog)[1],buttonClicked:"confirm"});
 assert.equal(events.length,1);assert.equal(events[0][0],"fatal");assert.equal(store.load().pairs.length,3);
});
