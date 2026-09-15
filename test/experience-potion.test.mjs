import test from "node:test";
import assert from "node:assert/strict";
import { stageExperiencePotion } from "../src/experience-potion.mjs";
import { encodeParticleEffectPacket } from "../src/particle-effects.mjs";

const item = { id: 1488, type: 8, maxAmount: 200 };
test("Experience Potion debits one and awards exactly 10,000 XP across distinct level costs", () => {
  const inventory = new Map([[18, 1], [1488, 2]]);
  const profile = Object.freeze({ level: 2, displayName: "Potion" });
  const result = stageExperiencePotion(inventory, item, profile, { level: 2, xp: 299 });
  assert.equal(result.accepted, true);
  assert.equal(result.inventory.get(1488), 1);
  assert.equal(result.xp.credited, 10000);
  assert.deepEqual(result.xp.progression, { level: 8, xp: 2749 });
  assert.deepEqual(result.xp.levels, [3, 4, 5, 6, 7, 8]);
  assert.equal(inventory.get(1488), 2);
  assert.equal(profile.level, 2);
  for (const progression of [null, { level: 125, xp: 0 }]) {
    const capped = stageExperiencePotion(new Map([[1488, 1]]), item, { level: 125 }, progression);
    assert.equal(capped.inventory.has(1488), false);
    assert.equal(capped.xp.credited, 0);
    assert.deepEqual(capped.xp.progression, progression);
    assert.deepEqual(capped.xp.levels, []);
  }
});

test("Experience Potion rejects absent/corrupt stacks and seeds without mutation", () => {
  for (const count of [undefined, 0, -1, 1.5, 201, "1"]) {
    const inventory = new Map([[1488, count]]), before = new Map(inventory);
    assert.equal(stageExperiencePotion(inventory, item, { level: 1 }, null).accepted, false);
    assert.deepEqual(inventory, before);
  }
  assert.equal(stageExperiencePotion(new Map([[1489, 1]]), { ...item, id: 1489 }, { level: 1 }, null).accepted, false);
  assert.throws(() => stageExperiencePotion(new Map([[1488, 1]]), item, { level: 2 }, { level: 3, xp: 0 }), /does not match/);
});

test("level-up particle delays use the verified native signed millisecond field", () => {
  for (const delay of [0, 500, 2500, 0x7fffffff]) {
    const packet = encodeParticleEffectPacket(46, 80, 80, delay);
    assert.equal(packet.readInt32LE(24), delay);
    assert.equal(packet.readFloatLE(40), 46);
    assert.equal(packet.readFloatLE(28), 80);
  }
  for (const delay of [-1, 1.5, 0x80000000, NaN, "500"]) {
    assert.throws(() => encodeParticleEffectPacket(46, 80, 80, delay), /delay/);
  }
});
