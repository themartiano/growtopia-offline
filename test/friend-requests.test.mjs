import assert from "node:assert/strict";
import test from "node:test";
import { createFriendRequests, FRIEND_REQUEST_SOUND, FRIEND_ADDED_SOUND } from "../src/friend-requests.mjs";
import { emptyFriendships, planFriendshipChange, friendshipSettings } from "../src/friendships.mjs";
function fixture() {
  let state=emptyFriendships(), failure=false;
  const events=[], players=[1,2,3].map(userID=>({loggedIn:true,inWorld:true,worldName:"LAB",userID,connectionID:`c${userID}`,avatarNetID:userID,x:64,displayName:`Player${userID}`,controls:{feedbackSounds:userID!==2}}));
  const controller=createFriendRequests({store:{load:()=>state,change:(...args)=>{
    if(failure) throw Error("disk full"); const result=planFriendshipChange(state,...args);state=result.state;events.push(["save"]);return result;
  }},send:(p,...args)=>events.push([p.userID,...args]),sound:(p,file)=>events.push([p.userID,"sound",file]),fatal:e=>events.push(["fatal",e.message])});
  return {controller,players,events,state:()=>state,fail:()=>{failure=true;}};
}

test("friend requests require reciprocal consent, commit both users before feedback and honor sound settings",()=>{
  const f=fixture(),[a,b]=f.players;
  assert.deepEqual(f.controller.request(a,b),{accepted:true,added:false});
  assert.equal(f.state().pairs.length,0);
  assert.equal(f.events.some(e=>e[1]==="sound"),false);
  const before=f.events.length;
  assert.equal(f.controller.request(a,b).duplicate,true);assert.equal(f.events.length,before);
  assert.deepEqual(f.controller.request(b,a),{accepted:true,added:true});
  assert.deepEqual(f.events[before],["save"]);
  assert.ok(friendshipSettings(f.state(),1,2));assert.ok(friendshipSettings(f.state(),2,1));
  assert.deepEqual(f.events.filter(e=>e[1]==="sound"),[[1,"sound",FRIEND_ADDED_SOUND]]);
  assert.equal(f.controller.request(a,b).reason,"already-friends");assert.equal(f.state().pairs.length,1);
});

test("friend requests bind connections and worlds, clear on travel or disconnect and enforce initial reference reach",()=>{
  const f=fixture(),[a,b,c]=f.players;
  b.x=160;assert.equal(f.controller.request(a,b).reason,"friend-too-far");
  b.x=159;assert.equal(f.controller.request(a,b).added,false);
  f.controller.cancel(b); // World departure invalidates both directions.
  assert.equal(f.controller.request(b,a).added,false);assert.equal(f.state().pairs.length,0);
  assert.equal(f.events.filter(e=>e[1]==="sound").at(-1)[2],FRIEND_REQUEST_SOUND);
  f.controller.cancel(a);a.connectionID="new-connection";
  assert.equal(f.controller.request(a,b).added,false);assert.equal(f.state().pairs.length,0);
  c.worldName="OTHER";assert.equal(f.controller.request(a,c).accepted,false);
  c.worldName="LAB";c.loggedIn=false;assert.equal(f.controller.request(a,c).accepted,false);
  assert.equal(f.controller.request(a,a).accepted,false);
  // Acceptance follows the reference's outstanding request, not a new reach check.
  b.x=1000;assert.equal(f.controller.request(b,a).added,true);
});

test("friend save failures emit no success or sound and cannot leave a stale acceptance",()=>{
  const f=fixture(),[a,b]=f.players;
  f.controller.request(a,b);f.events.length=0;f.fail();
  assert.equal(f.controller.request(b,a).reason,"friend-save-failed");
  assert.deepEqual(f.events,[["fatal","disk full"]]);assert.equal(f.state().pairs.length,0);
  f.events.length=0;
  assert.equal(f.controller.request(b,a).added,false);
  assert.equal(f.events.some(e=>e[0]==="save"||e[1]==="OnConsoleMessage"&&e[2].includes("FRIEND ADDED")),false);
});
