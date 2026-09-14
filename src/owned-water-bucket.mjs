import { governingLock, hasDirectLockAccess } from "./lock-permissions.mjs";
import { stageOwnedPlacement } from "./owned-placement.mjs";
import { stageFireExtinguish } from "./firefighting.mjs";
import { applyWaterBucket, isWaterBucketItem, WATER_BUCKET_ITEM_ID, TILE_FLAG_IS_WET, TILE_FLAG_ON_FIRE } from "./tile-water.mjs";
import { guardianBlocksConsumable } from "./player-consumables.mjs";
import { LOCAL_OWNER_USER_ID } from "./lock-behavior.mjs";
import { MAIN_DOOR_ITEM_IDS } from "./tile-extra.mjs";
import { STRONG_ITEM_TYPE } from "./strong-tiles.mjs";

// GTopia caaddd843efc5e8b295979a7dd3eb5eb9f005202 uses
// RandomRangeInt(0, 100) < 75. Its range includes both endpoints.
// This is reference-server evidence, not a current online probability capture.
export function stageOwnedWaterBucket(world, inventory, item, x, y, {
  itemLookup = world?.itemLookup, playerUserID = LOCAL_OWNER_USER_ID,
  scoopRoll = Math.floor(Math.random() * 101), firesExtinguished = 0,
  maximumEntries, positionSamples = [0.5, 0.5],
} = {}) {
  const reject = reason => ({ accepted: false, changed: false, reason });
  const canonical = itemLookup?.byID?.get(item?.id);
  if (!isWaterBucketItem(canonical) || canonical.maxAmount !== 200) return reject("not-water-bucket");
  const count = inventory?.get?.(canonical.id);
  if (!(inventory instanceof Map) || !Number.isInteger(count) || count < 1 || count > canonical.maxAmount) return reject("item-not-owned");
  if (guardianBlocksConsumable(world, canonical)) return reject("consumables-blocked");
  const tile = world?.tileAt?.(x,y);
  if (!Number.isInteger(x) || !Number.isInteger(y) || !tile) return reject("invalid-water-position");
  if (tile.flags & TILE_FLAG_ON_FIRE) {
    // The reference awards the milestone before consuming the bucket, so a
    // full backpack still drops the reward even when this was the last bucket.
    const result = stageFireExtinguish(world, inventory, firesExtinguished, x, y, { itemLookup, maximumEntries, positionSamples });
    if (!result.accepted) return result;
    if (count === 1) result.inventory.delete(WATER_BUCKET_ITEM_ID);
    else result.inventory.set(WATER_BUCKET_ITEM_ID, count - 1);
    return { ...result, changed: true, consumedAmount: 1 };
  }
  const lock = governingLock(world, tile);
  if (lock && !hasDirectLockAccess(lock, playerUserID)) return reject("water-access-required");
  if (MAIN_DOOR_ITEM_IDS.has(tile.fg) || itemLookup.byID.get(tile.fg)?.type === STRONG_ITEM_TYPE) return reject("water-target-protected");
  const scooping = Boolean(tile.flags & TILE_FLAG_IS_WET);
  if (scooping && (!Number.isInteger(scoopRoll) || scoopRoll < 0 || scoopRoll > 100)) return reject("invalid-scoop-roll");
  const result = stageOwnedPlacement(world, inventory, canonical, x, y, {
    itemLookup, allowOccupiedForeground: true, consumeAmount: scooping ? 0 : 1,
    applyPlacement: target => applyWaterBucket(target, canonical),
  });
  if (!result.changed) return { ...result, accepted: false };
  const recoveredAmount = scooping && scoopRoll < 75 && count < canonical.maxAmount ? 1 : 0;
  if (recoveredAmount) result.inventory.set(WATER_BUCKET_ITEM_ID, count + 1);
  return { ...result, accepted: true, recoveredAmount };
}
