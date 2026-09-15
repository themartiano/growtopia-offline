import assert from "node:assert/strict";import test from "node:test";
import {createMyWorldsMenu} from "../src/my-worlds-menu.mjs";
function fixture(){
 let savedHome="HOME";const worlds=Array.from({length:12},(_,i)=>({name:`OWN${i}`,width:1,tiles:[{fg:242,extra:{ownerUserID:1}}]}));
 const player={loggedIn:true,inWorld:true,userID:1,connectionID:"a",homeWorld:{load:()=>({world:savedHome})}},events=[];
 const menus=createMyWorldsMenu({worlds:()=>worlds,send:(p,...v)=>events.push(v),warp:(p,name)=>events.push(["warp",name]),home:()=>events.push(["home"]),back:()=>events.push(["back"])});
 const dialog=()=>events.findLast(v=>v[0]==="OnDialogRequest")[1];
 const reply=(buttonClicked,override={})=>menus.handle(player,{action:"dialog_return",dialog_name:"worlds_list",worlds_token:/worlds_token\|([^\n]+)/.exec(dialog())[1],buttonClicked,...override});
 return {player,worlds,events,menus,dialog,reply,changeHome:value=>{savedHome=value;}};
}
test("My Worlds includes the complete owned list and routes home through the shared cooldown callback",()=>{
 const f=fixture();f.menus.show(f.player);assert.match(f.dialog(),/world_OWN11/);assert.match(f.dialog(),/Your home world/);f.reply("world_HOME");assert.deepEqual(f.events.at(-1),["home"]);
 f.menus.show(f.player);f.reply("world_OWN11");assert.deepEqual(f.events.at(-1),["warp","OWN11"]);
 f.menus.show(f.player);f.reply("back");assert.deepEqual(f.events.at(-1),["back"]);
});
test("My Worlds rejects forged, canceled, replayed and travel-expired choices",()=>{
 const f=fixture();f.menus.show(f.player);f.reply("world_OWN0",{worlds_token:"forged"});assert.equal(f.events.length,1);f.reply("world_UNISSUED");assert.equal(f.events.length,1);
 f.menus.show(f.player);f.reply("Close");f.reply("world_OWN0");assert.equal(f.events.some(e=>e[0]==="warp"),false);
 f.menus.show(f.player);f.menus.cancel(f.player);f.reply("world_OWN0");assert.equal(f.events.some(e=>e[0]==="warp"),false);
});
test("My Worlds rechecks home and ownership and does not disclose another player's worlds",()=>{
 const f=fixture();f.menus.show(f.player);f.worlds[0].tiles[0].extra.ownerUserID=2;f.reply("world_OWN0");assert.equal(f.events.some(e=>e[0]==="warp"),false);assert.doesNotMatch(f.dialog(),/world_OWN0\|/);
 f.menus.show(f.player);f.changeHome(null);f.reply("world_HOME");assert.equal(f.events.some(e=>e[0]==="home"),false);assert.doesNotMatch(f.dialog(),/world_HOME\|/);
});
