import { tileBuildPermission, tileEditPermission } from "./lock-permissions.mjs";
import { isRandomBlockItem, rollRandomBlock, TILE_FLAG_OPEN_TO_PUBLIC } from "./mechanical-tiles.mjs";
import { applyLocalBreakHit, localPunchBlockDamage } from "./sandbox-protocol.mjs";

// A roll and its damage share one native type-8 packet, but different fields.
// Public use permits the roll without granting destruction rights.
export function planRandomBlockPunch(world, tile, item, previous, profile, {
  playerUserID = 1, instantBreak = false, adminMode = false, nowMs = Date.now(), itemLookup = world?.itemLookup,
  random = Math.random,
} = {}) {
  if (!world || !tile || tile.fg !== item?.id || !isRandomBlockItem(item)) {
    return { accepted: false, reason: "not-random-block" };
  }
  const canBreak = tileBuildPermission(world, tile, { playerUserID, operation: "break", itemLookup, adminMode }).accepted;
  const canUse = canBreak || tileEditPermission(world, tile, { playerUserID, adminMode }).accepted || Boolean(tile.flags & TILE_FLAG_OPEN_TO_PUBLIC);
  if (!canUse) return { accepted: false, reason: "random-block-access-required" };
  const damage = canBreak ? localPunchBlockDamage(profile, item) : 0;
  const hit = canBreak ? applyLocalBreakHit(previous, item, profile, { nowMs }) : { breaks: false, progress: null };
  const breaks = damage > 0 && (instantBreak || hit.breaks);
  if (breaks) return { accepted: true, breaks, damage, progress: hit.progress };
  const afterTile = { ...tile, extra: { ...tile.extra } };
  const roll = rollRandomBlock(afterTile, item, { random });
  return { accepted: true, breaks, damage, progress: hit.progress, symbol: roll.symbol, extra: afterTile.extra };
}
