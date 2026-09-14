import assert from "node:assert/strict";
import test from "node:test";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { DOOR_ITEM_IDS, PORTAL_ITEM_IDS, MAIN_DOOR_ITEM_IDS } from "../src/tile-extra.mjs";
import { resolveDoorActivation, findDoorArrival, doorActivationFailureMessage } from "../src/interactive-tiles.mjs";
function fixture(id=12,role="private",area=false) {
  const world=LocalWorld.create("ACCESS",40,24);
  Object.assign(world.tileAt(2,0),{fg:id,extra:{label:"",id:"FROM",destination:":TO",flags:8}});
  Object.assign(world.tileAt(4,0),{fg:12,extra:{label:"",id:"TO",destination:"",flags:0}});
  if(role!=="unlocked") {
    Object.assign(world.tileAt(30,0),{fg:242,extra:{ownerUserID:area?1:role==="owner"?1:2,accessIDs:role==="admin"?[1]:[]},flags:role==="public"?0x80:0});
    if(area){Object.assign(world.tileAt(10,0),{fg:202,extra:{ownerUserID:role==="owner"?1:2,accessIDs:role==="admin"?[1]:[]},flags:role==="public"?0x80:0});world.tileAt(2,0).parent=10;}
  }
  return world;
}
test("every supported door and portal enforces closed source access with public/listed/owner/unlocked and area precedence",()=>{
  for(const id of [...DOOR_ITEM_IDS,...PORTAL_ITEM_IDS])for(const role of ["owner","admin","public","unlocked","private"])for(const area of [false,true]) {
    const world=fixture(id,role,area),before=structuredClone(world.toJSON());
    const result=resolveDoorActivation(world,2,0,null,{password:"FROM"});
    if(role==="private")assert.deepEqual(result,{kind:"ignored",reason:"door-locked"});
    else {assert.equal(result.kind,"teleport");assert.equal(result.x,4);assert.equal(result.y,0);}
    world.tileAt(2,0).extra.flags=0;
    assert.equal(resolveDoorActivation(world,2,0,null,{password:"FROM"}).kind,"teleport","an open door allows visitors");
    world.tileAt(2,0).extra.flags=8;assert.deepEqual(world.toJSON(),before);
  }
});
test("closed doors reject before world loading, EXIT, invalid destinations and empty portal fallback",()=>{
  for(const id of [12,544])for(const destination of ["OTHER:TO","EXIT","", "INVALID WORLD"]) {
    const world=fixture(id);world.tileAt(2,0).extra.destination=destination;
    assert.deepEqual(resolveDoorActivation(world,2,0,()=>assert.fail("denied entry must not load another world")),{kind:"ignored",reason:"door-locked"});
  }
  for(const id of MAIN_DOOR_ITEM_IDS){const world=fixture(id);assert.deepEqual(resolveDoorActivation(world,2,0),{kind:"exit"});}
  assert.equal(doorActivationFailureMessage("door-locked"),"The door is locked.");
});
test("access is rechecked on each use and uses the supplied player identity",()=>{
  const world=fixture(12,"admin");assert.equal(resolveDoorActivation(world,2,0).kind,"teleport");
  world.tileAt(30,0).extra.accessIDs=[];assert.equal(resolveDoorActivation(world,2,0).reason,"door-locked");
  assert.equal(resolveDoorActivation(world,2,0,null,{playerUserID:2}).kind,"teleport");
  world.tileAt(30,0).flags=0x80;assert.equal(resolveDoorActivation(world,2,0).kind,"teleport");
  world.tileAt(30,0).flags=0;assert.equal(resolveDoorActivation(world,2,0).reason,"door-locked");
});
test("source access does not change closed destination selection or ordinary cross-world arrivals",()=>{
  const world=fixture(12,"owner"),other=fixture(12,"private");other.name="OTHER";
  world.tileAt(2,0).extra.destination="OTHER:TO";
  const result=resolveDoorActivation(world,2,0,()=>other);
  assert.equal(result.world,other);assert.equal(result.x,4);assert.equal(result.sameWorld,false);
  other.tileAt(4,0).extra.flags=8;
  assert.deepEqual(findDoorArrival(other,"TO"),{...other.defaultSpawn(),source:"main-door"});
  assert.equal(resolveDoorActivation(world,2,0,()=>other).source,"main-door");
});
