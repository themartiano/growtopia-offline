import { MAX_INVENTORY_ENTRIES } from "./inventory-codec.mjs";
import { clothingSlotForItem, createClothingSlots } from "./wearable-effects.mjs";

// Both directions of each currency pair are stated explicitly by the pinned
// v22 item descriptions. Bucket descriptions specify opening only; ordinary
// war balloons retain their projectile behavior and are not auto-compressed.
export const TOKEN_CURRENCY_PAIRS = Object.freeze([
  [1486, 6802], // Growtoken / Mega Growtoken
  [4298, 4300], // Caduceus / Golden Caduceus
  [4354, 4356], // Wolf Ticket / Enchanted Wolf Ticket
  [4450, 4452], // Zombie Brain / Pile of Zombie Brains
  [4612, 4614], // Mac n' Cheese Star / Plethora Of Mac n' Cheese Stars
  [6418, 6734], // Buckazoid / Mega Buckazoid
].map((pair) => Object.freeze(pair)));

export const WAR_BALLOON_BUCKET_PAIRS = Object.freeze([
  [4850, 4844], [4852, 4846], [4854, 4848],
].map((pair) => Object.freeze(pair)));

// Pinned GTopia caaddd843efc5e8b295979a7dd3eb5eb9f005202,
// Configs/consumable_data.txt supplies the first nine recipes. Quantities named by catalogue descriptions
// independently agree; dust/confetti quantities come from that reference.
export const INVENTORY_CRAFT_RECIPES = Object.freeze([
  [2000, 20, 1998, 20, true], // Dragon Bone -> Skeletal Dragon Claw
  [1212, 25, 1190, 20, true], // Black Fur -> Black Cat Leash
  [1234, 4, 1206, 20, true], // Devil Wing Fragment -> Devil Wings
  [2288, 100, 2284, 41, false], // Party Confetti -> Weather Machine - Party
  [2410, 200, 2408, 3, false], // Emerald Shard -> Emerald Lock
  [4426, 200, 4428, 3, false], // Ruby Shard -> Ruby Lock
  [2034, 200, 2035, 19, false], // Comet Dust -> Starseed
  [2036, 200, 2037, 19, false], // Antimatter Dust -> Galactic Starseed
  [3110, 25, 1166, 20, true], // Cape Tatters -> Vampire Cape
  // Additional catalogue/community recipes; provenance and equip uncertainty
  // are recorded in docs/inventory-crafting.md.
  [1152, 10, 1150, 20, false], // Zorbnik DNA -> Zorbnik Leash
  [1510, 10, 1512, 20, false], // Blarney Pebble -> Pet Leprechaun
  [4236, 10, 4234, 37, false], // Extractium Shard -> Extractium Ore
  [8534, 100, 8536, 20, false], // Vaccine Drop -> UV Vaccine
  [2412, 4, 528, 8, false], // Cloverleaf -> Lucky Clover
  [4490, 200, 4455, 19, false], // Mutated Cell -> Mutated Seed
  [2290, 100, 2282, 12, false], // Party Tunes -> Party Boombox
  [3318, 100, 3336, 8, false], // Silk Thread - Red -> matching Silk Bolt
  [3320, 100, 3338, 8, false], // Silk Thread - Green -> matching Silk Bolt
  [3322, 100, 3340, 8, false], // Silk Thread - Blue -> matching Silk Bolt
  [3324, 100, 3342, 8, false], // Silk Thread - Black -> matching Silk Bolt
  [3326, 100, 3344, 8, false], // Silk Thread - White -> matching Silk Bolt
  [3328, 100, 3346, 8, false], // Silk Thread - Grey -> matching Silk Bolt
  [3330, 100, 3348, 8, false], // Silk Thread - Yellow -> matching Silk Bolt
  [3332, 100, 3350, 8, false], // Silk Thread - Purple -> matching Silk Bolt
  [3334, 100, 3352, 8, false], // Silk Thread - Aqua -> matching Silk Bolt
  [8936, 200, 8938, 8, false], // Wood Chips -> Woven Wood Bolt
  [3890, 100, 3892, 8, false], // Wool -> Wool Bolt
  [3122, 16, 3120, 20, true], // Teeny Wing Fragment -> Teeny Devil Wings
].map(([sourceID, sourceAmount, targetID, targetType, equip]) =>
  Object.freeze({ sourceID, sourceAmount, targetID, targetType, equip })));

const conversions = new Map();
export const PUMPKIN_CANDY_REQUIREMENTS = Object.freeze([
  [5216,20], [5218,20], [5220,20], [5214,20], [5232,20], [5222,20],
  [5238,17], [5240,17], [5244,31], [5246,11], [5236,31], [5224,20],
].map(([itemID,type]) => Object.freeze({itemID,type})));
export const HAZMAT_CRAFTING_OUTFIT = Object.freeze({ hair: 4652, shirt: 4650, pants: 4648, shoes: 4646 });
export const RADIOACTIVE_BIT_RECIPES = Object.freeze([
  [5632, 50], [5634, 25], [5636, 10],
].map(([sourceID, sourceAmount]) => Object.freeze({ sourceID, sourceAmount, targetID: 5526 })));

function add(sourceID, sourceAmount, targetID, targetAmount, type, targetType = type, equip = false, requiredClothing = null, requiredItems = []) {
  conversions.set(sourceID, Object.freeze({ sourceID, sourceAmount, targetID, targetAmount, type, targetType, equip, requiredClothing, requiredItems: Object.freeze(requiredItems) }));
}
for (const [small, large] of TOKEN_CURRENCY_PAIRS) {
  add(small, 100, large, 1, 37);
  add(large, 1, small, 100, 37);
}
for (const [bucket, balloon] of WAR_BALLOON_BUCKET_PAIRS) add(bucket, 1, balloon, 100, 8);
for (const recipe of INVENTORY_CRAFT_RECIPES) add(recipe.sourceID, recipe.sourceAmount, recipe.targetID, 1, 8, recipe.targetType, recipe.equip);
for (const recipe of RADIOACTIVE_BIT_RECIPES) add(recipe.sourceID, recipe.sourceAmount, recipe.targetID, 1, 8, 8, false, HAZMAT_CRAFTING_OUTFIT);
add(5256, 100, 5234, 1, 8, 20, false, null, PUMPKIN_CANDY_REQUIREMENTS);

export function inventoryConversionSpec(item) {
  const spec = conversions.get(item?.id);
  return spec && item.type === spec.type && item.maxAmount === 200 ? spec : null;
}

/** Consume one complete batch only after the whole resulting stack can fit. */
export function stageInventoryConversion(inventory, item, itemLookup, { maximumEntries = MAX_INVENTORY_ENTRIES, clothing = {} } = {}) {
  const spec = inventoryConversionSpec(item);
  if (!spec) return { handled: false, changed: false, reason: "not-inventory-conversion" };
  const unchanged = (reason) => ({ ...spec, handled: true, changed: false, reason });
  if (!(inventory instanceof Map) || !Number.isInteger(maximumEntries) || maximumEntries < 1 || inventory.size > maximumEntries) {
    return unchanged("invalid-inventory");
  }
  const target = itemLookup?.byID?.get(spec.targetID);
  const slot = clothingSlotForItem(target);
  if (target?.type !== spec.targetType || target.maxAmount !== 200 || (spec.equip && !slot)) return unchanged("conversion-catalogue-mismatch");
  const count = (id) => inventory.has(id) ? inventory.get(id) : 0;
  const sourceCount = count(spec.sourceID);
  const targetCount = count(spec.targetID);
  for (const [id, amount] of [[spec.sourceID, sourceCount], [spec.targetID, targetCount]]) {
    if (!Number.isInteger(amount) || amount < (inventory.has(id) ? 1 : 0) || amount > 200) return unchanged("invalid-inventory");
  }
  if (sourceCount < spec.sourceAmount) return unchanged("insufficient-source");
  for (const required of spec.requiredItems) {
    const definition = itemLookup.byID.get(required.itemID);
    if (definition?.type !== required.type || definition.maxAmount !== 200) return unchanged("conversion-catalogue-mismatch");
    const held = inventory.get(required.itemID);
    if (!Number.isInteger(held) || held < 1 || held > 200) {
      return {...unchanged("missing-required-items"), missingItemID: required.itemID};
    }
  }
  for (const [requiredSlot, requiredID] of Object.entries(spec.requiredClothing ?? {})) {
    if (clothingSlotForItem(itemLookup.byID.get(requiredID)) !== requiredSlot) return unchanged("conversion-catalogue-mismatch");
    const owned = inventory.get(requiredID);
    if (clothing?.[requiredSlot] !== requiredID || !Number.isInteger(owned) || owned < 1 || owned > 200) return unchanged("missing-required-clothing");
  }
  if (targetCount + spec.targetAmount > target.maxAmount) return unchanged("target-stack-full");
  const remaining = sourceCount - spec.sourceAmount;
  const afterSize = inventory.size - (remaining === 0 ? 1 : 0) + (inventory.has(spec.targetID) ? 0 : 1);
  if (afterSize > maximumEntries) return unchanged("inventory-full");
  const after = new Map(inventory);
  if (remaining > 0) after.set(spec.sourceID, remaining);
  else after.delete(spec.sourceID);
  after.set(spec.targetID, targetCount + spec.targetAmount);
  return {
    ...spec, handled: true, changed: true, reason: "inventory-converted", inventory: after,
    ...(spec.equip ? { clothing: { ...createClothingSlots(clothing), [slot]: spec.targetID } } : {}),
  };
}
