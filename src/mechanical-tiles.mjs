import { isAdventureItem } from './adventure-items.mjs';
// Pinned v5.33 catalogue families whose v27 map framing is fully accounted
// for by the local protocol references.  Keeping these definitions separate
// from the server makes placement/activation policy easy to test without an
// ENet client.

import {
  applyPlacementFacingFlag,
  CATALOG_ITEM_FLAG_FLIPPABLE,
  GAME_PACKET_FLAG_FACING_LEFT,
  TILE_FLAG_FLIPPED_X,
} from "./placement-facing.mjs";

export {
  applyPlacementFacingFlag,
  CATALOG_ITEM_FLAG_FLIPPABLE,
  GAME_PACKET_FLAG_FACING_LEFT,
  TILE_FLAG_FLIPPED_X,
} from "./placement-facing.mjs";

export const TILE_FLAG_IS_ON = 0x0040;

// Audited punch-operated deadly blocks. Other type-45 items have distinct
// triggers (steam, proximity, adventure items) and are not interchangeable.
export const isPunchToggleDeadlyItem = item => item?.type === 45 && item.id === 1226;
export const TILE_FLAG_OPEN_TO_PUBLIC = 0x0080;
export const TILE_FLAG_SILENCED = 0x0200;

export const GATEWAY_ITEM_TYPE = 9;
export const isSignalJammerItem = item => item?.id === 226 && item.type === 12;

export const CHECKPOINT_ITEM_TYPE = 27;
export const SWITCHEROO_ITEM_TYPE = 31;
export const RANDOM_BLOCK_ITEM_TYPE = 36;
export const TOGGLEABLE_ANIMATED_ITEM_TYPE = 12;
export const WIND_ITEM_TYPE = 60;
export const AUDIOVISUAL_ACTION_ITEM_TYPE = 122;

// Type 12 has no TileExtra, but eleven members drive dedicated world mechanics
// (jammers, generators, Bullseye, Mimic Chest, and similar). Keep generic
// fist-toggle behavior to the independently audited audiovisual subset.
export const TOGGLEABLE_ANIMATED_ITEM_IDS = new Set([
  62, 64, 114, 220, 246, 254, 286, 398, 460, 480, 696, 714, 786, 842,
  1048, 1054, 1196, 1448, 1596, 1754, 1942, 2282, 2858, 2964, 3088,
  4380, 5044, 5106, 5242, 5658, 5768, 6076, 6100, 6170, 6176, 6208,
  6306, 6978, 7742, 7862, 7870, 8256, 8524, 9042, 9046, 9328, 9666,
  9688, 10154, 10516, 10700, 10912, 11170, 11530, 11602, 12008,
  12218, 14042, 14320, 15084, 15126,
]);

// The complete ITEM_TYPE_BOOMBOX2 family in the pinned v5.33 catalogue. The
// v5.55 ARM64 parser routes type 122 to its ordinary no-TileExtra path. Its
// later discriminator-65 fallback reads flags2 bit 9; all 47 pinned members
// have that bit clear (including the four whose unrelated primary flags use
// bit 9). The client toggles TILE_FLAG_IS_ON and owns the resulting
// audiovisual/local-physics effects.
export const AUDIOVISUAL_ACTION_ITEM_IDS = new Set([
  6772, // Gravity Well
  7282, // Weather Vane
  7694, // Incense Urn
  8244, // Ceiling Fan
  9240, // Coin: 7th Anniversary Block
  9242, // Rave Haze Light
  9614, // Burrito Broncho Chair
  9630, // Mexican Spinning Top
  9708, // Space Junk Block
  10152, // Mystic Record Player
  10316, // Spooky Window
  10444, // Gavle Goat
  10508, // Winterfest Lantern
  10518, // Windup Musical Box
  10544, // 8th Anniversary Block
  10546, // Roobux Cube
  10682, // Green Fountain
  10736, // Fancy Birdbath
  10814, // Mysterious Color TV
  11252, // Firewood Cradle
  11342, // Halloween Lantern
  11346, // Organ Piano
  11372, // Vintage Jukebox
  11512, // Dancing Snow Globe
  11520, // Frozen Fountain
  11568, // Polka-Dot Ball
  11692, // Dancing Candle
  11900, // Harmonipan
  12012, // Pineapple Fountain
  12196, // Blender Bop
  12440, // WOTD Coin
  12770, // Mary's Mirror
  12778, // Dancing Zombie
  12998, // 10th Anniversary Block
  13014, // Dancing Reindeer
  13038, // Buddy Balloons
  13056, // The Monster Nian
  13146, // Fountain of Love
  13364, // Neon Live Sign
  13446, // Cactus Pot Block
  13954, // Tornado Block
  14162, // 11th Anniversary Block
  14424, // Stage Fog
  14922, // Grow Studios Globe
  15388, // Karaoke Machine
  15484, // Portals
  15492, // Crystal Turret
]);

// These members still use the exact generic type-122 tile toggle, but their
// descriptions promise online event/combat behavior outside this local slice.
// This set is documentation/test policy only; it must not trigger guessed
// encounter Variants, NPCs, or server-side physics.
export const AUDIOVISUAL_ACTION_DEFERRED_BEHAVIOR_ITEM_IDS = new Set([
  12440, // WOTD Coin hunt target
  13056, // Monster Nian fireworks encounter
  13446, // Cactus Pot damage response
  15484, // Portals beast encounter
]);

// The complete type-60 family in the pinned v5.33 catalogue. The exact v5.55
// ARM64 client routes type 60 directly to the no-TileExtra constructor return,
// then applies its own directional force from TILE_FLAG_FLIPPED_X. Keep the
// newer provisional type-144 Conveyor Belt (15486) out of this audited family.
export const WIND_ITEM_IDS = new Set([
  2864, // Summer Breeze
  3232, // Winter Wind
  5518, // Megawatt Bass Speaker
  7018, // Starship Turbo Fan
  10704, // Clover Fan
  11192, // Conveyor Block
  11424, // Space Conveyor Block
]);

export const TILE_EXTRA_TYPE_RANDOM_BLOCK = 8;

export const GATEWAY_ITEM_IDS = new Set([
  60, 224, 552, 686, 972, 1162, 2810, 3126, 4240, 5036, 5748, 5818,
  5820, 7066, 7164, 7860,
]);

export const CHECKPOINT_ITEM_IDS = new Set([
  410, 1770, 1832, 4720, 4882, 6392, 7992, 8062, 8508, 9026, 9198,
  9740, 10568, 11618, 11738, 12676, 12722, 12790, 12940, 12948, 13040,
  13342, 13390, 13470, 13992, 14770, 15408,
]);

export const SWITCHEROO_ITEM_IDS = new Set([
  598, 1446, 1694, 1696, 1698, 1700, 1702, 3286, 4352, 4706, 4710,
  4716, 4738, 4744, 4792, 5032, 5236, 5244, 6104, 7658, 10060, 15090,
  15622,
]);

export const DICE_BLOCK_ITEM_ID = 456;
export const ROSHAMBO_BLOCK_ITEM_ID = 1300;
export const RANDOM_BLOCK_ITEM_IDS = new Set([
  DICE_BLOCK_ITEM_ID,
  ROSHAMBO_BLOCK_ITEM_ID,
]);

export const SAFE_NO_EXTRA_MECHANICAL_ITEM_TYPES = new Set([
  TOGGLEABLE_ANIMATED_ITEM_TYPE,
  GATEWAY_ITEM_TYPE,
  CHECKPOINT_ITEM_TYPE,
  SWITCHEROO_ITEM_TYPE,
  WIND_ITEM_TYPE,
]);

export function isGatewayItem(item) {
  return item?.type === GATEWAY_ITEM_TYPE && GATEWAY_ITEM_IDS.has(item.id);
}

export function isCheckpointItem(item) {
  return (
    item?.type === CHECKPOINT_ITEM_TYPE && CHECKPOINT_ITEM_IDS.has(item.id)
  );
}

export function isSwitcherooItem(item) {
  return (
    item?.type === SWITCHEROO_ITEM_TYPE && SWITCHEROO_ITEM_IDS.has(item.id)
  );
}

export function isRandomBlockItem(item) {
  return (
    item?.type === RANDOM_BLOCK_ITEM_TYPE && RANDOM_BLOCK_ITEM_IDS.has(item.id)
  );
}

export function isToggleableAnimatedItem(item) {
  return (
    item?.type === TOGGLEABLE_ANIMATED_ITEM_TYPE &&
    TOGGLEABLE_ANIMATED_ITEM_IDS.has(item.id)
  );
}

export function isAudiovisualActionItem(item) {
  return (
    item?.type === AUDIOVISUAL_ACTION_ITEM_TYPE &&
    AUDIOVISUAL_ACTION_ITEM_IDS.has(item.id)
  );
}

export function isWindItem(item) {
  return item?.type === WIND_ITEM_TYPE && WIND_ITEM_IDS.has(item.id);
}

function itemForID(itemLookup, itemID) {
  return itemLookup?.byID?.get?.(itemID) ?? itemLookup?.get?.(itemID) ?? null;
}

export function activateCheckpointTile(world, x, y, itemLookup) {
  const tile = world?.tileAt?.(x, y);
  if (!tile || !isCheckpointItem(itemForID(itemLookup, tile.fg))) {
    return {
      accepted: false,
      changedTileIndices: [],
      reason: "not-checkpoint",
    };
  }
  const activeIndex = x + y * world.width;
  const changedTileIndices = [];
  for (let index = 0; index < world.tiles.length; index += 1) {
    const candidate = world.tiles[index];
    if (!isCheckpointItem(itemForID(itemLookup, candidate.fg))) continue;
    const nextFlags = index === activeIndex
      ? candidate.flags | TILE_FLAG_IS_ON
      : candidate.flags & ~TILE_FLAG_IS_ON;
    if (nextFlags !== candidate.flags) {
      candidate.flags = nextFlags;
      changedTileIndices.push(index);
    }
  }
  return {
    accepted: true,
    activeIndex,
    changedTileIndices,
    reason: "checkpoint-activated",
  };
}

export function resolveCheckpointRespawn(
  world,
  savedRespawn,
  itemLookup,
  { fallback = null } = {},
) {
  if (!world?.defaultSpawn || !world?.tileAt) {
    return {
      accepted: false,
      x: 0,
      y: 0,
      usesCheckpoint: false,
      clearSavedRespawn: false,
      reason: "invalid-world",
    };
  }
  const generatedFallback = world.defaultSpawn();
  const fallbackTile =
    Number.isInteger(fallback?.x) &&
    Number.isInteger(fallback?.y) &&
    world.tileAt(fallback.x, fallback.y)
      ? { x: fallback.x, y: fallback.y }
      : generatedFallback;
  if (!savedRespawn || savedRespawn.worldName !== world.name) {
    return {
      accepted: true,
      ...fallbackTile,
      usesCheckpoint: false,
      clearSavedRespawn: false,
      reason: "default-spawn",
    };
  }
  const tile = world.tileAt(savedRespawn.x, savedRespawn.y);
  if (tile && isCheckpointItem(itemForID(itemLookup, tile.fg))) {
    return {
      accepted: true,
      x: savedRespawn.x,
      y: savedRespawn.y,
      usesCheckpoint: true,
      clearSavedRespawn: false,
      reason: "checkpoint-respawn",
    };
  }
  return {
    accepted: true,
    ...fallbackTile,
    usesCheckpoint: false,
    clearSavedRespawn: true,
    reason: "stale-checkpoint",
  };
}

export function initialMechanicalTileFlags(item, { tankState = 0 } = {}) {
  // The ordinary Gateway family is public when placed. Checkpoints and
  // SwitcherROOs begin in their off/default frame. The shared placement helper
  // then applies the catalogue-wide facing rule; the stock client owns the
  // resulting audiovisual/physics behavior.
  const semanticFlags = isGatewayItem(item) ? TILE_FLAG_OPEN_TO_PUBLIC : 0;
  return applyPlacementFacingFlag(semanticFlags, item, { tankState });
}

function randomBlockRange(itemID) {
  if (itemID === DICE_BLOCK_ITEM_ID) return { minimum: 0, maximum: 5 };
  if (itemID === ROSHAMBO_BLOCK_ITEM_ID) return { minimum: 1, maximum: 3 };
  return null;
}

export function sanitizeRandomBlockExtra(value = {}, itemID) {
  const range = randomBlockRange(itemID);
  if (!range) return null;
  const candidate = value && typeof value === "object" ? value.symbol : value;
  return {
    symbol:
      Number.isInteger(candidate) &&
      candidate >= range.minimum &&
      candidate <= range.maximum
        ? candidate
        : range.minimum,
  };
}

export function createRandomBlockExtra(itemID, options = {}) {
  return sanitizeRandomBlockExtra(options, itemID);
}

/**
 * Serialize discriminator 8 followed by the one-byte visible result.
 * This is the complete v27 network TileExtra for Dice and Roshambo blocks.
 */
export function serializeRandomBlockExtra(value = {}, itemID) {
  const extra = sanitizeRandomBlockExtra(value, itemID);
  if (!extra) return null;
  return Buffer.from([TILE_EXTRA_TYPE_RANDOM_BLOCK, extra.symbol]);
}

export function toggleSwitcheroo(tile, item) {
  if (!tile || tile.fg !== item?.id || (!isSwitcherooItem(item) || isAdventureItem(item))) {
    return { changed: false, supported: false, reason: "not-switcheroo" };
  }
  tile.flags = (tile.flags ^ TILE_FLAG_IS_ON) & 0xffff;
  delete tile.extra;
  return {
    changed: true,
    supported: true,
    reason:
      (tile.flags & TILE_FLAG_IS_ON) !== 0
        ? "switcheroo-on"
        : "switcheroo-off",
  };
}

export function toggleAnimatedTile(tile, item) {
  return toggleNoExtraOnFlag(tile, item, isToggleableAnimatedItem, {
    unsupported: "not-toggleable-animated",
    on: "toggleable-animated-on",
    off: "toggleable-animated-off",
  });
}

export function toggleAudiovisualActionTile(tile, item) {
  return toggleNoExtraOnFlag(tile, item, isAudiovisualActionItem, {
    unsupported: "not-audiovisual-action",
    on: "audiovisual-action-on",
    off: "audiovisual-action-off",
  });
}

function toggleNoExtraOnFlag(tile, item, isSupportedItem, reasons) {
  if (!tile || tile.fg !== item?.id || !isSupportedItem(item)) {
    return { changed: false, supported: false, reason: reasons.unsupported };
  }
  tile.flags = (tile.flags ^ TILE_FLAG_IS_ON) & 0xffff;
  delete tile.extra;
  return {
    changed: true,
    supported: true,
    reason:
      (tile.flags & TILE_FLAG_IS_ON) !== 0
        ? reasons.on
        : reasons.off,
  };
}

export function toggleGatewayPublic(tile, item) {
  if (!tile || tile.fg !== item?.id || !isGatewayItem(item)) {
    return { changed: false, supported: false, reason: "not-gateway" };
  }
  tile.flags = (tile.flags ^ TILE_FLAG_OPEN_TO_PUBLIC) & 0xffff;
  delete tile.extra;
  return {
    changed: true,
    supported: true,
    reason:
      (tile.flags & TILE_FLAG_OPEN_TO_PUBLIC) !== 0
        ? "gateway-public"
        : "gateway-private",
  };
}

function unitRandom(random) {
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError("random must return a finite value in [0, 1)");
  }
  return value;
}

export function rollRandomBlock(tile, item, { random = Math.random } = {}) {
  if (!tile || tile.fg !== item?.id || !isRandomBlockItem(item)) {
    return { changed: false, supported: false, reason: "not-random-block" };
  }
  if (typeof random !== "function") {
    throw new TypeError("random must be a function");
  }
  const range = randomBlockRange(item.id);
  const symbol =
    range.minimum +
    Math.floor(unitRandom(random) * (range.maximum - range.minimum + 1));
  const previous = sanitizeRandomBlockExtra(tile.extra, item.id);
  tile.extra = { symbol };
  return {
    changed: previous.symbol !== symbol,
    supported: true,
    reason:
      item.id === DICE_BLOCK_ITEM_ID ? "dice-rolled" : "roshambo-rolled",
    symbol,
  };
}
