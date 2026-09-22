import { isAdventureGorilla, adventureTileFlags } from './adventure-items.mjs';
import { isPunchToggleDeadlyItem, TILE_FLAG_IS_ON } from './mechanical-tiles.mjs';

export const DEADLY_BLOCK_ITEM_TYPE = 6;
export const DEATH_SPIKES_ITEM_ID = 162;
export const LOCAL_AVATAR_WIDTH = 20;
export const LOCAL_AVATAR_HEIGHT = 30;
export const LOCAL_TILE_SIZE = 32;
export const LOCAL_DEATH_COOLDOWN_MS = 1500;

export function isDeadlyBlockItem(item) {
  return item?.type === DEADLY_BLOCK_ITEM_TYPE;
}

function itemForID(itemLookup, itemID) {
  return itemLookup?.byID?.get?.(itemID) ?? itemLookup?.get?.(itemID) ?? null;
}

export function overlappingAvatarTiles(
  world,
  x,
  y,
  {
    width = LOCAL_AVATAR_WIDTH,
    height = LOCAL_AVATAR_HEIGHT,
    tileSize = LOCAL_TILE_SIZE,
  } = {},
) {
  if (
    !world?.tileAt ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(tileSize) ||
    width <= 0 ||
    height <= 0 ||
    tileSize <= 0
  ) {
    return [];
  }
  // Movement positions use the same top-left origin as the 20x30 OnSpawn
  // collision rectangle. Subtract a tiny epsilon from the far edge so merely
  // touching the next 32px tile boundary is not counted as overlap.
  const epsilon = 1e-7;
  const x1 = Math.floor(x / tileSize);
  const y1 = Math.floor(y / tileSize);
  const x2 = Math.floor((x + width - epsilon) / tileSize);
  const y2 = Math.floor((y + height - epsilon) / tileSize);
  const tiles = [];
  for (let tileY = y1; tileY <= y2; tileY += 1) {
    for (let tileX = x1; tileX <= x2; tileX += 1) {
      const tile = world.tileAt(tileX, tileY);
      if (tile) tiles.push({ x: tileX, y: tileY, tile });
    }
  }
  return tiles;
}

export function findDeadlyHazard(world, x, y, itemLookup, options = {}) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { accepted: false, hazard: null, reason: "invalid-position" };
  }
  for (const overlap of overlappingAvatarTiles(world, x, y, options)) {
    const item = itemForID(itemLookup, overlap.tile.fg);
    if (!isDeadlyBlockItem(item) &&
        !((isPunchToggleDeadlyItem(item) || isAdventureGorilla(item)) &&
          (adventureTileFlags(options.adventure, overlap.tile, overlap.x, overlap.y, world.width, options.nowMs) & TILE_FLAG_IS_ON))) continue;
    return {
      accepted: true,
      hazard: {
        x: overlap.x,
        y: overlap.y,
        itemID: item.id,
        itemName: item.name,
      },
      reason: "deadly-contact",
    };
  }
  return { accepted: true, hazard: null, reason: "safe" };
}

export function tryStartDeathCooldown(
  cooldownUntil,
  { nowMs = Date.now(), durationMs = LOCAL_DEATH_COOLDOWN_MS } = {},
) {
  const now = Number.isFinite(nowMs) ? Math.trunc(nowMs) : Date.now();
  const previous = Number.isFinite(cooldownUntil)
    ? Math.max(0, Math.trunc(cooldownUntil))
    : 0;
  if (now < previous) {
    return {
      accepted: false,
      cooldownUntil: previous,
      reason: "death-cooldown",
    };
  }
  const duration = Number.isFinite(durationMs)
    ? Math.max(100, Math.min(10_000, Math.trunc(durationMs)))
    : LOCAL_DEATH_COOLDOWN_MS;
  return {
    accepted: true,
    cooldownUntil: now + duration,
    reason: "death-cooldown-started",
  };
}
