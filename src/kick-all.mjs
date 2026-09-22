import { worldLockTile } from './lock-behavior.mjs';
import { hasDirectLockAccess } from './lock-permissions.mjs';
import { performance } from 'node:perf_hooks';
export const KICK_ALL_DELAY_MS = 5000;
export const KICK_ALL_COOLDOWN_MS = 600000;

// Pending actions and cooldowns belong to the world within this server process.
// Resolve occupants and permissions again at execution, not from a stale list.
export function createKickAllController({ players, kick, announce, now = () => performance.now(), schedule = (fn, ms) => { const timer = setTimeout(fn, ms); timer.unref(); return timer; } }) {
  const nextAllowed = new Map(), pending = new WeakMap();
  const request = actor => {
    const world = actor?.world, lock = worldLockTile(world);
    if (!actor?.loggedIn || !actor.inWorld || actor.worldName !== world?.name || !hasDirectLockAccess(lock?.tile, actor.userID)) {
      return { accepted: false, reason: 'world-lock-access-required' };
    }
    const time = now(), remaining = (nextAllowed.get(world.name) ?? -Infinity) - time;
    if (remaining > 0) return { accepted: false, reason: 'cooldown', remainingMs: remaining };
    const ownerUserID = lock.tile.extra.ownerUserID, connectionID = actor.connectionID;
    nextAllowed.set(world.name, time + KICK_ALL_COOLDOWN_MS);
    const token = {}; pending.set(actor, token);
    schedule(() => {
      if (pending.get(actor) !== token) return;
      pending.delete(actor);
      const occupants = [...players()];
      if (!occupants.includes(actor)) return;
      const currentLock = worldLockTile(world);
      if (!actor.loggedIn || !actor.inWorld || actor.world !== world || actor.worldName !== world.name || actor.connectionID !== connectionID ||
          !currentLock || currentLock.index !== lock.index || currentLock.tile.extra?.ownerUserID !== ownerUserID ||
          !hasDirectLockAccess(currentLock.tile, actor.userID)) return;
      for (const target of occupants) {
        if (target.loggedIn && target.inWorld && target.worldName === world.name && target.world === world &&
            !hasDirectLockAccess(currentLock.tile, target.userID)) kick(actor, target);
      }
    }, KICK_ALL_DELAY_MS);
    announce(actor, world.name);
    return { accepted: true };
  };
  request.cancel = actor => pending.delete(actor);
  return request;
}
