import { tileBuildPermission } from "./lock-permissions.mjs";
import { applyLocalBreakHit, localPunchBlockDamage } from "./sandbox-protocol.mjs";
import { isWeatherMachineItem } from "./weather.mjs";

// The catalogue's damaged-machine restriction follows pre-hit health: the
// first hit can change weather; repeated damage cannot until Restore elapses.
export function planWeatherMachinePunch(world, tile, item, previous, profile, {
  playerUserID = 1, instantBreak = false, adminMode = false, nowMs = Date.now(), itemLookup = world?.itemLookup,
} = {}) {
  if (!world || !tile || tile.fg !== item?.id || !isWeatherMachineItem(item)) {
    return { accepted: false, reason: "not-weather-machine" };
  }
  const permission = tileBuildPermission(world, tile, { playerUserID, operation: "break", itemLookup, adminMode });
  if (!permission.accepted) return { accepted: false, reason: permission.reason };
  const damage = localPunchBlockDamage(profile, item);
  const hit = applyLocalBreakHit(previous, item, profile, { nowMs });
  const breaks = damage > 0 && (instantBreak || hit.breaks);
  return { accepted: true, breaks, damage, progress: hit.progress,
    activate: !breaks && (previous == null || hit.recovered) };
}
