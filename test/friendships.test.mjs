import assert from "node:assert/strict";
import test from "node:test";
import { emptyFriendships, validateFriendships, friendshipSettings, planFriendshipChange } from "../src/friendships.mjs";

const add = (state, a, b) => planFriendshipChange(state, a, b, "add").state;

test("friendship addition and removal represent both stable IDs in one independent after-image", () => {
  const initial = emptyFriendships(), state = add(initial, 9, 2);
  assert.deepEqual(initial, emptyFriendships());
  assert.deepEqual(state.pairs[0].users, [2, 9]);
  for (const [a,b] of [[2,9],[9,2]]) assert.deepEqual(friendshipSettings(state,a,b), {mute:false,blockTrade:false});
  assert.equal(planFriendshipChange(state,2,9,"add").changed,false);
  const other = add(state,2,10), removed = planFriendshipChange(other,9,2,"remove");
  assert.equal(friendshipSettings(removed.state,2,9),null);
  assert.ok(friendshipSettings(removed.state,2,10));
  assert.ok(friendshipSettings(other,2,9));
  assert.equal(planFriendshipChange(removed.state,2,9,"remove").changed,false);
});

test("friend mute and trade blocking are directional and cannot alter unrelated relationships", () => {
  const state = add(add(emptyFriendships(),8,3),3,4), patch={mute:true,blockTrade:true};
  const result=planFriendshipChange(state,8,3,"settings",patch);
  assert.deepEqual(friendshipSettings(result.state,8,3),patch);
  assert.deepEqual(friendshipSettings(result.state,3,8),{mute:false,blockTrade:false});
  assert.deepEqual(friendshipSettings(result.state,3,4),{mute:false,blockTrade:false});
  patch.mute=false;
  assert.equal(friendshipSettings(result.state,8,3).mute,true);
  assert.equal(friendshipSettings(state,8,3).mute,false);
  assert.equal(planFriendshipChange(result.state,8,3,"settings",{mute:true,blockTrade:true}).changed,false);
  assert.equal(planFriendshipChange(state,8,4,"settings",patch).accepted,false);
});

test("friendship ledger rejects malformed pairs, asymmetric data, duplicates and coercible settings", () => {
  const state=add(emptyFriendships(),1,2);
  const broken=[null, {}, {...state,schema:2}, {...state,extra:1}, {...state,pairs:[state.pairs[0],state.pairs[0]]}];
  for(const users of [Array(2),[1,1],[2,1],[0,2],[1,2147483648],[1,"2"]]) broken.push({...state,pairs:[{...state.pairs[0],users}]});
  for(const value of [Array(2),[],[{}],[{mute:0,blockTrade:false},{mute:false,blockTrade:false}]]) broken.push({...state,pairs:[{...state.pairs[0],settings:value}]});
  for(const value of broken) assert.throws(()=>validateFriendships(value));
  const copy=validateFriendships(state); copy.pairs[0].settings[0].mute=true;
  assert.equal(state.pairs[0].settings[0].mute,false);
  for(const [a,b] of [[1,1],[0,2],[1,-2],[NaN,2],[1,Infinity]]) assert.equal(planFriendshipChange(state,a,b,"add").accepted,false);
  assert.equal(planFriendshipChange(state,1,2,"settings",{mute:true,blockTrade:false,other:true}).accepted,false);
});
