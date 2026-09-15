import assert from "node:assert/strict";
import test from "node:test";
import { createFriendNotifications, FRIEND_LOGIN_SOUND, FRIEND_LOGOUT_SOUND } from "../src/friend-notifications.mjs";
import { emptyFriendships, planFriendshipChange } from "../src/friendships.mjs";

function fixture() {
 const players=[1,2,3].map(userID=>({userID,connectionID:`c${userID}`,identityName:`Friend${userID}`,loggedIn:true,connected:true,controls:{feedbackSounds:true}}));
 const events=[], sounds=[], options=new Map();
 const state=planFriendshipChange(emptyFriendships(),1,2,"add").state;
 const controller=createFriendNotifications({store:{recordLogout:()=>{},load:()=>state,options:id=>({notifications:options.get(id)??true})},players:()=>players,connected:p=>p.connected,
 send:(p,...args)=>events.push([p.userID,...args]),sound:(p,file)=>sounds.push([p.userID,file])});
 return {players,events,sounds,options,controller};
}
test("friend alerts fire once per connection, only for entered friends, and reconnect works",()=>{
 const {players:[a,b,c],controller,events,sounds}=fixture();
 controller.enter(a);controller.enter(c);assert.equal(events.length,0);
 controller.enter(b);controller.enter(b);assert.equal(events.length,1);assert.match(events[0][2],/Friend2.*logged on/);
 assert.deepEqual(sounds,[[1,FRIEND_LOGIN_SOUND]]);
 controller.disconnect(b);controller.disconnect(b);assert.equal(events.length,2);assert.deepEqual(sounds[1],[1,FRIEND_LOGOUT_SOUND]);
 b.connectionID="reconnected";controller.enter(b);assert.equal(events.length,3);
});
test("notification opt-out suppresses both packets while feedback sound opt-out preserves text",()=>{
 const {players:[a,b],controller,events,sounds,options}=fixture();
 controller.enter(a);options.set(1,false);controller.enter(b);controller.disconnect(b);assert.equal(events.length,0);assert.equal(sounds.length,0);
 options.set(1,true);a.controls.feedbackSounds=false;controller.enter(b);controller.disconnect(b);assert.equal(events.length,2);assert.equal(sounds.length,0);
});
test("unentered and disconnected peers receive no alerts, including simultaneous disconnect",()=>{
 const {players:[a,b],controller,events}=fixture();
 controller.disconnect(b);controller.enter(b);assert.equal(events.length,0);
 controller.enter(a);events.length=0;a.connected=false;b.connected=false;
 controller.disconnect(a);controller.disconnect(b);assert.equal(events.length,0);
 a.loggedIn=false;controller.enter(a);assert.equal(events.length,0);
});
