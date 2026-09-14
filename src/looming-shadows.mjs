import { overlappingAvatarTiles } from "./hazards.mjs";

export const LOOMING_SHADOWS_ID = 5238;
export const DEMENTED_COWL_ID = 5234;

// Per-client, per-world transient timers: the native tile timer is not saved.
// See docs/looming-shadows-evidence.md for the pinned countdown branches.
export function advanceLoomingShadows(world, previous, x, y, clothing, inventory, nowMs) {
  const timers = new Map(previous instanceof Map ? previous : []);
  for (const [key, deadline] of timers) {
    const [tx,ty] = key.split(",").map(Number);
    if (!Number.isSafeInteger(deadline) || deadline <= nowMs || world?.tileAt(tx,ty)?.fg !== LOOMING_SHADOWS_ID) timers.delete(key);
  }
  if (!Number.isSafeInteger(nowMs) || nowMs < 0 || !Number.isFinite(x) || !Number.isFinite(y) ||
      x < 0 || y < 0 || x+20 > world?.width*32 || y+30 > world?.height*32) return {timers,hazard:null};
  const owned = inventory?.get(DEMENTED_COWL_ID);
  const immune = clothing?.hair === DEMENTED_COWL_ID && Number.isInteger(owned) && owned > 0 && owned <= 200;
  for (const {x:tx,y:ty,tile} of overlappingAvatarTiles(world,x,y)) {
    if (tile.fg !== LOOMING_SHADOWS_ID) continue;
    const key=`${tx},${ty}`;
    const remaining=(timers.get(key) ?? nowMs)-nowMs;
    if (remaining <= 0) {timers.set(key,nowMs+3000);continue;}
    if (remaining > 1499 || remaining < 1001) continue;
    if (immune) {
      if (remaining <= 1020) timers.set(key,nowMs+1500);
      continue;
    }
    return {timers,hazard:{x:tx,y:ty,itemID:LOOMING_SHADOWS_ID,itemName:"Looming Shadows"}};
  }
  return {timers,hazard:null};
}
