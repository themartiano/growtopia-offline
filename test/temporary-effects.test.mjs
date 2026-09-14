import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import {
  TEMPORARY_EFFECTS_BY_ITEM_ID,
  TEMPORARY_EFFECT_ITEM_TYPE,
  TEMPORARY_POWER,
  activateTemporaryEffect,
  activeTemporaryPowers,
  nextTemporaryEffectExpiry,
  pruneTemporaryEffects,
  temporaryEffectForItem,
} from "../src/temporary-effects.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));

test("the strict consumable allowlist is pinned by catalogue descriptions", () => {
  assert.deepEqual(Object.keys(TEMPORARY_EFFECTS_BY_ITEM_ID).map(Number), [
    1662,
    5984,
    12152,
    12156,
  ]);
  for (const itemID of [1662, 5984, 12152, 12156]) {
    assert.equal(byID.get(itemID)?.type, TEMPORARY_EFFECT_ITEM_TYPE);
    assert.ok(temporaryEffectForItem(byID.get(itemID)));
  }
  assert.match(byID.get(5984).description, /high jump/i);
  assert.match(byID.get(12152).description, /speedy/i);
  assert.match(byID.get(12156).description, /punch damage/i);
  assert.match(byID.get(1662).description, /immune to Lava and Death Spikes for 5 seconds/i);
  assert.equal(temporaryEffectForItem(byID.get(5986)), null);
});

test("Spike Juice grants its description-exact five-second immunity window", () => {
  const nowMs = 50_000;
  const activated = activateTemporaryEffect(new Map(), byID.get(1662), {
    nowMs,
  });
  assert.equal(activated.power, TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY);
  assert.equal(activated.durationMs, 5_000);
  assert.deepEqual(activeTemporaryPowers(activated.effects, { nowMs }), [
    TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY,
  ]);
  assert.deepEqual(
    activeTemporaryPowers(activated.effects, { nowMs: nowMs + 5_000 }),
    [],
  );
});

test("temporary effects activate, coexist, refresh, and expire deterministically", () => {
  const nowMs = 1_000_000;
  const bunny = activateTemporaryEffect(new Map(), byID.get(5984), { nowMs });
  assert.equal(bunny.accepted, true);
  assert.equal(bunny.power, TEMPORARY_POWER.HIGH_JUMP);
  assert.equal(bunny.durationMs, 30 * 60 * 1000);
  assert.deepEqual(activeTemporaryPowers(bunny.effects, { nowMs }), ["highJump"]);

  const coffee = activateTemporaryEffect(bunny.effects, byID.get(12152), {
    nowMs: nowMs + 1000,
  });
  assert.deepEqual(activeTemporaryPowers(coffee.effects, { nowMs: nowMs + 1000 }), [
    "highJump",
    "speedy",
  ]);
  assert.equal(nextTemporaryEffectExpiry(coffee.effects, { nowMs }), coffee.expiresAt);

  const refreshed = activateTemporaryEffect(coffee.effects, byID.get(12152), {
    nowMs: nowMs + 2000,
  });
  assert.ok(refreshed.expiresAt > coffee.expiresAt);
  const expired = pruneTemporaryEffects(refreshed.effects, {
    nowMs: refreshed.expiresAt,
  });
  assert.deepEqual(expired.expiredPowers, ["speedy"]);
  assert.deepEqual(activeTemporaryPowers(expired.effects, {
    nowMs: refreshed.expiresAt,
  }), ["highJump"]);
});

test("unknown and malformed effect records fail closed", () => {
  const rejected = activateTemporaryEffect(new Map(), byID.get(5986), {
    nowMs: 5000,
  });
  assert.equal(rejected.accepted, false);
  const pruned = pruneTemporaryEffects(
    new Map([
      ["speedy", { itemID: 5984, power: "speedy", expiresAt: 99999 }],
      ["unknown", { itemID: 1, power: "unknown", expiresAt: 99999 }],
    ]),
    { nowMs: 5000 },
  );
  assert.equal(pruned.effects.size, 0);
});
