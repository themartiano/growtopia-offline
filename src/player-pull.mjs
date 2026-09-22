import { playerControlLock } from "./player-control-lock.mjs";
import { hasDirectLockAccess, ownsLock } from "./lock-permissions.mjs";

export function planPlayerPull(world, actor, target) {
  const deny = reason => ({ accepted: false, reason });
  if (!actor?.loggedIn || !target?.loggedIn || !actor.inWorld || !target.inWorld ||
      actor.worldName !== world?.name || target.worldName !== world.name) return deny("player-left");
  if (actor.userID === target.userID) return deny("self");
  if (![actor.x, actor.y].every(value => typeof value === "number" && Number.isFinite(value)) ||
      actor.x < 0 || actor.y < 0 || actor.x >= world.width * 32 || actor.y >= world.height * 32) return deny("invalid-destination");
  const lock = playerControlLock(world, target.x, target.y);
  if (!lock || !hasDirectLockAccess(lock, actor.userID)) return deny("target-access-required");
  // GTopia protects the controlling lock's owner. Public editing does not
  // grant player-control access. See docs/player-inspection.md for caveats.
  if (ownsLock(lock, target.userID)) return deny("lock-owner-protected");
  return { accepted: true, x: actor.x, y: actor.y };
}

export function resolvePullTarget(actor, candidates, text, action = "pull") {
  const name = String(text ?? "").trim().toLowerCase();
  if (!actor?.inWorld) return { reason: `Enter a world before using /${action}.` };
  if (!/^[a-z0-9_-]{1,32}$/.test(name)) return { reason: `Usage: /${action} <local profile handle>.` };
  if (name === actor.identityName?.toLowerCase()) return { reason: action === "kick" ? "You give yourself a solid boot to the backside. But what did that really accomplish?" : "Ouch!" };
  const players = [...candidates].filter(p => p !== actor && p.loggedIn && p.inWorld &&
    p.worldName === actor.worldName && typeof p.identityName === "string");
  const exact = players.find(p => p.identityName.toLowerCase() === name);
  if (exact) return { target: exact };
  const matches = name.length >= 3 ? players.filter(p => p.identityName.toLowerCase().startsWith(name)) : [];
  return matches.length === 1 ? { target: matches[0] } : {
    reason: matches.length ? "More than one player matches. Use the full local profile handle."
      : "That local player is not in this world. Use their full handle or a unique prefix of at least three characters.",
  };
}
