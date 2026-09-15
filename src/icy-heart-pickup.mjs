import { MAX_INVENTORY_ENTRIES } from "./inventory-codec.mjs";
import { overlappingAvatarTiles, LOCAL_AVATAR_WIDTH, LOCAL_AVATAR_HEIGHT, LOCAL_TILE_SIZE } from "./hazards.mjs";

export const ICY_HEART_PICKUP_ID = 3212;
export const ICY_HEART_ID = 3210;

// The marker remains in the world. Eligibility depends on the backpack, so
// storing or consuming a previous heart permits another visit.
export function stageIcyHeartPickup(world, inventory, x, y, {
  maximumEntries = MAX_INVENTORY_ENTRIES,
  itemLookup = world?.itemLookup,
} = {}) {
  const reject = reason => ({ accepted: false, reason });
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 ||
      !Number.isInteger(world?.width) || !Number.isInteger(world?.height) ||
      x + LOCAL_AVATAR_WIDTH > world.width * LOCAL_TILE_SIZE ||
      y + LOCAL_AVATAR_HEIGHT > world.height * LOCAL_TILE_SIZE) return reject("invalid-position");
  if (!overlappingAvatarTiles(world, x, y).some(({tile}) => tile.fg === ICY_HEART_PICKUP_ID)) return reject("no-pickup-contact");
  if (!(inventory instanceof Map) || !Number.isInteger(maximumEntries) || maximumEntries < 1) return reject("invalid-inventory");
  const held = inventory.get(ICY_HEART_ID) ?? 0;
  if (!Number.isInteger(held) || held < 0) return reject("invalid-inventory");
  if (held > 0) return reject("heart-already-held");
  const item = itemLookup?.byID?.get(ICY_HEART_ID) ?? itemLookup?.get?.(ICY_HEART_ID);
  if (item?.type !== 37) return reject("invalid-heart-item");
  if (!inventory.has(ICY_HEART_ID) && inventory.size >= maximumEntries) return reject("inventory-full");
  if (inventory.size > maximumEntries) return reject("inventory-full");
  const after = new Map(inventory);
  after.set(ICY_HEART_ID, 1);
  return { accepted: true, reason: "heart-collected", inventory: after };
}
