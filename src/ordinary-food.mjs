import { overlappingAvatarTiles } from "./hazards.mjs";
import { guardianBlocksConsumable } from "./player-consumables.mjs";

// GTPS3 ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e World.h's zero-duration
// "consume" mappings. Only these audited ordinary foods are enabled here;
// other food items can have timed powers, crafting roles or special outcomes.
export const ORDINARY_FOOD_IDS = Object.freeze([
  868, 950, 958, 966, 968, 1580,
  // Harmony, Peace, Longevity and Prosperity Mooncakes; Tangyuan.
  1058, 1094, 1096, 1098, 1374,
]);
export function isOrdinaryFood(item) {
  return item?.type === 8 && item.maxAmount === 200 && ORDINARY_FOOD_IDS.includes(item.id);
}

export function stageOrdinaryFood(world, inventory, item, x, y, targetX, targetY) {
  const reject = reason => ({ accepted: false, reason });
  if (!isOrdinaryFood(item)) return reject("unsupported-food");
  const count = inventory?.get?.(item.id);
  if (!(inventory instanceof Map) || !Number.isInteger(count) || count < 1 || count > 200) return reject("food-not-owned");
  if (guardianBlocksConsumable(world, item)) return reject("consumables-blocked");
  if (!Number.isInteger(x) || !Number.isInteger(y) ||
      !overlappingAvatarTiles(world, targetX, targetY).some(tile => tile.x === x && tile.y === y)) return reject("person-required");
  const afterInventory = new Map(inventory);
  if (count === 1) afterInventory.delete(item.id);
  else afterInventory.set(item.id, count - 1);
  return { accepted: true, inventory: afterInventory, message: ":D`#YUM!``", action: null };
}
