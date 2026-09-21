import test from "node:test";
import assert from "node:assert/strict";
import { canReachTile, interactionReach } from "../src/interaction-reach.mjs";
import { resolveWearableEffects, XENONITE_FLAGS_2 } from "../src/wearable-effects.mjs";

test("normal reach is two tiles on each axis and rejects malformed targets", () => {
  const session = { x: 320, y: 320, characterProfile: resolveWearableEffects({}) };
  for (const x of [8,10,12]) for(const y of [8,10,12]) assert.equal(canReachTile(session,x,y),true);
  for (const [x,y] of [[7,10],[13,10],[10,13],[NaN,10],[10,1.5]]) assert.equal(canReachTile(session,x,y),false);
  assert.equal(canReachTile({...session,x:NaN},10,10),false);
});

test("equipped Ring of Range and live world rules determine effective reach", () => {
  const unowned=resolveWearableEffects({equipped:{hand:11094},ownsWorld:false});
  const owned=resolveWearableEffects({equipped:{hand:11094},ownsWorld:true});
  assert.equal(interactionReach(unowned),3);
  assert.equal(interactionReach(owned),5);
  assert.equal(interactionReach(owned,{punch:true}),5);
  const blocked=resolveWearableEffects({equipped:{hand:11094},ownsWorld:true,xenonite:{flags2:XENONITE_FLAGS_2.BLOCK_LONG_BUILD|XENONITE_FLAGS_2.BLOCK_LONG_PUNCH}});
  assert.equal(interactionReach(blocked),2);
  assert.equal(interactionReach(blocked,{punch:true}),2);
  const forced=resolveWearableEffects({xenonite:{flags2:XENONITE_FLAGS_2.FORCE_LONG_BUILD|XENONITE_FLAGS_2.FORCE_LONG_PUNCH}});
  assert.equal(interactionReach(forced),3);
  assert.equal(interactionReach(forced,{punch:true}),4);
});


test("common long-punch wearables stack while building retains its own range", () => {
  for (const hand of [1542,3066]) {
    for (const equipped of [{face:138},{hand},{face:138,hand}]) {
      const profile=resolveWearableEffects({equipped});
      const radius=2+Object.keys(equipped).length;
      assert.equal(interactionReach(profile,{punch:true}),radius);
      assert.equal(interactionReach(profile),2);
      const session={x:320,y:320,characterProfile:profile};
      assert.equal(canReachTile(session,10+radius,10,{punch:true}),true);
      assert.equal(canReachTile(session,11+radius,10,{punch:true}),false);
      assert.equal(canReachTile(session,13,10),false);
    }
    const blocked=resolveWearableEffects({equipped:{face:138,hand},
      xenonite:{flags2:XENONITE_FLAGS_2.BLOCK_LONG_PUNCH}});
    assert.equal(interactionReach(blocked,{punch:true}),2);
    assert.ok(!blocked.powers.includes("longPunch"));
  }
  assert.equal(interactionReach(resolveWearableEffects({}),{punch:true}),2);
  assert.equal(resolveWearableEffects({equipped:{face:138}}).punchID,1);
});
