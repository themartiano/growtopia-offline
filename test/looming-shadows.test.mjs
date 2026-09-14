import assert from "node:assert/strict";
import test from "node:test";
import {LocalWorld} from "../src/local-sandbox.mjs";
import {advanceLoomingShadows} from "../src/looming-shadows.mjs";
function fixture() {
  const world=LocalWorld.create("SHADOW",20,20);
  world.tileAt(3,3).fg=5238;
  return world;
}
const now=1700000000000;
test("Shadows use the pinned three-second countdown and exact danger boundaries",()=>{
  const world=fixture(), empty=new Map();
  const first=advanceLoomingShadows(world,empty,96,96,{},new Map(),now);
  assert.equal(first.hazard,null);assert.equal(first.timers.get("3,3"),now+3000);assert.equal(empty.size,0);
  for(const [elapsed,danger] of [[1500,false],[1501,true],[1999,true],[2000,false],[2999,false]]) {
    assert.equal(Boolean(advanceLoomingShadows(world,first.timers,96,96,{},new Map(),now+elapsed).hazard),danger);
  }
  const renewed=advanceLoomingShadows(world,first.timers,96,96,{},new Map(),now+3000);
  assert.equal(renewed.hazard,null);assert.equal(renewed.timers.get("3,3"),now+6000);
});
test("Cowl immunity requires an owned equipped hair item and applies the native timer adjustment",()=>{
  const world=fixture(), timers=new Map([["3,3",now+3000]]);
  for(const [clothing,inventory,immune] of [[{hair:5234},new Map([[5234,1]]),true],[{hat:5234},new Map([[5234,1]]),false],[{},new Map([[5234,1]]),false],[{hair:5234},new Map(),false]]) {
    assert.equal(Boolean(advanceLoomingShadows(world,timers,96,96,clothing,inventory,now+1600).hazard),!immune);
  }
  const protectedState=advanceLoomingShadows(world,timers,96,96,{hair:5234},new Map([[5234,1]]),now+1980);
  assert.equal(protectedState.timers.get("3,3"),now+3480);
  assert.equal(timers.get("3,3"),now+3000);
});
test("leaving Shadows is safe, contact starts no timer outside the world and removed tiles clear timers",()=>{
  const world=fixture(), timers=new Map([["3,3",now+3000]]);
  for(const [x,y] of [[76,96],[128,96],[96,128],[NaN,96],[-1,96],[640,96]]) {
    assert.equal(advanceLoomingShadows(world,timers,x,y,{},new Map(),now+1600).hazard,null);
    assert.equal(advanceLoomingShadows(world,new Map(),x,y,{},new Map(),now).timers.size,0);
  }
  world.tileAt(3,3).fg=0;
  assert.equal(advanceLoomingShadows(world,timers,96,96,{},new Map(),now+1600).timers.size,0);
});
