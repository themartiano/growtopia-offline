import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { decodeItemCatalog } from "../src/item-catalog.mjs";
import {
  planSeedGrowthStart,
  RING_OF_NATURE_BODY_PART,
  RING_OF_NATURE_GROWTH_PERCENT,
  RING_OF_NATURE_ITEM_ID,
  ringOfNatureGrowthReductionMs,
} from "../src/seed-growth-modifiers.mjs";
import { CLOTHING_SLOTS } from "../src/wearable-effects.mjs";

const { items } = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(items.map((item) => [item.id, item]));
const ring = byID.get(RING_OF_NATURE_ITEM_ID);

test("Ring of Nature catalogue evidence pins an exact two-percent hand effect", () => {
  assert.equal(ring.name, "Ring of Nature");
  assert.equal(ring.type, 20);
  assert.equal(ring.bodyPart, RING_OF_NATURE_BODY_PART);
  assert.equal(CLOTHING_SLOTS[RING_OF_NATURE_BODY_PART], "hand");
  assert.equal(RING_OF_NATURE_GROWTH_PERCENT, 2);
  assert.match(
    ring.description,
    /Reduces the grow time of seeds by 2% when planting or splicing!/u,
  );
});

test("the exact Ring applies an integer-millisecond reduction to every seed only", () => {
  let seeds = 0;
  for (const item of items) {
    const reduction = ringOfNatureGrowthReductionMs(item, ring);
    if (item.type === 19) {
      seeds += 1;
      assert.equal(reduction, item.growTime * 20, item.name);
    } else {
      assert.equal(reduction, 0, item.name);
    }
  }
  assert.equal(seeds, 7_898);
});

test("other items and malformed Ring impostors never change seed growth", () => {
  const seed = byID.get(3);
  for (const equippedHandItem of [
    null,
    byID.get(2952),
    { ...ring, id: RING_OF_NATURE_ITEM_ID + 1 },
    { ...ring, type: 17 },
    { ...ring, bodyPart: RING_OF_NATURE_BODY_PART - 1 },
  ]) {
    assert.equal(
      ringOfNatureGrowthReductionMs(seed, equippedHandItem),
      0,
    );
  }
  for (const malformedSeed of [
    null,
    { ...seed, type: 17 },
    { ...seed, id: 0 },
    { ...seed, growTime: -1 },
    { ...seed, growTime: Number.NaN },
  ]) {
    assert.equal(ringOfNatureGrowthReductionMs(malformedSeed, ring), 0);
  }
});

test("seed start planning is deterministic, fail-closed, and epoch-clamped", () => {
  const seed = byID.get(3);
  const nowMs = 1_000_000;
  assert.deepEqual(planSeedGrowthStart(seed, ring, nowMs), {
    modified: true,
    modifierItemID: RING_OF_NATURE_ITEM_ID,
    growthReductionMs: seed.growTime * 20,
    placedAtMs: nowMs - seed.growTime * 20,
    reason: "ring-of-nature-growth-reduction",
  });
  assert.deepEqual(planSeedGrowthStart(seed, ring, 100), {
    modified: true,
    modifierItemID: RING_OF_NATURE_ITEM_ID,
    growthReductionMs: 100,
    placedAtMs: 0,
    reason: "ring-of-nature-growth-reduction",
  });
  for (const invalidNowMs of [-1, Number.NaN, 1.5, "1000"]) {
    assert.deepEqual(planSeedGrowthStart(seed, ring, invalidNowMs), {
      modified: false,
      modifierItemID: null,
      growthReductionMs: 0,
      placedAtMs: null,
      reason: "invalid-placement-clock",
    });
  }
});
