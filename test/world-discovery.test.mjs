import assert from "node:assert/strict";
import test from "node:test";
import { hiddenDiscoveryWorlds, isSignalJammed } from "../src/world-discovery.mjs";
import { buildWorldSelectMenu, normalizeWorldMenuNames } from "../src/world-navigation.mjs";
import { TILE_FLAG_IS_ON } from "../src/mechanical-tiles.mjs";

test("world discovery requires an active Signal Jammer and rechecks live state",()=>{
 const worlds={LAB:{tiles:[{fg:226,flags:TILE_FLAG_IS_ON}]},PUBLIC:{tiles:[{fg:226,flags:0}]},OTHER:{tiles:[{fg:1276,flags:TILE_FLAG_IS_ON}]}},store={listWorldNames:()=>Object.keys(worlds),loadWorld:name=>worlds[name]};
 assert.deepEqual(hiddenDiscoveryWorlds(store),["LAB"]);assert.equal(isSignalJammed(null),false);
 assert.doesNotMatch(buildWorldSelectMenu(Object.keys(worlds),{hiddenNames:hiddenDiscoveryWorlds(store)}),/floater\|LAB\|/);
 worlds.LAB.tiles[0].flags=0;worlds.PUBLIC.tiles[0].flags=TILE_FLAG_IS_ON;assert.deepEqual(hiddenDiscoveryWorlds(store),["PUBLIC"]);
 worlds.PUBLIC.tiles.push({fg:226,flags:TILE_FLAG_IS_ON});worlds.PUBLIC.tiles[0].flags=0;assert.equal(isSignalJammed(worlds.PUBLIC),true);
 worlds.PUBLIC.tiles[1].fg=0;assert.equal(isSignalJammed(worlds.PUBLIC),false);
});
test("discovery filters before bounding and never reinserts a hidden default world",()=>{
 const names=Array.from({length:150},(_,i)=>`W${String(i).padStart(3,"0")}`),hiddenNames=["lab",...names.slice(0,50)];
 const visible=normalizeWorldMenuNames(names,{hiddenNames});assert.equal(visible.length,100);assert.equal(visible[0],"W050");assert.equal(visible.includes("LAB"),false);
 assert.deepEqual(normalizeWorldMenuNames(["LAB","SECRET"],{hiddenNames:["LAB","SECRET"]}),[]);
});
