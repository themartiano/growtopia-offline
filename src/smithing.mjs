import { MAX_INVENTORY_ENTRIES } from "./inventory-codec.mjs";
import { LocalWorld } from "./local-sandbox.mjs";
import { FORGE_ITEM_ID, forgeTemperature, sanitizeForgeExtra } from "./forge-extra.mjs";
import { clothingSlotForItem } from "./wearable-effects.mjs";
import { tileEditPermission } from "./lock-permissions.mjs";

export const ANVIL_ITEM_ID = 3176;
export const NUCLEAR_FUEL_ITEM_ID = 3196;
export const SMITHING_TOOLS_ITEM_ID = 3180;
export const SMITHING_OUTFIT = Object.freeze({hand: 3174, chest: 3178});
export const SMITHING_RECIPES = Object.freeze([
  [3186, 100, 3190, 37], // Tempered Steel Fragment -> Sword Blade
  [4172, 100, 4174, 17], // Demonic Skull -> Death Metal Block
  [5282, 100, 5284, 37], // Celestial Dust -> Celestial Blade
  [4178, 100, 4180, 20], // Tempered Steel Spike -> Spiked Collar
  [3242, 100, 3244, 37, [[3210, 1, 37]]], // Tempered Axe Fragment + Icy Heart -> Icy Axe Blade
  [6330, 100, 6332, 37], // Embers -> Flaming Feathers
  [3302, 100, 3304, 37], // Tempered Party Tunes -> 80's Tape Deck
  [3762, 100, 3744, 20], // Shark Tooth -> Shark-Tooth Necklace
  [6838, 100, 6844, 20], // Amber Resin -> Amber Necklace
  [3420, 100, 3422, 37], // Roasted Cobra -> Cobra Statuette
  [3612, 100, 3614, 8], // Deep Iron Ingot -> Pick Blade (without Buckle Design)
  [4542, 100, 4544, 37, [[4538, 1, 37]]], // Star Iron Ingot + Bridle Design -> Cosmic Bridle
  [4334, 100, 4336, 37], // Spare Body Part -> Spare Body
  [11656, 100, 11658, 37, [], "lunarnewyear"], // Lucky Golden Ingot -> Lucky Golden Crest
].map(([sourceID, sourceAmount, targetID, targetType, additional = [], requiredEvent = null]) => Object.freeze({
  sourceID, sourceAmount, targetID, targetType, requiredEvent,
  additionalIngredients: Object.freeze(additional.map(([itemID, amount, type]) => Object.freeze({itemID, amount, type}))),
})));
const recipes = new Map(SMITHING_RECIPES.map(recipe => [recipe.sourceID, recipe]));
export const IRON_BUCKLE_RECIPE = Object.freeze({
  sourceID:3612, sourceAmount:100, targetID:3692, targetType:37, requiredEvent:null,
  additionalIngredients:Object.freeze([Object.freeze({itemID:3690,amount:1,type:37})]),
});
export function isSmithingConsumable(item) {
  return item?.type === 8 && (item.id === NUCLEAR_FUEL_ITEM_ID || recipes.has(item.id));
}

export function stageSmithing(world, inventory, clothing, item, x, y, {nowMs = Date.now(), maximumEntries = MAX_INVENTORY_ENTRIES, itemLookup = world?.itemLookup, lunarNewYearActive = false, playerUserID = 1} = {}) {
  const reject = (reason, details = {}) => ({accepted: false, reason, ...details});
  if (!isSmithingConsumable(item) || !Number.isSafeInteger(nowMs) || nowMs < 0) return reject("invalid-smithing-request");
  if (!(inventory instanceof Map) || !Number.isInteger(maximumEntries) || maximumEntries < 1 || inventory.size > maximumEntries) return reject("invalid-inventory");
  const owns = id => Number.isInteger(inventory.get(id)) && inventory.get(id) > 0 && inventory.get(id) <= 200;
  if (!owns(item.id)) return reject("ingredient-not-owned");
  const tile = world?.tileAt(x, y);
  if (!tile) return reject("invalid-target");
  const permission = tileEditPermission(world, tile, { playerUserID });
  if (!permission.accepted) return reject(permission.reason);
  // Carrying the design selects the buckle, even if its output cannot fit.
  // Never fall back to a Pick Blade after failing the selected recipe.
  const recipe = item.id === 3612 && inventory.has(3690) ? IRON_BUCKLE_RECIPE : recipes.get(item.id);
  let forgeX = x, forgeY = y, temperature, updatedAtMs = nowMs;
  if (item.id === NUCLEAR_FUEL_ITEM_ID) {
    if (tile.fg !== FORGE_ITEM_ID) return reject("fuel-needs-forge");
    temperature = forgeTemperature(tile.extra, nowMs);
    const previous = sanitizeForgeExtra(tile.extra);
    if (temperature > 0 && nowMs >= previous.updatedAtMs) {
      // Retain the fractional second so rapid fueling cannot pause cooling.
      updatedAtMs = previous.updatedAtMs + Math.floor((nowMs - previous.updatedAtMs) / 1000) * 1000;
    }
    if (temperature > 0xffffffff - 100) return reject("forge-temperature-full");
  } else {
    if (tile.fg !== ANVIL_ITEM_ID) return reject("ingredient-needs-anvil");
    if (recipe.requiredEvent === "lunarnewyear" && lunarNewYearActive !== true) return reject("lunar-new-year-required");
    if (inventory.get(item.id) < recipe.sourceAmount) return reject("insufficient-ingredients");
    for (const ingredient of recipe.additionalIngredients) {
      const definition = itemLookup?.byID.get(ingredient.itemID);
      if (definition?.type !== ingredient.type || definition.maxAmount !== 200) return reject("catalogue-mismatch");
      if (!owns(ingredient.itemID) || inventory.get(ingredient.itemID) < ingredient.amount) {
        return reject("additional-ingredient-required", {missingItemID: ingredient.itemID, missingAmount: ingredient.amount});
      }
    }
    for (const [slot, id] of Object.entries(SMITHING_OUTFIT)) {
      if (clothingSlotForItem(itemLookup?.byID.get(id)) !== slot) return reject("catalogue-mismatch");
      if (clothing?.[slot] !== id || !owns(id)) return reject("smithing-outfit-required");
    }
    if (!owns(SMITHING_TOOLS_ITEM_ID)) return reject("smithing-tools-required");
    // Adjacent cells share an edge; diagonal forges cannot serve this anvil.
    const adjacent = [[x-1,y],[x+1,y],[x,y-1],[x,y+1]].find(([fx,fy]) => {
      const candidate = world.tileAt(fx,fy);
      return candidate?.fg === FORGE_ITEM_ID && forgeTemperature(candidate.extra, nowMs) >= 1000;
    });
    if (!adjacent) return reject("hot-adjacent-forge-required");
    [forgeX, forgeY] = adjacent;
    if (!tileEditPermission(world, world.tileAt(forgeX, forgeY), { playerUserID }).accepted) return reject("forge-access-required");
    const target = itemLookup?.byID.get(recipe.targetID);
    if (target?.type !== recipe.targetType || target.maxAmount !== 200) return reject("catalogue-mismatch");
    if (inventory.has(recipe.targetID) && !owns(recipe.targetID)) return reject("invalid-inventory");
    if ((inventory.get(recipe.targetID) ?? 0) >= 200) return reject("result-stack-full");
  }
  if (itemLookup?.byID.get(FORGE_ITEM_ID)?.type !== 66 || itemLookup?.byID.get(SMITHING_TOOLS_ITEM_ID)?.type !== 37) return reject("catalogue-mismatch");
  const afterInventory = new Map(inventory);
  const consume = (id, amount) => {
    const remaining = afterInventory.get(id) - amount;
    if (remaining) afterInventory.set(id, remaining); else afterInventory.delete(id);
  };
  consume(item.id, recipe?.sourceAmount ?? 1);
  if (recipe) {
    for (const ingredient of recipe.additionalIngredients) consume(ingredient.itemID, ingredient.amount);
    consume(SMITHING_TOOLS_ITEM_ID, 1);
    afterInventory.set(recipe.targetID, (afterInventory.get(recipe.targetID) ?? 0) + 1);
  }
  if (afterInventory.size > maximumEntries) return reject("backpack-full");
  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), {itemLookup});
  afterWorld.tileAt(forgeX, forgeY).extra = {kind: "forge", temperature: recipe ? 0 : temperature + 100, updatedAtMs};
  return {accepted: true, reason: recipe ? "item-smithed" : "forge-heated", world: afterWorld, inventory: afterInventory, forgeX, forgeY, temperature: recipe ? 0 : temperature + 100, recipe};
}
