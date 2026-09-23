import { LOCK_ITEM_IDS, TILE_FLAG_OPEN_TO_PUBLIC } from "./tile-extra.mjs";
import { VIP_ENTRANCE_ID } from './vip-entrance-extra.mjs';
import { isAreaLockItemID, isWorldLockItemID, worldLockTile, LOCAL_OWNER_USER_ID } from "./lock-behavior.mjs";

export function governingLock(world, tile) {
  if (!world || !tile) return null;
  if (LOCK_ITEM_IDS.has(tile.fg)) return tile;
  if (Number.isInteger(tile.parent) && tile.parent > 0) {
    const parent = world.tiles?.[tile.parent];
    if (isAreaLockItemID(parent?.fg)) return parent;
  }
  return worldLockTile(world)?.tile ?? null;
}

export function ownsLock(lock, playerUserID = LOCAL_OWNER_USER_ID) {
  return Number.isInteger(playerUserID) && playerUserID > 0 && lock?.extra?.ownerUserID === playerUserID;
}

export function hasDirectLockAccess(lock, playerUserID = LOCAL_OWNER_USER_ID) {
  return ownsLock(lock, playerUserID) || (Number.isInteger(playerUserID) && playerUserID > 0 && (Array.isArray(lock?.extra?.accessIDs) && lock.extra.accessIDs.includes(playerUserID)));
}

// Ordinary sign/door settings follow owner, listed access and public editing.
// Keep this separate from placement/breaking and owner-only storage controls.
export function tileEditPermission(world, tile, { playerUserID = LOCAL_OWNER_USER_ID, adminMode = false } = {}) {
  if (!world || !tile || !Number.isInteger(playerUserID) || playerUserID <= 0) return { accepted: false, reason: "invalid-permission-context" };
  if (adminMode === true) return { accepted: true, reason: "admin-mode" };
  const lock = governingLock(world, tile);
  if (!lock) return { accepted: true, reason: "unlocked" };
  if (hasDirectLockAccess(lock, playerUserID)) return { accepted: true, reason: "lock-access" };
  if (lock.flags & TILE_FLAG_OPEN_TO_PUBLIC) return { accepted: true, reason: "public-lock" };
  return { accepted: false, reason: "tile-edit-access-required" };
}

export function tileBuildPermission(world, tile, {
  playerUserID = LOCAL_OWNER_USER_ID, operation = "place", item = null,
  itemLookup = world?.itemLookup, adminMode = false,
} = {}) {
  const deny = reason => ({ accepted: false, reason });
  if (!tile || !Number.isInteger(playerUserID) || playerUserID <= 0 || !["place","break"].includes(operation)) return deny("invalid-permission-context");
  if (adminMode === true) return { accepted: true, reason: "admin-mode" };
  if ((operation === 'place' && item?.id === VIP_ENTRANCE_ID) || (operation === 'break' && tile.fg === VIP_ENTRANCE_ID)) {
    const worldLock = worldLockTile(world)?.tile;
    if (!worldLock) return deny('vip-world-lock-required');
    if (!ownsLock(worldLock,playerUserID)) return deny('vip-owner-required');
  }
  const lock = governingLock(world, tile);
  if (operation === "place" && isWorldLockItemID(item?.id) && world.tiles.some(candidate => LOCK_ITEM_IDS.has(candidate.fg) && !ownsLock(candidate,playerUserID))) return deny("other-lock-owner");
  if (!lock) return { accepted: true, reason: "unlocked" };
  if (LOCK_ITEM_IDS.has(tile.fg) || (operation === "place" && item?.type === 3)) {
    return ownsLock(lock,playerUserID) ? { accepted: true, reason: "lock-owner" } : deny("lock-owner-required");
  }
  if (ownsLock(lock,playerUserID)) return { accepted: true, reason: "lock-owner" };
  const direct = hasDirectLockAccess(lock,playerUserID);
  if (lock.fg === 4994) {
    const restricted = !direct || Boolean(lock.extra?.settings & 0x80);
    if (restricted && Boolean(lock.extra?.settings & 0x40) !== (operation === "place")) return deny(operation === "break" ? "builder-build-only" : "builder-break-only");
  }
  if (direct) return { accepted: true, reason: "lock-access" };
  if (lock.flags & TILE_FLAG_OPEN_TO_PUBLIC) return { accepted: true, reason: "public-lock" };
  if (operation === "break" && (itemLookup?.byID?.get(tile.fg || tile.bg)?.flags & 0x1000)) return { accepted: true, reason: "public-block" };
  return deny("tile-access-required");
}
