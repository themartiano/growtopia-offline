import { stageOwnedPlacement } from "./owned-placement.mjs";
import { applyTileFinish, isTileFinishItem, BLOCK_GLUE_ITEM_ID, TILE_FLAG_GLUED } from "./tile-finishes.mjs";
import { guardianBlocksConsumable } from "./player-consumables.mjs";
import { governingLock, hasDirectLockAccess } from "./lock-permissions.mjs";
import { LOCAL_OWNER_USER_ID } from "./lock-behavior.mjs";
import { TILE_FLAG_OPEN_TO_PUBLIC } from "./tile-extra.mjs";

export function stageOwnedTileFinish(world, inventory, item, x, y, {
  itemLookup = world?.itemLookup,
  equippedHandItem = null,
  playerUserID = LOCAL_OWNER_USER_ID,
} = {}) {
  const reject = reason => ({ changed: false, reason });
  const canonical = itemLookup?.byID?.get(item?.id);
  if (!isTileFinishItem(canonical) || canonical.maxAmount !== 200) return reject("unsupported-tile-finish");
  if (guardianBlocksConsumable(world, canonical)) return reject("consumables-blocked");
  const lock = governingLock(world, world?.tileAt?.(x,y));
  if (lock && !hasDirectLockAccess(lock, playerUserID) && !(lock.flags & TILE_FLAG_OPEN_TO_PUBLIC)) {
    return reject("finish-access-required");
  }
  const removingGlue = canonical.id === BLOCK_GLUE_ITEM_ID && Boolean(world?.tileAt?.(x,y)?.flags & TILE_FLAG_GLUED);
  return stageOwnedPlacement(world, inventory, canonical, x, y, {
    itemLookup, allowOccupiedForeground: true, consumeAmount: removingGlue ? 0 : 1,
    applyPlacement: tile => applyTileFinish(tile, canonical, { equippedHandItem }),
  });
}
