import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync,rmSync,mkdirSync,readFileSync,writeFileSync } from "node:fs";
import {tmpdir} from "node:os";import {join} from "node:path";
import {LocalHomeWorldStore,createHomeCommands,createHomeSelection,validateHomeWorld} from "../src/home-world.mjs";
const fixture=t=>{const dir=mkdtempSync(join(tmpdir(),"growtopia-home-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));return new LocalHomeWorldStore(dir);};
test("home setting toggles existing home off even from another world and persists",t=>{
 const store=fixture(t);assert.equal(store.load().world,null);store.toggle("ALPHA");assert.equal(new LocalHomeWorldStore(store.directory).load().world,"ALPHA");store.toggle("BETA");assert.equal(store.load().world,null);store.toggle("BETA");assert.equal(store.load().world,"BETA");
 for(const world of ["",0,"a","BAD/NAME"])assert.throws(()=>validateHomeWorld({schema:1,world}));assert.equal(store.toggle(null).accepted,false);
});
test("home save failure and corrupt state preserve previous bytes",t=>{
 const store=fixture(t);store.toggle("ALPHA");const before=readFileSync(store.path,"utf8");mkdirSync(`${store.path}.tmp`);assert.throws(()=>store.toggle("BETA"));assert.equal(readFileSync(store.path,"utf8"),before);
 rmSync(`${store.path}.tmp`,{recursive:true});store.toggle("BETA");assert.equal(store.load().world,null);writeFileSync(store.path,"{}");assert.throws(()=>store.toggle("ALPHA"));assert.equal(readFileSync(store.path,"utf8"),"{}");
});
test("home commands isolate cooldowns by identity, preserve cooldown across reconnect and reject lobby set",t=>{
 const store=fixture(t),events=[];let now=0;const command=createHomeCommands({send:(p,text)=>events.push(text),warp:(p,world)=>events.push([p.userID,world]),now:()=>now});
 const a={userID:1,inWorld:false,worldName:"ALPHA",homeWorld:store};command(a,"sethome");assert.equal(store.load().world,null);command(a,"home");assert.match(events.at(-1),/haven't set/);
 a.inWorld=true;command(a,"sethome");command(a,"home");assert.deepEqual(events.at(-1),[1,"ALPHA"]);command({...a},"home");assert.match(events.at(-1),/Cooldown/);now=15000;command(a,"home");assert.deepEqual(events.at(-1),[1,"ALPHA"]);command({...a,userID:2},"home");assert.deepEqual(events.at(-1),[2,"ALPHA"]);
});


test("home selection rejects active/unlogged players and reports missing home with native failure state",()=>{
 const events=[],select=createHomeSelection({send:(p,...values)=>events.push(values),warp:()=>events.push("warp")});
 const player={loggedIn:true,inWorld:true,homeWorld:{load:()=>({world:null})}};
 assert.equal(select(player),false);assert.equal(select({...player,loggedIn:false,inWorld:false}),false);assert.deepEqual(events,[]);
 assert.equal(select({...player,inWorld:false}),true);assert.equal(events[0][0],"OnDialogRequest");assert.match(events[0][1],/No Home World Set/);assert.deepEqual(events[1],["OnFailedToEnterWorld"]);
});
test("home selection reads the current saved destination and has no command cooldown",()=>{
 const events=[];let world="FIRST";
 const select=createHomeSelection({send:()=>{},warp:(p,name)=>events.push(name)}),player={loggedIn:true,inWorld:false,homeWorld:{load:()=>({world})}};
 select(player);world="SECOND";select(player);select(player);assert.deepEqual(events,["FIRST","SECOND","SECOND"]);
});
