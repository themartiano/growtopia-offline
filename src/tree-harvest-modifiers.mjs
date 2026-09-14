export const HAND_SCYTHE_ITEM_ID = 1_068;
export const HAND_SCYTHE_BODY_PART = 5;
export const HAND_SCYTHE_MAXIMUM_TREE_RARITY_EXCLUSIVE = 100;
export const HAND_SCYTHE_FRUIT_MULTIPLIER = 2;
export const TEA_BASKET_ITEM_ID = 8_908;
export const TEA_BASKET_BODY_PART = 6;
export const DREAMCATCHER_STAFF_ITEM_ID = 6_840;
export const DREAMCATCHER_STAFF_BODY_PART = 5;
export const DREAMCATCHER_MAXIMUM_TREE_RARITY_EXCLUSIVE = 100;
export const DREAMCATCHER_EXTRA_FRUIT_CHANCE = 0.02;
export const DREAMCATCHER_EXTRA_FRUIT_AMOUNT = 1;
export const FUEL_PACK_ITEM_ID = 1_746;
export const FUEL_PACK_BODY_PART = 6;
export const HARVESTER_ITEM_IDS = Object.freeze([1_830, 1_966]);
export const HARVESTER_BODY_PART = 3;
export const HARVESTER_MAXIMUM_TREE_RARITY_EXCLUSIVE = 100;
export const HARVESTER_DOUBLE_FRUIT_CHANCE = 0.1;
export const HARVESTER_FRUIT_MULTIPLIER = 2;
export const HARVESTER_FUEL_COST = 1;

/**
 * Match the description-pinned Hand Scythe without trusting the equipped ID
 * alone. Body part 5 is the catalogue's hand clothing slot.
 */
export function isExactHandScythe(item) {
  return Boolean(
    item &&
      item.id === HAND_SCYTHE_ITEM_ID &&
      item.type === 20 &&
      item.bodyPart === HAND_SCYTHE_BODY_PART,
  );
}

/**
 * Match the description-pinned Tea Basket without trusting its ID alone.
 * Body part 6 is the catalogue's back clothing slot.
 * Its stated break chance is not quantified, so the creative sandbox treats
 * this wearable as non-consuming instead of inventing a probability.
 */
export function isExactTeaBasket(item) {
  return Boolean(
    item &&
      item.id === TEA_BASKET_ITEM_ID &&
      item.type === 20 &&
      item.bodyPart === TEA_BASKET_BODY_PART,
  );
}

/** Match the exact hand-slot Dreamcatcher Staff catalogue record. */
export function isExactDreamcatcherStaff(item) {
  return Boolean(
    item &&
      item.id === DREAMCATCHER_STAFF_ITEM_ID &&
      item.type === 20 &&
      item.bodyPart === DREAMCATCHER_STAFF_BODY_PART,
  );
}

/** Match either exact feet-slot Harvester catalogue record. */
export function isExactHarvester(item) {
  return Boolean(
    item &&
      HARVESTER_ITEM_IDS.includes(item.id) &&
      item.type === 20 &&
      item.bodyPart === HARVESTER_BODY_PART,
  );
}

/** Match the exact back-slot Fuel Pack required by both Harvesters. */
export function isExactFuelPack(item) {
  return Boolean(
    item &&
      item.id === FUEL_PACK_ITEM_ID &&
      item.type === 20 &&
      item.bodyPart === FUEL_PACK_BODY_PART,
  );
}

/**
 * Resolve one explicit Harvester roll.
 *
 * A successful sub-rarity-100 harvest doubles the current base fruit and
 * consumes one equipped Fuel Pack. The caller disables this planner when a
 * Hand Scythe already supplied its mutually-exclusive 2x modifier.
 */
export function planHarvesterFruitAmount(
  seedItem,
  fruitAmount,
  equippedFeetItem,
  equippedBackItem,
  fuelPackCount,
  sample,
) {
  const amount = Number.isInteger(fruitAmount) && fruitAmount >= 0
    ? fruitAmount
    : 0;
  const eligible = Boolean(
    amount > 0 &&
      seedItem?.type === 19 &&
      Number.isInteger(seedItem.rarity) &&
      seedItem.rarity > 0 &&
      seedItem.rarity < HARVESTER_MAXIMUM_TREE_RARITY_EXCLUSIVE &&
      isExactHarvester(equippedFeetItem) &&
      isExactFuelPack(equippedBackItem) &&
      Number.isInteger(fuelPackCount) &&
      fuelPackCount >= HARVESTER_FUEL_COST,
  );
  if (!eligible) {
    return Object.freeze({
      accepted: true,
      amount,
      multiplier: 1,
      modifierItemID: null,
      fuelConsumed: 0,
    });
  }
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    return Object.freeze({
      accepted: false,
      amount,
      multiplier: 1,
      modifierItemID: null,
      fuelConsumed: 0,
      reason: "invalid-harvester-entropy",
    });
  }
  const applies = sample < HARVESTER_DOUBLE_FRUIT_CHANCE;
  return Object.freeze({
    accepted: true,
    amount: applies ? amount * HARVESTER_FRUIT_MULTIPLIER : amount,
    multiplier: applies ? HARVESTER_FRUIT_MULTIPLIER : 1,
    modifierItemID: applies ? equippedFeetItem.id : null,
    fuelConsumed: applies ? HARVESTER_FUEL_COST : 0,
  });
}

/**
 * Resolve the Staff's one explicit harvest roll without hidden entropy.
 *
 * Its pinned description and maintained function page agree on a two-percent
 * chance for rarity-below-100 trees. Contemporary player documentation
 * narrows "extra blocks" to one additional fruit, not a doubled harvest.
 */
export function planDreamcatcherFruitAmount(
  seedItem,
  fruitAmount,
  equippedHandItem,
  sample,
) {
  const amount = Number.isInteger(fruitAmount) && fruitAmount >= 0
    ? fruitAmount
    : 0;
  const eligible = Boolean(
    amount > 0 &&
      seedItem?.type === 19 &&
      Number.isInteger(seedItem.rarity) &&
      seedItem.rarity > 0 &&
      seedItem.rarity < DREAMCATCHER_MAXIMUM_TREE_RARITY_EXCLUSIVE &&
      isExactDreamcatcherStaff(equippedHandItem),
  );
  if (!eligible) {
    return Object.freeze({
      accepted: true,
      amount,
      bonus: 0,
      modifierItemID: null,
    });
  }
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    return Object.freeze({
      accepted: false,
      amount,
      bonus: 0,
      modifierItemID: null,
      reason: "invalid-dreamcatcher-entropy",
    });
  }
  const applies = sample < DREAMCATCHER_EXTRA_FRUIT_CHANCE;
  return Object.freeze({
    accepted: true,
    amount: amount + (applies ? DREAMCATCHER_EXTRA_FRUIT_AMOUNT : 0),
    bonus: applies ? DREAMCATCHER_EXTRA_FRUIT_AMOUNT : 0,
    modifierItemID: applies ? DREAMCATCHER_STAFF_ITEM_ID : null,
  });
}

/**
 * Resolve the Hand Scythe's narrow harvest modifier.
 *
 * The pinned description doubles fruit for trees below rarity 100 and says
 * the tool may break when used. Creative inventory actions never consume
 * equipped items, and the catalogue does not encode that break probability,
 * so this helper deliberately implements only the exact quantity rule.
 */
export function planHandScytheFruitAmount(
  seedItem,
  fruitAmount,
  equippedHandItem,
) {
  const amount = Number.isInteger(fruitAmount) && fruitAmount >= 0
    ? fruitAmount
    : 0;
  const applies = Boolean(
    amount > 0 &&
      seedItem?.type === 19 &&
      Number.isInteger(seedItem.rarity) &&
      seedItem.rarity > 0 &&
      seedItem.rarity < HAND_SCYTHE_MAXIMUM_TREE_RARITY_EXCLUSIVE &&
      isExactHandScythe(equippedHandItem),
  );
  return Object.freeze({
    amount: applies ? amount * HAND_SCYTHE_FRUIT_MULTIPLIER : amount,
    multiplier: applies ? HAND_SCYTHE_FRUIT_MULTIPLIER : 1,
    modifierItemID: applies ? HAND_SCYTHE_ITEM_ID : null,
  });
}
