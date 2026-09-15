import { LocalWorld } from "./local-sandbox.mjs";
import { LOCK_ITEM_IDS, MAX_LOCK_ACCESS_UIDS } from "./tile-extra.mjs";
import { hasDirectLockAccess, ownsLock } from "./lock-permissions.mjs";

// Pinned GTopia LockDialog and GamePlayer::AcceptLockAccess admit 26 positive
// access entries, excluding negative Harmonic Lock tempo metadata.
export const MAX_LOCK_ACCESS_PLAYERS = MAX_LOCK_ACCESS_UIDS;
const validUserID = id => Number.isSafeInteger(id) && id > 0 && id <= 0x7fffffff;
const validConnection = actor => validUserID(actor?.userID)
  && typeof actor.connectionID === "string" && actor.connectionID.length > 0;
const activeInWorld = (actor, world) => validConnection(actor) && actor.inWorld === true && actor.worldName === world?.name;
const accessedCount = tile => new Set((tile.extra?.accessIDs ?? []).filter(id => validUserID(id))).size;
export const lockAccessSnapshot = tile => LOCK_ITEM_IDS.has(tile?.fg)
  ? JSON.stringify({ fg: tile.fg, ownerUserID: tile.extra?.ownerUserID, accessIDs: tile.extra?.accessIDs }) : null;

export function planLockInvitation(world, x, y, owner, target, { revision = 0 } = {}) {
  const reject = reason => ({ accepted: false, reason });
  if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isSafeInteger(revision) || revision < 0
    || !activeInWorld(owner, world) || !activeInWorld(target, world)) return reject("lock-invitation-player-unavailable");
  const tile = world?.tileAt?.(x, y);
  if (!LOCK_ITEM_IDS.has(tile?.fg) || !Array.isArray(tile.extra?.accessIDs)) return reject("lock-gone");
  if (!ownsLock(tile, owner.userID)) return reject("lock-owner-required");
  if (hasDirectLockAccess(tile, target.userID)) return reject("lock-access-already-held");
  if (accessedCount(tile) >= MAX_LOCK_ACCESS_PLAYERS) return reject("lock-access-full");
  return { accepted: true, invitation: {
    worldName: world.name, x, y, itemID: tile.fg,
    ownerUserID: owner.userID, targetUserID: target.userID,
    ownerConnectionID: owner.connectionID, targetConnectionID: target.connectionID,
    revision, snapshot: lockAccessSnapshot(tile),
  } };
}

export function stageLockInvitationAcceptance(world, invitation, owner, target, {
  revision = 0, confirmed = false, itemLookup = world?.itemLookup,
} = {}) {
  const reject = reason => ({ accepted: false, changed: false, reason });
  if (confirmed === false) return { accepted: true, changed: false, reason: "lock-access-cancelled" };
  if (confirmed !== true || !invitation || !activeInWorld(owner, world) || !activeInWorld(target, world)
    || invitation.worldName !== world.name || invitation.ownerUserID !== owner.userID
    || invitation.targetUserID !== target.userID || invitation.ownerConnectionID !== owner.connectionID
    || invitation.targetConnectionID !== target.connectionID || invitation.revision !== revision) return reject("lock-invitation-expired");
  const tile = world.tileAt(invitation.x, invitation.y);
  if (tile?.fg !== invitation.itemID || lockAccessSnapshot(tile) !== invitation.snapshot || !ownsLock(tile, owner.userID)) return reject("lock-invitation-expired");
  if (hasDirectLockAccess(tile, target.userID)) return reject("lock-access-already-held");
  if (accessedCount(tile) >= MAX_LOCK_ACCESS_PLAYERS) return reject("lock-access-full");
  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  afterWorld.tileAt(invitation.x, invitation.y).extra.accessIDs.push(target.userID);
  return { accepted: true, changed: true, reason: "lock-access-added", world: afterWorld,
    x: invitation.x, y: invitation.y, targetUserID: target.userID };
}

export function stageOwnerLockAccessRemoval(world, x, y, playerUserID, removedUserIDs, { snapshot, itemLookup = world?.itemLookup } = {}) {
  const reject = reason => ({ accepted: false, changed: false, reason });
  const tile = world?.tileAt?.(x, y);
  if (!LOCK_ITEM_IDS.has(tile?.fg) || !Array.isArray(tile.extra?.accessIDs)) return reject("lock-gone");
  if (!ownsLock(tile, playerUserID)) return reject("lock-owner-required");
  if (snapshot !== lockAccessSnapshot(tile)) return reject("lock-edit-expired");
  if (!Array.isArray(removedUserIDs) || removedUserIDs.some(id => !validUserID(id) || id === playerUserID || !tile.extra.accessIDs.includes(id))) return reject("invalid-access-removal");
  const removed = new Set(removedUserIDs);
  if (removed.size === 0) return { accepted: true, changed: false, reason: "lock-access-unchanged" };
  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  afterWorld.tileAt(x, y).extra.accessIDs = tile.extra.accessIDs.filter(id => !removed.has(id));
  return { accepted: true, changed: true, reason: "lock-access-removed", world: afterWorld, x, y, removedUserIDs: [...removed] };
}
