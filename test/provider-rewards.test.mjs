import { MAX_INVENTORY_ENTRIES } from "../src/inventory-codec.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import {
  applyProviderReward,
  providerRewardAmount,
  providerRewardSpec,
  SHEEP_PROVIDER_ITEM_ID,
  SHEEP_SHEARS_BODY_PART,
  SHEEP_SHEARS_ITEM_ID,
  SUPPORTED_PROVIDER_REWARD_ITEM_IDS,
  SCIENCE_STATION_REWARD_POOL,
  providerRewardItemID,
} from "../src/provider-rewards.mjs";
import { creditCreativeStack } from "../src/sandbox-protocol.mjs";
import { SAFE_PROVIDER_ITEM_IDS } from "../src/tile-extra.mjs";
import { CLOTHING_SLOTS } from "../src/wearable-effects.mjs";

const { items } = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const lookup = buildItemLookup(items);

const expectedMappings = [
  [866, "Cow", 868, "Milk", 86_400],
  [872, "Chicken", 874, "Egg", 86_400],
  [1044, "Buffalo", 868, "Milk", 86_400],
  [1632, "Coffee Maker", 1634, "Coffee", 86_400],
  [2798, "Well", 822, "Water Bucket", 86_400],
  [3888, "Sheep", 3890, "Wool", 259_200],
  [5116, "Tea Set", 5114, "Tea", 86_400],
];

const expectedUnsupportedSafeProviders = [
  1008, // ATM Machine: random gem currency, not an inventory item.
  1636, // Awkward Friendly Unicorn: unspecified present pool.
  3044, // Tackle Box: unspecified bait pool.
  4858, // Balloon Filling Station: war-balloon output/quantity is unspecified.
  6212, // Surgical Tool Bag: random surgical-tool pool.
  6414, // Star Tool Droid: random Star Tool pool.
  7766, 7770, 7774, 7778, 8050, 9302, // Hatching eggs transform state.
  10450, // Diamond Builders Bonanza: finite charges and Used replacement.
  10656, // Well of Love: input-driven fill state and Dry replacement.
  12680, // Wonder Provider: unspecified block pool and Used replacement.
];

function providerTile(providerItemID, placedAtMs = 1_000) {
  return {
    fg: providerItemID,
    bg: 14,
    parent: 7,
    flags: 0x40,
    extra: {
      kind: "provider",
      placedAtMs,
    },
  };
}

function safeInventoryAdmission(inventory) {
  return ({ itemID, amount }) =>
    creditCreativeStack(inventory, lookup.byID.get(itemID), amount);
}

test("Science Station uses the pinned chemical pool with every weighted boundary covered", () => {
  const provider = lookup.byID.get(928);
  assert.equal(provider.name, "Science Station");
  assert.equal(provider.growTime, 43_200);
  const names = new Map([[918, "Chemical P"], [920, "Chemical B"], [924, "Chemical Y"], [916, "Chemical R"], [914, "Chemical G"]]);
  const spec = providerRewardSpec(928);
  const counts = new Map();
  for (let bucket = 0; bucket < 1024; bucket += 1) {
    const id = providerRewardItemID(spec, bucket / 1024);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  assert.deepEqual([...counts], SCIENCE_STATION_REWARD_POOL.map(({ itemID, weight }) => [itemID, weight]));
  for (const [id, name] of names) assert.equal(lookup.byID.get(id).name, name);
  assert.equal(providerRewardItemID(spec, 1 - Number.EPSILON), 914);
  for (const sample of [null, NaN, Infinity, -0.1, 1, "0"]) {
    assert.equal(providerRewardItemID(spec, sample), null);
  }
});

test("Science Station credits one chosen chemical and never substitutes a full reward stack", () => {
  const provider = lookup.byID.get(928);
  const nowMs = 1_000 + provider.growTime * 1_000;
  for (const rewardSample of [0, 64 / 1024, 184 / 1024, 324 / 1024, 499 / 1024]) {
    const rewardItemID = providerRewardItemID(providerRewardSpec(928), rewardSample);
    const tile = providerTile(928);
    const inventory = new Map();
    const collected = applyProviderReward(tile, provider, {
      nowMs, rewardSample, acceptReward: safeInventoryAdmission(inventory),
    });
    assert.equal(collected.changed, true);
    assert.equal(collected.rewardItemID, rewardItemID);
    assert.deepEqual([...inventory], [[rewardItemID, 1]]);
    assert.equal(tile.extra.placedAtMs, nowMs);
    const fullInventory = new Map([[rewardItemID, 200]]);
    const fullTile = providerTile(928);
    const rejected = applyProviderReward(fullTile, provider, {
      nowMs, rewardSample, acceptReward: safeInventoryAdmission(fullInventory),
    });
    assert.equal(rejected.reason, "provider-reward-rejected");
    assert.deepEqual([...fullInventory], [[rewardItemID, 200]]);
    assert.equal(fullTile.extra.placedAtMs, 1_000);
  }
  const tile = providerTile(928);
  assert.equal(applyProviderReward(tile, provider, {
    nowMs, acceptReward: () => { throw new Error("must not run without explicit entropy"); },
  }).reason, "provider-reward-selection-invalid");
  assert.equal(tile.extra.placedAtMs, 1_000);
});

test("classic provider mappings stay pinned to catalogue IDs and cadence", () => {
  assert.deepEqual(
    [...SUPPORTED_PROVIDER_REWARD_ITEM_IDS],
    [...expectedMappings.map(([providerItemID]) => providerItemID), 928],
  );
  for (const [
    providerItemID,
    providerName,
    rewardItemID,
    rewardName,
    growTimeSeconds,
  ] of
    expectedMappings) {
    const provider = lookup.byID.get(providerItemID);
    const reward = lookup.byID.get(rewardItemID);
    const spec = providerRewardSpec(providerItemID);
    assert.equal(provider.name, providerName);
    assert.equal(provider.type, 38);
    assert.equal(provider.growTime, growTimeSeconds);
    assert.equal(reward.name, rewardName);
    assert.equal(reward.maxAmount, 200);
    assert.deepEqual(spec, {
      providerItemID,
      rewardItemID,
      minimumAmount: 1,
      maximumAmount: 1,
      growTimeSeconds,
    });
    assert.equal(Object.isFrozen(spec), true);
  }
});

test("Sheep Shears catalogue evidence pins the exact hand-slot modifier", () => {
  const sheep = lookup.byID.get(SHEEP_PROVIDER_ITEM_ID);
  const shears = lookup.byID.get(SHEEP_SHEARS_ITEM_ID);
  assert.equal(sheep.name, "Sheep");
  assert.equal(sheep.type, 38);
  assert.equal(shears.name, "Sheep Shears");
  assert.equal(shears.type, 20);
  assert.equal(shears.bodyPart, SHEEP_SHEARS_BODY_PART);
  assert.equal(CLOTHING_SLOTS[SHEEP_SHEARS_BODY_PART], "hand");
  assert.match(shears.description, /get twice as much when you use it to shear a sheep!/u);
});

test("all 23 safe providers are explicitly partitioned without guessed rewards", () => {
  const supported = [...SUPPORTED_PROVIDER_REWARD_ITEM_IDS];
  assert.deepEqual(
    [...SAFE_PROVIDER_ITEM_IDS].sort((left, right) => left - right),
    [...supported, ...expectedUnsupportedSafeProviders].sort(
      (left, right) => left - right,
    ),
  );
  assert.equal(
    new Set([...supported, ...expectedUnsupportedSafeProviders]).size,
    23,
  );
  for (const providerItemID of expectedUnsupportedSafeProviders) {
    assert.equal(providerRewardSpec(providerItemID), null);
  }
});

test("every supported provider credits before resetting its timer", () => {
  const placedAtMs = 1_000;
  for (const [providerItemID, , rewardItemID] of expectedMappings) {
    const provider = lookup.byID.get(providerItemID);
    const nowMs = placedAtMs + provider.growTime * 1_000;
    const tile = providerTile(providerItemID, placedAtMs);
    let admissions = 0;
    const result = applyProviderReward(tile, provider, {
      nowMs,
      acceptReward: ({ itemID, amount }) => {
        admissions += 1;
        assert.equal(itemID, rewardItemID);
        assert.equal(amount, 1);
        assert.equal(tile.extra.placedAtMs, placedAtMs);
        return { accepted: true, credited: amount };
      },
    });
    assert.equal(admissions, 1);
    assert.equal(result.reason, "provider-collected");
    assert.equal(tile.extra.placedAtMs, nowMs);
  }
});

test("equipped hand-slot Sheep Shears double only Sheep's Wool reward", () => {
  const shears = lookup.byID.get(SHEEP_SHEARS_ITEM_ID);
  const sheep = lookup.byID.get(SHEEP_PROVIDER_ITEM_ID);
  const placedAtMs = 1_000;
  const sheepNowMs = placedAtMs + sheep.growTime * 1_000;

  for (const [equippedHandItem, expectedAmount, label] of [
    [null, 1, "bare hand"],
    [lookup.byID.get(2952), 1, "different exact hand wearable"],
    [{ ...shears, id: SHEEP_SHEARS_ITEM_ID + 1 }, 1, "wrong ID"],
    [{ ...shears, type: 17 }, 1, "wrong item type"],
    [{ ...shears, bodyPart: SHEEP_SHEARS_BODY_PART - 1 }, 1, "wrong clothing slot"],
    [shears, 2, "exact Sheep Shears"],
  ]) {
    const tile = providerTile(SHEEP_PROVIDER_ITEM_ID, placedAtMs);
    let admittedAmount = null;
    const result = applyProviderReward(tile, sheep, {
      nowMs: sheepNowMs,
      equippedHandItem,
      acceptReward: ({ amount }) => {
        admittedAmount = amount;
        return { accepted: true, credited: amount };
      },
    });
    assert.equal(admittedAmount, expectedAmount, label);
    assert.equal(result.rewardAmount, expectedAmount, label);
    assert.equal(
      result.modifierItemID,
      expectedAmount === 2 ? SHEEP_SHEARS_ITEM_ID : null,
      label,
    );
  }

  for (const [providerItemID] of expectedMappings) {
    if (providerItemID === SHEEP_PROVIDER_ITEM_ID) continue;
    const provider = lookup.byID.get(providerItemID);
    const tile = providerTile(providerItemID, placedAtMs);
    const result = applyProviderReward(tile, provider, {
      nowMs: placedAtMs + provider.growTime * 1_000,
      equippedHandItem: shears,
      acceptReward: ({ amount }) => ({ accepted: true, credited: amount }),
    });
    assert.equal(result.rewardAmount, 1, provider.name);
    assert.equal(result.modifierItemID, null, provider.name);
  }
});

test("the two-Wool Shears reward remains atomic at the stack boundary", () => {
  const sheep = lookup.byID.get(SHEEP_PROVIDER_ITEM_ID);
  const shears = lookup.byID.get(SHEEP_SHEARS_ITEM_ID);
  const placedAtMs = 1_000;
  const nowMs = placedAtMs + sheep.growTime * 1_000;

  const acceptedTile = providerTile(SHEEP_PROVIDER_ITEM_ID, placedAtMs);
  const acceptedInventory = new Map([[3890, 198]]);
  const accepted = applyProviderReward(acceptedTile, sheep, {
    nowMs,
    equippedHandItem: shears,
    acceptReward: safeInventoryAdmission(acceptedInventory),
  });
  assert.equal(accepted.reason, "provider-collected");
  assert.equal(accepted.rewardAmount, 2);
  assert.equal(accepted.modifierItemID, SHEEP_SHEARS_ITEM_ID);
  assert.equal(acceptedInventory.get(3890), 200);
  assert.equal(acceptedTile.extra.placedAtMs, nowMs);

  const rejectedTile = providerTile(SHEEP_PROVIDER_ITEM_ID, placedAtMs);
  const rejectedBefore = structuredClone(rejectedTile);
  const rejectedInventory = new Map([[3890, 199]]);
  const rejected = applyProviderReward(rejectedTile, sheep, {
    nowMs,
    equippedHandItem: shears,
    acceptReward: safeInventoryAdmission(rejectedInventory),
  });
  assert.equal(rejected.reason, "provider-reward-rejected");
  assert.equal(rejected.rewardReason, "stack-full");
  assert.equal(rejected.rewardAmount, 2);
  assert.equal(rejected.modifierItemID, SHEEP_SHEARS_ITEM_ID);
  assert.equal(rejectedInventory.get(3890), 199);
  assert.deepEqual(rejectedTile, rejectedBefore);

  const mismatchedTile = providerTile(SHEEP_PROVIDER_ITEM_ID, placedAtMs);
  const mismatchedBefore = structuredClone(mismatchedTile);
  const mismatched = applyProviderReward(mismatchedTile, sheep, {
    nowMs,
    equippedHandItem: shears,
    acceptReward: () => ({ accepted: true, credited: 1 }),
  });
  assert.equal(mismatched.reason, "provider-reward-rejected");
  assert.equal(mismatched.rewardReason, "reward-credit-mismatch");
  assert.equal(mismatched.rewardAmount, 2);
  assert.equal(mismatched.modifierItemID, SHEEP_SHEARS_ITEM_ID);
  assert.deepEqual(mismatchedTile, mismatchedBefore);
});

test("provider quantity selection is deterministic, bounded, and fail-closed", () => {
  const spec = providerRewardSpec(866);
  assert.equal(providerRewardAmount(spec), 1);
  assert.equal(providerRewardAmount(spec, 0), 1);
  assert.equal(providerRewardAmount(spec, 0.499_999), 1);
  assert.equal(providerRewardAmount(spec, 0.5), 1);
  assert.equal(providerRewardAmount(spec, 0.999_999), 1);
  for (const malformed of [-1, 1, Number.NaN, Number.POSITIVE_INFINITY, "0"]) {
    assert.equal(providerRewardAmount(spec, malformed), null);
  }
  assert.equal(providerRewardAmount(null, 0), null);
});

test("immature providers retain their timer and report ceiling seconds", () => {
  const placedAtMs = 1_000;
  const tile = providerTile(1632, placedAtMs);
  const before = structuredClone(tile);
  let admissions = 0;
  const result = applyProviderReward(tile, lookup.byID.get(1632), {
    nowMs: placedAtMs + 86_400_000 - 1,
    acceptReward: () => {
      admissions += 1;
      return { accepted: true, credited: 1 };
    },
  });
  assert.deepEqual(result, {
    handled: true,
    changed: false,
    supported: true,
    reason: "provider-charging",
    remainingSeconds: 1,
  });
  assert.equal(admissions, 0);
  assert.deepEqual(tile, before);
});

test("a safely admitted mature reward resets only the provider timer", () => {
  const placedAtMs = 1_000;
  const nowMs = placedAtMs + 86_400_000;
  const tile = providerTile(2798, placedAtMs);
  const inventory = new Map([[822, 199]]);
  const result = applyProviderReward(tile, lookup.byID.get(2798), {
    nowMs,
    quantitySample: 0,
    acceptReward: safeInventoryAdmission(inventory),
  });
  assert.equal(result.reason, "provider-collected");
  assert.equal(result.rewardItemID, 822);
  assert.equal(result.rewardAmount, 1);
  assert.equal(result.rewardResult.credited, 1);
  assert.equal(inventory.get(822), 200);
  assert.deepEqual(tile, {
    fg: 2798,
    bg: 14,
    parent: 7,
    flags: 0x40,
    extra: { kind: "provider", placedAtMs: nowMs },
  });
});

test("safe inventory rejection does not partially credit or consume charge", () => {
  const placedAtMs = 1_000;
  const nowMs = placedAtMs + 86_400_000;
  const tile = providerTile(866, placedAtMs);
  const before = structuredClone(tile);
  const inventory = new Map([[868, 200]]);
  const result = applyProviderReward(tile, lookup.byID.get(866), {
    nowMs,
    quantitySample: 0.75,
    acceptReward: safeInventoryAdmission(inventory),
  });
  assert.equal(result.reason, "provider-reward-rejected");
  assert.equal(result.rewardReason, "stack-full");
  assert.equal(result.rewardAmount, 1);
  assert.equal(inventory.get(868), 200);
  assert.deepEqual(tile, before);
});

test("a full backpack leaves a new provider reward and timer untouched", () => {
  const placedAtMs = 1_000;
  const nowMs = placedAtMs + 86_400_000;
  const tile = providerTile(872, placedAtMs);
  const before = structuredClone(tile);
  const inventory = new Map(
    [...lookup.byID.values()]
      .filter((item) => item.id !== 874 && item.maxAmount > 0)
      .slice(0, MAX_INVENTORY_ENTRIES)
      .map((item) => [item.id, 1]),
  );
  assert.equal(inventory.size, MAX_INVENTORY_ENTRIES);
  const result = applyProviderReward(tile, lookup.byID.get(872), {
    nowMs,
    acceptReward: safeInventoryAdmission(inventory),
  });
  assert.equal(result.rewardReason, "inventory-full");
  assert.equal(inventory.has(874), false);
  assert.deepEqual(tile, before);
});

test("missing, throwing, and dishonest admission handlers fail without reset", () => {
  const placedAtMs = 1_000;
  const nowMs = placedAtMs + 86_400_000;
  const scenarios = [
    [undefined, "reward-handler-missing"],
    [() => { throw new Error("admission failed"); }, "reward-handler-threw"],
    [() => ({ accepted: true, credited: 0 }), "reward-credit-mismatch"],
  ];
  for (const [acceptReward, reason] of scenarios) {
    const tile = providerTile(5116, placedAtMs);
    const before = structuredClone(tile);
    const result = applyProviderReward(tile, lookup.byID.get(5116), {
      nowMs,
      acceptReward,
    });
    assert.equal(result.reason, "provider-reward-rejected");
    assert.equal(result.rewardReason, reason);
    assert.deepEqual(tile, before);
  }
});

test("unsupported, malformed, and rolled-back providers never reset", () => {
  const placedAtMs = 100_000;
  const unsupported = providerTile(1008, placedAtMs);
  const unsupportedBefore = structuredClone(unsupported);
  assert.equal(
    applyProviderReward(unsupported, lookup.byID.get(1008), {
      nowMs: placedAtMs + 79_200_000,
    }).reason,
    "provider-reward-unsupported",
  );
  assert.deepEqual(unsupported, unsupportedBefore);

  for (const [tile, nowMs, expectedReason] of [
    [providerTile(866, placedAtMs), placedAtMs - 1, "provider-clock-rollback"],
    [providerTile(866, placedAtMs), Number.NaN, "provider-timer-invalid"],
    [providerTile(866, placedAtMs), -1, "provider-timer-invalid"],
    [providerTile(866, Number.NaN), placedAtMs, "provider-timer-invalid"],
  ]) {
    const before = structuredClone(tile);
    assert.equal(
      applyProviderReward(tile, lookup.byID.get(866), { nowMs }).reason,
      expectedReason,
    );
    assert.deepEqual(tile, before);
  }
});

test("catalogue mismatch and invalid quantity entropy fail before admission", () => {
  const placedAtMs = 1_000;
  const nowMs = placedAtMs + 86_400_000;
  const alteredProvider = { ...lookup.byID.get(866), growTime: 1 };
  const mismatched = providerTile(866, placedAtMs);
  let admissions = 0;
  assert.equal(
    applyProviderReward(mismatched, alteredProvider, {
      nowMs,
      acceptReward: () => {
        admissions += 1;
        return { accepted: true, credited: 1 };
      },
    }).reason,
    "provider-timer-invalid",
  );
  assert.equal(admissions, 0);

  const invalidEntropy = providerTile(866, placedAtMs);
  assert.equal(
    applyProviderReward(invalidEntropy, lookup.byID.get(866), {
      nowMs,
      quantitySample: 1,
      acceptReward: () => {
        admissions += 1;
        return { accepted: true, credited: 1 };
      },
    }).reason,
    "provider-quantity-invalid",
  );
  assert.equal(admissions, 0);
});
