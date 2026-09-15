import test from "node:test";
import assert from "node:assert/strict";
import { xpForNextLevel, validatePlayerXP, planPlayerXP, planBasePlayerXPAward } from "../src/player-xp.mjs";

test("base awards begin unknown credit at the existing level and preserve capped profiles", () => {
  const profile={level:2,displayName:"Alice",skinColor:123};
  assert.deepEqual(planBasePlayerXPAward(profile,null,1).progression,{level:2,xp:1});
  const earned=planBasePlayerXPAward(profile,{level:2,xp:299},1);
  assert.deepEqual(earned.profile,{...profile,level:3});
  assert.deepEqual(earned.progression,{level:3,xp:0});
  assert.equal(planBasePlayerXPAward({...profile,level:125},null,1).progression,null);
  assert.equal(planBasePlayerXPAward(profile,null,0).progression,null);
  assert.throws(()=>planBasePlayerXPAward(profile,{level:3,xp:0},1),/does not match/);
  assert.equal(profile.level,2);
});

test("XP handles level zero, exact boundaries, residual credit and consecutive level-ups", () => {
  const start = Object.freeze({ level: 0, xp: 0 });
  assert.equal(xpForNextLevel(0), 100);
  assert.equal(xpForNextLevel(1), 150);
  assert.equal(xpForNextLevel(2), 300);
  assert.deepEqual(planPlayerXP(start, 99).state, { level: 0, xp: 99 });
  assert.deepEqual(planPlayerXP(start, 100).state, { level: 1, xp: 0 });
  const result = planPlayerXP(start, 551);
  assert.deepEqual(result.state, { level: 3, xp: 1 });
  assert.deepEqual(result.levels, [1, 2, 3]);
  assert.equal(result.credited, 551);
  assert.deepEqual(planPlayerXP({ level: 2, xp: 299 }, 1).state, { level: 3, xp: 0 });
  assert.equal(planPlayerXP(start, 0).changed, false);
  assert.deepEqual(planPlayerXP({ level: 5, xp: 0 }, 13250).state, { level: 10, xp: 0 });
});

test("XP awards compose across all level boundaries and saturate safely at 125", () => {
  for (let level = 0; level < 125; level += 1) {
    const cost = xpForNextLevel(level), start = { level, xp: 0 };
    assert.deepEqual(planPlayerXP(start, cost - 1).state, { level, xp: cost - 1 });
    const final = planPlayerXP(planPlayerXP(start, cost - 1).state, 1);
    assert.deepEqual(final.state, planPlayerXP(start, cost).state);
    assert.deepEqual(final.levels, [level + 1]);
  }
  const cap = planPlayerXP({ level: 0, xp: 0 }, Number.MAX_SAFE_INTEGER);
  assert.deepEqual(cap.state, { level: 125, xp: 0 });
  assert.equal(cap.credited, 32175000);
  assert.equal(cap.levels.length, 125);
  assert.equal(planPlayerXP({ level: 124, xp: 0 }, Number.MAX_SAFE_INTEGER).credited, 768900);
  assert.equal(planPlayerXP(cap.state, 100).credited, 0);
  assert.equal(planPlayerXP(cap.state, 100).changed, false);
  assert.equal(xpForNextLevel(125), null);
});

test("XP rejects corrupt or inherited state and invalid awards without resetting progress", () => {
  for (const state of [null, [], {level:-1,xp:0}, {level:126,xp:0},
    {level:1,xp:150}, {level:125,xp:1}, {level:1,xp:-1}, {level:1,xp:1.5},
    {level:1,xp:0,extra:1}, Object.assign(Object.create({level:1,xp:0}),{a:1,b:2})]) {
    assert.throws(() => validatePlayerXP(state));
  }
  for (const amount of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "1"]) {
    assert.throws(() => planPlayerXP({level:1,xp:0}, amount));
  }
});
