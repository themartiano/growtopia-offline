import { overlappingAvatarTiles } from "./hazards.mjs";

export const CUDDLY_BUNNY_ITEM_ID = 616;
export const GUARDIAN_PINEAPPLE_ITEM_ID = 3616;
export function isGuardianPineapple(item) { return item?.id === GUARDIAN_PINEAPPLE_ITEM_ID && item.type === 12; }
export function guardianBlocksConsumable(world, item) {
  return item?.type === 8 && Boolean(world?.tiles?.some(tile => tile.fg === GUARDIAN_PINEAPPLE_ITEM_ID && (tile.flags & 0x40)));
}

export function stageCuddlyBunny(world, inventory, x, y, avatarX, avatarY, { itemLookup = world?.itemLookup } = {}) {
  const reject = reason => ({ accepted: false, reason });
  const item = itemLookup?.byID?.get(CUDDLY_BUNNY_ITEM_ID);
  if (item?.type !== 8 || item.maxAmount !== 200 || (item.flags & 0x20)) return reject("unsupported-bunny-catalogue");
  const owned = inventory?.get?.(CUDDLY_BUNNY_ITEM_ID);
  if (!(inventory instanceof Map) || !Number.isInteger(owned) || owned < 1 || owned > 200) return reject("bunny-not-owned");
  if (guardianBlocksConsumable(world, item)) return reject("consumables-blocked");
  if (!Number.isInteger(x) || !Number.isInteger(y) || !overlappingAvatarTiles(world, avatarX, avatarY).some(tile => tile.x === x && tile.y === y)) return reject("person-required");
  const afterInventory = new Map(inventory);
  if (owned === 1) afterInventory.delete(CUDDLY_BUNNY_ITEM_ID); else afterInventory.set(CUDDLY_BUNNY_ITEM_ID, owned - 1);
  return { accepted: true, inventory: afterInventory, message: "`4'Awwwww!'``", action: "/love" };
}
