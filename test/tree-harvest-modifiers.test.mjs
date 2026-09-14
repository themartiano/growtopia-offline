import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import {
  DREAMCATCHER_EXTRA_FRUIT_AMOUNT,
  DREAMCATCHER_EXTRA_FRUIT_CHANCE,
  DREAMCATCHER_MAXIMUM_TREE_RARITY_EXCLUSIVE,
  DREAMCATCHER_STAFF_BODY_PART,
  DREAMCATCHER_STAFF_ITEM_ID,
  FUEL_PACK_BODY_PART,
  FUEL_PACK_ITEM_ID,
  HAND_SCYTHE_BODY_PART,
  HAND_SCYTHE_FRUIT_MULTIPLIER,
  HAND_SCYTHE_ITEM_ID,
  HAND_SCYTHE_MAXIMUM_TREE_RARITY_EXCLUSIVE,
  HARVESTER_BODY_PART,
  HARVESTER_DOUBLE_FRUIT_CHANCE,
  HARVESTER_FRUIT_MULTIPLIER,
  HARVESTER_FUEL_COST,
  HARVESTER_ITEM_IDS,
  HARVESTER_MAXIMUM_TREE_RARITY_EXCLUSIVE,
  isExactDreamcatcherStaff,
  isExactFuelPack,
  isExactHandScythe,
  isExactHarvester,
  isExactTeaBasket,
  planDreamcatcherFruitAmount,
  planHarvesterFruitAmount,
  planHandScytheFruitAmount,
  TEA_BASKET_BODY_PART,
  TEA_BASKET_ITEM_ID,
} from "../src/tree-harvest-modifiers.mjs";
import { CLOTHING_SLOTS } from "../src/wearable-effects.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const itemLookup = buildItemLookup(catalogue.items);
const item = (id) => itemLookup.byID.get(id);

test("Hand Scythe catalogue evidence pins the exact narrow harvest rule", () => {
  const scythe = item(HAND_SCYTHE_ITEM_ID);
  assert.equal(scythe.name, "Hand Scythe");
  assert.equal(scythe.type, 20);
  assert.equal(scythe.bodyPart, HAND_SCYTHE_BODY_PART);
  assert.equal(CLOTHING_SLOTS[HAND_SCYTHE_BODY_PART], "hand");
  assert.equal(HAND_SCYTHE_MAXIMUM_TREE_RARITY_EXCLUSIVE, 100);
  assert.equal(HAND_SCYTHE_FRUIT_MULTIPLIER, 2);
  assert.match(scythe.description, /twice as much fruit/u);
  assert.match(scythe.description, /no effect.*rarity 100 or more/u);
  assert.match(scythe.description, /likely to break/u);
  assert.equal(isExactHandScythe(scythe), true);
});

test("Tea Basket catalogue evidence pins the exact back-slot collection rule", () => {
  const basket = item(TEA_BASKET_ITEM_ID);
  assert.equal(basket.name, "Tea Basket");
  assert.equal(basket.type, 20);
  assert.equal(basket.bodyPart, TEA_BASKET_BODY_PART);
  assert.equal(CLOTHING_SLOTS[TEA_BASKET_BODY_PART], "back");
  assert.match(basket.description, /fully-grown tree/u);
  assert.match(basket.description, /directly into your inventory/u);
  assert.match(basket.description, /likely to break/u);
  assert.equal(isExactTeaBasket(basket), true);

  for (const [candidate, label] of [
    [null, "not equipped"],
    [{ ...basket, id: TEA_BASKET_ITEM_ID + 2 }, "wrong ID"],
    [{ ...basket, type: 17 }, "wrong type"],
    [{ ...basket, bodyPart: TEA_BASKET_BODY_PART - 1 }, "wrong slot"],
  ]) {
    assert.equal(isExactTeaBasket(candidate), false, label);
  }
});

test("Dreamcatcher Staff pins one extra fruit on an exact two-percent roll", () => {
  const staff = item(DREAMCATCHER_STAFF_ITEM_ID);
  assert.equal(staff.name, "Dreamcatcher Staff");
  assert.equal(staff.type, 20);
  assert.equal(staff.bodyPart, DREAMCATCHER_STAFF_BODY_PART);
  assert.equal(CLOTHING_SLOTS[DREAMCATCHER_STAFF_BODY_PART], "hand");
  assert.equal(DREAMCATCHER_MAXIMUM_TREE_RARITY_EXCLUSIVE, 100);
  assert.equal(DREAMCATCHER_EXTRA_FRUIT_CHANCE, 0.02);
  assert.equal(DREAMCATCHER_EXTRA_FRUIT_AMOUNT, 1);
  assert.match(staff.description, /2% chance of getting extra blocks/u);
  assert.equal(isExactDreamcatcherStaff(staff), true);

  const rarity99Seed = item(913);
  const applies = planDreamcatcherFruitAmount(
    rarity99Seed,
    3,
    staff,
    0.019999,
  );
  assert.deepEqual(applies, {
    accepted: true,
    amount: 4,
    bonus: 1,
    modifierItemID: DREAMCATCHER_STAFF_ITEM_ID,
  });

  const boundary = planDreamcatcherFruitAmount(
    rarity99Seed,
    3,
    staff,
    0.02,
  );
  assert.deepEqual(boundary, {
    accepted: true,
    amount: 3,
    bonus: 0,
    modifierItemID: null,
  });
  assert.equal(
    planDreamcatcherFruitAmount(item(263), 3, staff, Number.NaN).accepted,
    true,
    "rarity 100 is ineligible and needs no entropy",
  );
  assert.equal(
    planDreamcatcherFruitAmount(rarity99Seed, 3, staff, Number.NaN).reason,
    "invalid-dreamcatcher-entropy",
  );

  for (const candidate of [
    null,
    { ...staff, id: DREAMCATCHER_STAFF_ITEM_ID + 2 },
    { ...staff, type: 17 },
    { ...staff, bodyPart: DREAMCATCHER_STAFF_BODY_PART - 1 },
  ]) {
    assert.equal(isExactDreamcatcherStaff(candidate), false);
    assert.equal(
      planDreamcatcherFruitAmount(rarity99Seed, 3, candidate, Number.NaN).amount,
      3,
    );
  }
});

test("both exact Harvesters use one Fuel Pack for a sub-100 ten-percent double", () => {
  const fuel = item(FUEL_PACK_ITEM_ID);
  assert.equal(fuel.name, "Fuel Pack");
  assert.equal(fuel.type, 20);
  assert.equal(fuel.bodyPart, FUEL_PACK_BODY_PART);
  assert.equal(CLOTHING_SLOTS[FUEL_PACK_BODY_PART], "back");
  assert.equal(isExactFuelPack(fuel), true);
  assert.equal(HARVESTER_MAXIMUM_TREE_RARITY_EXCLUSIVE, 100);
  assert.equal(HARVESTER_DOUBLE_FRUIT_CHANCE, 0.1);
  assert.equal(HARVESTER_FRUIT_MULTIPLIER, 2);
  assert.equal(HARVESTER_FUEL_COST, 1);

  const seed = item(913);
  for (const harvesterID of HARVESTER_ITEM_IDS) {
    const harvester = item(harvesterID);
    assert.equal(harvester.type, 20);
    assert.equal(harvester.bodyPart, HARVESTER_BODY_PART);
    assert.equal(CLOTHING_SLOTS[HARVESTER_BODY_PART], "shoes");
    assert.match(harvester.name, /^Harvester(?: Of Sorrows)?$/u);
    assert.match(harvester.description, /double fruit/u);
    assert.match(harvester.description, /rarity 100/u);
    assert.equal(isExactHarvester(harvester), true);

    assert.deepEqual(
      planHarvesterFruitAmount(seed, 3, harvester, fuel, 2, 0.099999),
      {
        accepted: true,
        amount: 6,
        multiplier: 2,
        modifierItemID: harvesterID,
        fuelConsumed: 1,
      },
    );
    assert.deepEqual(
      planHarvesterFruitAmount(seed, 3, harvester, fuel, 2, 0.1),
      {
        accepted: true,
        amount: 3,
        multiplier: 1,
        modifierItemID: null,
        fuelConsumed: 0,
      },
    );
  }

  assert.equal(
    planHarvesterFruitAmount(seed, 3, item(1966), fuel, 1, Number.NaN).reason,
    "invalid-harvester-entropy",
  );
  for (const [feet, back, count] of [
    [null, fuel, 1],
    [item(1966), null, 1],
    [item(1966), fuel, 0],
    [{ ...item(1966), bodyPart: 4 }, fuel, 1],
  ]) {
    const result = planHarvesterFruitAmount(
      seed,
      3,
      feet,
      back,
      count,
      Number.NaN,
    );
    assert.equal(result.accepted, true);
    assert.equal(result.amount, 3);
    assert.equal(result.fuelConsumed, 0);
  }
});

test("only the exact hand-slot Hand Scythe doubles sub-100 tree fruit", () => {
  const scythe = item(HAND_SCYTHE_ITEM_ID);
  const rarity99Seed = item(913);
  assert.equal(rarity99Seed.rarity, 99);

  for (const [equippedHandItem, expectedAmount, label] of [
    [null, 3, "bare hand"],
    [item(2952), 3, "different exact hand wearable"],
    [{ ...scythe, id: HAND_SCYTHE_ITEM_ID + 2 }, 3, "wrong ID"],
    [{ ...scythe, type: 17 }, 3, "wrong type"],
    [{ ...scythe, bodyPart: HAND_SCYTHE_BODY_PART - 1 }, 3, "wrong slot"],
    [scythe, 6, "exact Hand Scythe"],
  ]) {
    const result = planHandScytheFruitAmount(
      rarity99Seed,
      3,
      equippedHandItem,
    );
    assert.equal(result.amount, expectedAmount, label);
    assert.equal(result.multiplier, expectedAmount === 6 ? 2 : 1, label);
    assert.equal(
      result.modifierItemID,
      expectedAmount === 6 ? HAND_SCYTHE_ITEM_ID : null,
      label,
    );
    assert.equal(Object.isFrozen(result), true);
  }
});

test("rarity 100 and above are exact no-effect boundaries", () => {
  const scythe = item(HAND_SCYTHE_ITEM_ID);
  for (const [seedID, rarity] of [
    [913, 99],
    [263, 100],
    [1163, 101],
  ]) {
    const seed = item(seedID);
    assert.equal(seed.rarity, rarity);
    assert.equal(
      planHandScytheFruitAmount(seed, 4, scythe).amount,
      rarity < 100 ? 8 : 4,
      seed.name,
    );
  }
});
