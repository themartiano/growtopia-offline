import { LocalWorld } from "./local-sandbox.mjs";
import { LOCK_ITEM_IDS } from "./tile-extra.mjs";
import { ownsLock, hasDirectLockAccess } from "./lock-permissions.mjs";
import { LOCAL_OWNER_USER_ID } from "./lock-behavior.mjs";

export function removeOwnLockAccess(tile, playerUserID = LOCAL_OWNER_USER_ID) {
  if (!LOCK_ITEM_IDS.has(tile?.fg)) return { accepted: false, changed: false, reason: "lock-gone" };
  if (ownsLock(tile, playerUserID)) return { accepted: false, changed: false, reason: "lock-owner-retained" };
  if (!hasDirectLockAccess(tile, playerUserID)) return { accepted: false, changed: false, reason: "lock-access-not-listed" };
  tile.extra.accessIDs = tile.extra.accessIDs.filter(id => id !== playerUserID);
  return { accepted: true, changed: true, reason: "lock-access-removed" };
}

// Stage all removals together so a failed save leaves the live permissions intact.
export function stageWorldUnaccess(world, { playerUserID = LOCAL_OWNER_USER_ID } = {}) {
  if (!world || !Number.isInteger(playerUserID) || playerUserID <= 0) {
    return { accepted: false, changed: false, reason: "invalid-permission-context" };
  }
  const afterWorld = LocalWorld.fromJSON(JSON.parse(JSON.stringify(world.toJSON())), { itemLookup: world.itemLookup });
  const affectedTileIndices = [];
  for (const [index, tile] of afterWorld.tiles.entries()) {
    if (removeOwnLockAccess(tile, playerUserID).changed) affectedTileIndices.push(index);
  }
  return { accepted: true, changed: affectedTileIndices.length > 0, world: afterWorld, affectedTileIndices };
}
