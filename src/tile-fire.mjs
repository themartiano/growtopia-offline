import { TILE_FLAG_IS_WET, TILE_FLAG_ON_FIRE } from "./tile-water.mjs";
import { TILE_FLAG_IS_ON } from "./tile-extra.mjs";

export const POCKET_LIGHTER_ITEM_ID = 3062;
export const HIGHLY_COMBUSTIBLE_BOX_ITEM_ID = 3090;
export const COMBUSTED_BOX_ITEM_ID = 3128;
export const MAX_WORLD_FIRES = 150;
export const FIRE_IGNITION_EFFECT_ID = 150;
export const FIRE_EXTINGUISH_EFFECT_ID = 149;

// Gurotopia 74603b427823dea5ebe0bc35aa1efdd0311ae80e's tile_change /
// remove_fire paths establish these state transitions and particle IDs.
// The documented 150-fire world limit is recorded in README/BACKLOG.
export function validateFireIgnition(world, tile, { itemLookup = world?.itemLookup } = {}) {
  if (!tile || (tile.fg === 0 && tile.bg === 0)) return "fire-needs-block";
  if (tile.flags & TILE_FLAG_IS_WET) return "fire-target-wet";
  if (tile.flags & TILE_FLAG_ON_FIRE) return "already-burning";
  if (world.tiles.filter((candidate) => candidate.flags & TILE_FLAG_ON_FIRE).length >= MAX_WORLD_FIRES) return "world-fire-limit";
  if (tile.fg === HIGHLY_COMBUSTIBLE_BOX_ITEM_ID && (tile.extra !== undefined || itemLookup?.byID.get(COMBUSTED_BOX_ITEM_ID)?.type !== 17)) return "combustible-contents-unsupported";
  return null;
}

export function igniteTile(tile) {
  tile.flags |= TILE_FLAG_ON_FIRE;
  if (tile.fg === HIGHLY_COMBUSTIBLE_BOX_ITEM_ID) {
    tile.fg = COMBUSTED_BOX_ITEM_ID;
    tile.flags &= ~TILE_FLAG_IS_ON;
  }
}

export function extinguishTile(tile) {
  if (!tile || !(tile.flags & TILE_FLAG_ON_FIRE)) return false;
  tile.flags &= ~TILE_FLAG_ON_FIRE;
  return true;
}
