import { readFileSync } from "node:fs";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { canReachTile, interactionReach } from "../src/interaction-reach.mjs";
import { BUILD_RANGE_ITEMS, PUNCH_RANGE_ITEMS, serializeCharacterStatePacket, resolveWearableEffects, XENONITE_FLAGS_2 } from "../src/wearable-effects.mjs";

test("normal build reach is three tiles while punch reach is two", () => {
  const session = { x: 320, y: 320, characterProfile: resolveWearableEffects({}) };
  for (const x of [7,10,13]) for(const y of [7,10,13]) assert.equal(canReachTile(session,x,y),true);
  for (const [x,y] of [[6,10],[14,10],[10,14],[NaN,10],[10,1.5]]) assert.equal(canReachTile(session,x,y),false);
  assert.equal(canReachTile(session,13,10,{punch:true}),false);
  assert.equal(canReachTile(session,12,10,{punch:true}),true);
  assert.equal(canReachTile({...session,x:NaN},10,10),false);
  const observedPlacement = { x: 92, y: 1794, characterProfile: resolveWearableEffects({}) };
  assert.equal(canReachTile(observedPlacement, 0, 56), true);
  assert.equal(canReachTile(observedPlacement, 0, 56, { punch: true }), false);
});

test("equipped Ring of Range and live world rules determine effective reach", () => {
  const unowned=resolveWearableEffects({equipped:{hand:11094},ownsWorld:false});
  const owned=resolveWearableEffects({equipped:{hand:11094},ownsWorld:true});
  assert.equal(interactionReach(unowned),4);
  assert.equal(interactionReach(owned),6);
  assert.equal(interactionReach(owned,{punch:true}),5);
  const blocked=resolveWearableEffects({equipped:{hand:11094},ownsWorld:true,xenonite:{flags2:XENONITE_FLAGS_2.BLOCK_LONG_BUILD|XENONITE_FLAGS_2.BLOCK_LONG_PUNCH}});
  assert.equal(interactionReach(blocked),3);
  assert.equal(interactionReach(blocked,{punch:true}),2);
  const forced=resolveWearableEffects({xenonite:{flags2:XENONITE_FLAGS_2.FORCE_LONG_BUILD|XENONITE_FLAGS_2.FORCE_LONG_PUNCH}});
  assert.equal(interactionReach(forced),4);
  assert.equal(interactionReach(forced,{punch:true}),4);
});


test("common long-punch wearables stack while building retains its own range", () => {
  for (const hand of [1542,3066]) {
    for (const equipped of [{face:138},{hand},{face:138,hand}]) {
      const profile=resolveWearableEffects({equipped});
      const radius=2+Object.keys(equipped).length;
      assert.equal(interactionReach(profile,{punch:true}),radius);
      assert.equal(interactionReach(profile),3);
      const session={x:320,y:320,characterProfile:profile};
      assert.equal(canReachTile(session,10+radius,10,{punch:true}),true);
      assert.equal(canReachTile(session,11+radius,10,{punch:true}),false);
      assert.equal(canReachTile(session,13,10),true);
      assert.equal(canReachTile(session,14,10),false);
    }
    const blocked=resolveWearableEffects({equipped:{face:138,hand},
      xenonite:{flags2:XENONITE_FLAGS_2.BLOCK_LONG_PUNCH}});
    assert.equal(interactionReach(blocked,{punch:true}),2);
    assert.ok(!blocked.powers.includes("longPunch"));
  }
  assert.equal(interactionReach(resolveWearableEffects({}),{punch:true}),2);
  assert.equal(resolveWearableEffects({equipped:{face:138}}).punchID,1);
});

test("all wiki-mapped range clothes extend punches one tile and serialize the same range", () => {
  const {items}=decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url)));
  assert.equal(PUNCH_RANGE_ITEMS.length,307);
  assert.equal(new Set(PUNCH_RANGE_ITEMS.map(i=>i.itemID)).size,307);
  for(const entry of PUNCH_RANGE_ITEMS) {
    const item=items[entry.itemID];
    assert.equal(item.name,entry.name);assert.equal(item.type,20);assert.ok(entry.revision>0);
    const profile=resolveWearableEffects({equipped:[entry.itemID]});
    assert.equal(profile.punchRange,129,entry.name);
    assert.equal(serializeCharacterStatePacket(profile)[7],129,entry.name);
    const session={x:320,y:320,characterProfile:profile};
    assert.equal(canReachTile(session,13,13,{punch:true}),true,entry.name);
    assert.equal(canReachTile(session,14,10,{punch:true}),false,entry.name);
  }
});

test("ordinary range stacks to two tiles, ring owns-world exception stays bounded, and Xenonite wins", () => {
  const equipped={hand:4464,face:138,hat:10330,hair:12576};
  const profile=resolveWearableEffects({equipped});
  assert.equal(interactionReach(profile,{punch:true}),4);
  assert.equal(interactionReach(profile),3);
  assert.equal(serializeCharacterStatePacket(profile)[7],130);
  // Explicit creative base range is independent of equipment bonuses.
  assert.equal(resolveWearableEffects({equipped,base:{punchRange:200}}).punchRange,202);
  assert.equal(resolveWearableEffects({equipped,base:{punchRange:255}}).punchRange,255);
  assert.equal(resolveWearableEffects({equipped:[138,138]}).punchRange,129);
  for(const ownsWorld of [false,true]) {
    const ringGear={...equipped,hand:11094};
    const ring=resolveWearableEffects({equipped:ringGear,ownsWorld});
    assert.equal(interactionReach(ring,{punch:true}),ownsWorld?5:4);
    assert.equal(interactionReach(ring),ownsWorld?6:4);
    const blocked=resolveWearableEffects({equipped:ringGear,ownsWorld,xenonite:{flags2:XENONITE_FLAGS_2.BLOCK_LONG_PUNCH}});
    assert.equal(interactionReach(blocked,{punch:true}),2);
    assert.equal(interactionReach(blocked),ownsWorld?6:4);
    const forced=resolveWearableEffects({equipped:ringGear,ownsWorld,xenonite:{flags2:XENONITE_FLAGS_2.FORCE_LONG_PUNCH}});
    assert.equal(interactionReach(forced,{punch:true}),ownsWorld?5:4);
  }
});

test("every confirmed Build Range item extends placement and encodes its actual reach", () => {
  const {items}=decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url)));
  assert.equal(BUILD_RANGE_ITEMS.length,86);
  assert.equal(new Set(BUILD_RANGE_ITEMS.map(i=>i.itemID)).size,86);
  for(const entry of BUILD_RANGE_ITEMS) {
    assert.equal(items[entry.itemID].name,entry.name);assert.equal(items[entry.itemID].type,20);assert.ok(entry.revision>0);
    const profile=resolveWearableEffects({equipped:[entry.itemID]});
    assert.equal(profile.buildRange,129,entry.name);
    assert.equal(serializeCharacterStatePacket(profile)[6],129,entry.name);
    const session={x:320,y:320,characterProfile:profile};
    assert.equal(canReachTile(session,14,14),true,entry.name);
    assert.equal(canReachTile(session,15,10),false,entry.name);
    const blocked=resolveWearableEffects({equipped:[entry.itemID],xenonite:{flags2:XENONITE_FLAGS_2.BLOCK_LONG_BUILD}});
    assert.equal(interactionReach(blocked),3,entry.name);
    assert.equal(blocked.punchRange,profile.punchRange,"build suppression must not alter punches");
  }
});

test("build and punch capabilities remain independent through removal and world overrides", () => {
  const trowel=resolveWearableEffects({equipped:{hand:6830}});
  assert.equal(interactionReach(trowel),4);assert.equal(interactionReach(trowel,{punch:true}),2);
  const dual=resolveWearableEffects({equipped:{hair:12296}});
  assert.equal(interactionReach(dual),4);assert.equal(interactionReach(dual,{punch:true}),3);
  const combined=resolveWearableEffects({equipped:{hand:6830,hair:12296}});
  assert.equal(interactionReach(combined),5,"preserves existing additive offline stacking, online cap unverified");
  assert.equal(interactionReach(combined,{punch:true}),3);
  assert.equal(resolveWearableEffects({equipped:[6830,6830]}).buildRange,129);
  assert.equal(resolveWearableEffects({equipped:{hand:6830},base:{buildRange:255}}).buildRange,255);
  assert.equal(interactionReach(resolveWearableEffects()),3);
  const forced=resolveWearableEffects({equipped:{hair:12296},xenonite:{flags2:XENONITE_FLAGS_2.FORCE_LONG_BUILD|XENONITE_FLAGS_2.BLOCK_LONG_PUNCH}});
  assert.equal(interactionReach(forced),4);assert.equal(interactionReach(forced,{punch:true}),2);
});
