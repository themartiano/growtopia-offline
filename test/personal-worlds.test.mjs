import assert from "node:assert/strict";
import test from "node:test";
import { emptyWorldHistory, validateWorldHistory, planWorldVisit, personalWorldSections, buildPersonalWorldMenu } from "../src/personal-worlds.mjs";
import { TILE_FLAG_IS_ON } from "../src/mechanical-tiles.mjs";
const world=(name,owner,id=242)=>({name,width:2,tiles:[{fg:id,extra:{ownerUserID:owner}},{fg:226,flags:TILE_FLAG_IS_ON}]});

test("recent worlds preserve unique arrival order and retain eleven visits without mutating input",()=>{
 let state=emptyWorldHistory();for(let i=0;i<15;i++)state=planWorldVisit(state,`W${i}`).state;
 assert.equal(state.recent.length,11);assert.equal(state.recent[0],"W4");
 const next=planWorldVisit(state," w7 ");assert.equal(next.accepted,true);assert.equal(next.state.recent.at(-1),"W7");assert.equal(next.state.recent.length,11);assert.equal(state.recent.at(-1),"W14");
 assert.equal(planWorldVisit(next.state,"W7").changed,false);for(const name of ["bad/name",null,0,{}])assert.equal(planWorldVisit(state,name).accepted,false);
});
test("history rejects corrupt schemas, unsafe names, duplicates, sparse arrays and excess entries",()=>{
 for(const value of [null,{},[],{schema:2,recent:[]},{schema:1,recent:[],extra:0},...[[""],["lower"],["X|Y"],[1],["A","A"],Array(2),Array.from({length:12},(_,i)=>`W${i}`)].map(recent=>({schema:1,recent}))])assert.throws(()=>validateWorldHistory(value));
 const input={schema:1,recent:["A"]},copy=validateWorldHistory(input);copy.recent.push("B");assert.deepEqual(input.recent,["A"]);
});
test("personal world sections use current world-lock ownership, exclude area locks and retain jammed history",()=>{
 const worlds=[world("OWN",1),world("OTHER",2),world("AREA",1,202),null,{}],history={schema:1,recent:["OTHER","OWN"]};
 assert.deepEqual(personalWorldSections(worlds,1,history),{owned:["OWN"],recent:["OWN","OTHER"]});
 const text=buildPersonalWorldMenu(worlds,1,history);assert.match(text,/My Worlds<CR>/);assert.match(text,/floater\|OWN\|0\|0.5\|2147418367/);assert.match(text,/floater\|OTHER\|0\|0.5\|3417414143/);assert.doesNotMatch(text,/AREA/);
 worlds[0].tiles[0].extra.ownerUserID=2;assert.deepEqual(personalWorldSections(worlds,1,history).owned,[]);
 assert.equal(buildPersonalWorldMenu([],1,emptyWorldHistory()),"");assert.throws(()=>personalWorldSections(worlds,0,history));
});
test("owned-world section is bounded, deduplicated and stable for legacy worlds without acquisition history",()=>{
 const worlds=Array.from({length:15},(_,i)=>world(`W${String(i).padStart(2,"0")}`,1)).reverse();worlds.push(world("W00",1));
 const sections=personalWorldSections(worlds,1,emptyWorldHistory());assert.equal(sections.owned.length,10);assert.equal(sections.owned[0],"W00");assert.equal(sections.owned.at(-1),"W09");
});
