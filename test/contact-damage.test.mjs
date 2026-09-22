import assert from "node:assert/strict";
import test from "node:test";
import {
  LOCAL_CONTACT_DAMAGE,
  LOCAL_CONTACT_MAX_HEALTH,
  LOCAL_CONTACT_RECOVERY_MS,
  LOCAL_HEAT_CONTACT_STATE_FLAG,
  LOCAL_HEAT_RESIST_MULTIPLIER,
  LOCAL_PAIN_CONTACT_STATE_FLAG,
  applyLocalContactDamage,
  decodeLocalContactState,
  localContactDamageForState,
  localHeatDamageMultiplier,
} from "../src/contact-damage.mjs";

test("decodes each one-shot native contact bit and preserves simultaneous contacts", () => {
  assert.deepEqual(decodeLocalContactState(LOCAL_HEAT_CONTACT_STATE_FLAG), {
    accepted: true,
    heat: true,
    pain: false,
    acid: false,
    contactCount: 1,
    reason: "contact",
  });
  assert.deepEqual(decodeLocalContactState(LOCAL_PAIN_CONTACT_STATE_FLAG), {
    accepted: true,
    heat: false,
    pain: true,
    acid: false,
    contactCount: 1,
    reason: "contact",
  });
  assert.deepEqual(
    decodeLocalContactState(
      LOCAL_HEAT_CONTACT_STATE_FLAG | LOCAL_PAIN_CONTACT_STATE_FLAG,
    ),
    {
      accepted: true,
      heat: true,
      pain: true,
      acid: false,
      contactCount: 2,
      reason: "contact",
    },
  );
  assert.equal(decodeLocalContactState(0x80000000).reason, "no-contact");
});

test("rejects malformed Tank state values without manufacturing contacts", () => {
  for (const state of [-1, 0x1_0000_0000, 0.5, Number.NaN, "64", null]) {
    assert.deepEqual(decodeLocalContactState(state), {
      accepted: false,
      heat: false,
      pain: false,
      acid: false,
      contactCount: 0,
      reason: "invalid-state",
    });
  }
});

test("applies the audited heat multiplier only to heat and never as immunity", () => {
  assert.equal(LOCAL_CONTACT_MAX_HEALTH, 10);
  assert.equal(LOCAL_CONTACT_DAMAGE, 2);
  assert.equal(LOCAL_HEAT_RESIST_MULTIPLIER, 0.5);

  const normalHeat = localContactDamageForState(
    LOCAL_HEAT_CONTACT_STATE_FLAG,
  );
  assert.equal(normalHeat.totalDamage, 2);

  const resistedHeat = localContactDamageForState(
    LOCAL_HEAT_CONTACT_STATE_FLAG,
    { fireDamageMultiplier: 0.5 },
  );
  assert.equal(resistedHeat.heatDamage, 1);
  assert.equal(resistedHeat.totalDamage, 1);

  const resistedPain = localContactDamageForState(
    LOCAL_PAIN_CONTACT_STATE_FLAG,
    { fireDamageMultiplier: 0.5 },
  );
  assert.equal(resistedPain.painDamage, 2);
  assert.equal(resistedPain.totalDamage, 2);

  for (const value of [0, -1, 0.25, 0.75, 2, Number.NaN, "0.5"]) {
    assert.equal(localHeatDamageMultiplier({ fireDamageMultiplier: value }), 1);
  }
});

test("stacks one heat and one pain contact from the same movement packet", () => {
  const both =
    LOCAL_HEAT_CONTACT_STATE_FLAG | LOCAL_PAIN_CONTACT_STATE_FLAG;
  assert.equal(localContactDamageForState(both).totalDamage, 4);
  assert.equal(
    localContactDamageForState(both, { fireDamageMultiplier: 0.5 })
      .totalDamage,
    3,
  );
});

test("explicit temporary heat immunity removes heat but never pain contact", () => {
  const both =
    LOCAL_HEAT_CONTACT_STATE_FLAG | LOCAL_PAIN_CONTACT_STATE_FLAG;
  const result = applyLocalContactDamage(null, both, {}, {
    nowMs: 1_000,
    heatImmune: true,
  });
  assert.equal(result.contact.heat, false);
  assert.equal(result.contact.pain, true);
  assert.equal(result.damage, 2);
  assert.equal(result.currentHealth, 8);

  const heatOnly = applyLocalContactDamage(
    null,
    LOCAL_HEAT_CONTACT_STATE_FLAG,
    {},
    { nowMs: 1_000, heatImmune: true },
  );
  assert.equal(heatOnly.accepted, false);
  assert.equal(heatOnly.reason, "no-contact");
  assert.equal(heatOnly.damage, 0);
});

test("normal heat or pain kills deterministically on the fifth contact", () => {
  for (const flag of [
    LOCAL_HEAT_CONTACT_STATE_FLAG,
    LOCAL_PAIN_CONTACT_STATE_FLAG,
  ]) {
    let health = null;
    for (let hit = 1; hit <= 5; hit += 1) {
      const result = applyLocalContactDamage(health, flag, {}, { nowMs: hit });
      assert.equal(result.currentHealth, Math.max(0, 10 - hit * 2));
      assert.equal(result.died, hit === 5);
      health = result.health;
    }
    assert.equal(health, null);
  }
});

test("half heat damage kills on the tenth contact while pain remains five", () => {
  let health = null;
  const resistant = { fireDamageMultiplier: 0.5 };
  for (let hit = 1; hit <= 10; hit += 1) {
    const result = applyLocalContactDamage(
      health,
      LOCAL_HEAT_CONTACT_STATE_FLAG,
      resistant,
      { nowMs: hit },
    );
    assert.equal(result.currentHealth, Math.max(0, 10 - hit));
    assert.equal(result.died, hit === 10);
    health = result.health;
  }

  health = null;
  for (let hit = 1; hit <= 5; hit += 1) {
    health = applyLocalContactDamage(
      health,
      LOCAL_PAIN_CONTACT_STATE_FLAG,
      resistant,
      { nowMs: hit },
    ).health;
  }
  assert.equal(health, null);
});

test("fully recovers at the five-second inactivity boundary", () => {
  assert.equal(LOCAL_CONTACT_RECOVERY_MS, 5_000);
  const first = applyLocalContactDamage(
    null,
    LOCAL_HEAT_CONTACT_STATE_FLAG,
    {},
    { nowMs: 1_000 },
  );
  const retained = applyLocalContactDamage(
    first.health,
    LOCAL_PAIN_CONTACT_STATE_FLAG,
    {},
    { nowMs: 5_999 },
  );
  assert.equal(retained.previousHealth, 8);
  assert.equal(retained.currentHealth, 6);
  assert.equal(retained.recovered, false);

  const recovered = applyLocalContactDamage(
    retained.health,
    LOCAL_PAIN_CONTACT_STATE_FLAG,
    {},
    { nowMs: 10_999 },
  );
  assert.equal(recovered.previousHealth, 10);
  assert.equal(recovered.currentHealth, 8);
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.resetReason, "inactivity");
});

test("clock rollback and malformed prior health reset safely before damage", () => {
  const rolledBack = applyLocalContactDamage(
    { currentHealth: 2, lastContactAtMs: 9_000 },
    LOCAL_HEAT_CONTACT_STATE_FLAG,
    {},
    { nowMs: 8_999 },
  );
  assert.equal(rolledBack.previousHealth, 10);
  assert.equal(rolledBack.currentHealth, 8);
  assert.equal(rolledBack.recovered, true);
  assert.equal(rolledBack.resetReason, "clock-rollback");

  for (const malformed of [
    { currentHealth: 0, lastContactAtMs: 1 },
    { currentHealth: 11, lastContactAtMs: 1 },
    { currentHealth: 8.5, lastContactAtMs: 1 },
    { currentHealth: 2, lastContactAtMs: -1 },
    { damage: 8, lastContactAtMs: 1 },
  ]) {
    const result = applyLocalContactDamage(
      malformed,
      LOCAL_PAIN_CONTACT_STATE_FLAG,
      {},
      { nowMs: 2 },
    );
    assert.equal(result.currentHealth, 8);
    assert.equal(result.resetReason, "invalid-health");
  }
});

test("invalid time or no-contact packets never apply damage", () => {
  const previous = { currentHealth: 4, lastContactAtMs: 1_000 };
  const invalidTime = applyLocalContactDamage(
    previous,
    LOCAL_HEAT_CONTACT_STATE_FLAG,
    {},
    { nowMs: Number.NaN },
  );
  assert.equal(invalidTime.accepted, false);
  assert.equal(invalidTime.reason, "invalid-time");
  assert.deepEqual(invalidTime.health, previous);

  const noContact = applyLocalContactDamage(previous, 0, {}, { nowMs: 9_000 });
  assert.equal(noContact.accepted, false);
  assert.equal(noContact.reason, "no-contact");
  assert.equal(noContact.damage, 0);
  assert.deepEqual(noContact.health, previous);
});
