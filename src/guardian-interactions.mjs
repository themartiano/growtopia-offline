import { tileBuildPermission, tileEditPermission } from "./lock-permissions.mjs";
import { isGuardianPineapple } from "./player-consumables.mjs";
import { TILE_FLAG_IS_ON, TILE_FLAG_OPEN_TO_PUBLIC } from "./mechanical-tiles.mjs";
import { applyLocalBreakHit, localPunchBlockDamage } from "./sandbox-protocol.mjs";

// The original client treats Guardian separately from ordinary type-12 props:
// only a healthy hit toggles it; subsequent punches still accumulate damage.
export function planGuardianPunch(world, tile, item, previous, profile, {
  playerUserID = 1, instantBreak = false, adminMode = false, nowMs = Date.now(), itemLookup = world?.itemLookup,
} = {}) {
  if (!world || !tile || tile.fg !== item?.id || !isGuardianPineapple(item)) return { accepted: false, reason: "not-guardian" };
  const canBreak = tileBuildPermission(world, tile, { playerUserID, operation: "break", itemLookup, adminMode }).accepted;
  const canUse = canBreak || tileEditPermission(world, tile, { playerUserID, adminMode }).accepted || Boolean(tile.flags & TILE_FLAG_OPEN_TO_PUBLIC);
  if (!canUse) return { accepted: false, reason: "guardian-access-required" };
  const damage = canBreak ? localPunchBlockDamage(profile, item) : 0;
  const hit = canBreak ? applyLocalBreakHit(previous, item, profile, { nowMs }) : { breaks: false, progress: null };
  const breaks = damage > 0 && (instantBreak || hit.breaks);
  const toggles = !breaks && (!canBreak || previous == null || hit.recovered);
  return { accepted: true, breaks, damage, progress: hit.progress, toggles,
    flags: toggles ? tile.flags ^ TILE_FLAG_IS_ON : tile.flags };
}
