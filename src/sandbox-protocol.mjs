import { isSecurityCameraItem, SECURITY_CAMERA_IDS, SECURITY_CAMERA_WORLD_LIMIT, createCameraExtra } from './security-camera-extra.mjs';
import { isChemicalCombinerItem } from './chemical-combiner-items.mjs';
import { isVIPEntranceItem, sanitizeVIPEntranceExtra } from './vip-entrance-extra.mjs';
import { SUNGATE_ID } from './sungates.mjs';
import { isPortraitItem, sanitizePortraitExtra } from './portrait-extra.mjs';
import { isSteamConductorItem, STEAM_CRANK_ID } from './steam-system.mjs';
import { HEART_MONITOR_ID, HEART_MONITOR_WORLD_LIMIT, isHeartMonitorItem, sanitizeHeartMonitorExtra } from './heart-monitor-extra.mjs';
import { isHowlerItem, sanitizeHowlerExtra } from './howler-extra.mjs';
import { isAdventureItem, isAdventureGorilla } from './adventure-items.mjs';
import { isSupportedTreasure } from './treasure-rewards.mjs';
import { isSilkwormItem, sanitizeSilkwormExtra } from './silkworm-extra.mjs';
import { encodeInventoryData, MAX_INVENTORY_ENTRIES } from "./inventory-codec.mjs";
import { phoneBoothHasContents } from "./phone-booth-inventory.mjs";
import { displayShelfHasContents } from "./display-shelf-inventory.mjs";
import { BUNNY_EGG_ID, MAGIC_EGG_ID, isBunnyEggItem } from "./magic-egg-extra.mjs";
import { isGuardianPineapple } from "./player-consumables.mjs";
import { isForgeItem, sanitizeForgeExtra } from "./forge-extra.mjs";
import { findItem } from "./item-catalog.mjs";
import { TILE_FLAG_GLUED, TILE_PAINT_MASK } from "./tile-finishes.mjs";
import { TILE_FLAG_IS_WET, TILE_FLAG_ON_FIRE, tileEnvironmentFlags } from "./tile-water.mjs";
import { isGivingTreeItem, sanitizeGivingTreeExtra } from "./giving-tree-extra.mjs";
import {
  BULLETIN_ITEM_IDS,
  createBulletinExtra,
  createDoorExtra,
  createDisplayBlockExtra,
  createMannequinExtra,
  createProviderExtra,
  createSeedExtra,
  createSignExtra,
  createWorldLockExtra,
  createXenoniteExtra,
  DOOR_ITEM_IDS,
  DISPLAY_BLOCK_ITEM_ID,
  LOCK_ITEM_IDS,
  MAIN_DOOR_ITEM_IDS,
  MANNEQUIN_ITEM_IDS,
  PORTAL_ITEM_IDS,
  normalizeTileExtra,
  sanitizeProviderExtra,
  sanitizeSeedExtra,
  SAFE_PROVIDER_ITEM_IDS,
  SIGN_ITEM_IDS,
  TILE_FLAG_IS_ON,
  TILE_FLAG_OPEN_TO_PUBLIC,
  TILE_FLAG_WAS_SPLICED,
  WORLD_LOCK_STYLE_ITEM_IDS,
  XENONITE_ITEM_ID,
} from "./tile-extra.mjs";
import {
  applyAreaLockOwnership,
  isAreaLockItemID,
  lockPlacementKind,
  releaseAreaLockOwnership,
  validateAreaLockParents,
} from "./lock-behavior.mjs";
import {
  clearWeatherSourceForTile,
  isWeatherMachineItem,
  sanitizeWorldWeather,
} from "./weather.mjs";
import {
  createRandomBlockExtra,
  initialMechanicalTileFlags,
  isAudiovisualActionItem,
  isCheckpointItem,
  isGatewayItem,
  isRandomBlockItem,
  isSwitcherooItem,
  isToggleableAnimatedItem,
  isPunchToggleDeadlyItem,
  isSignalJammerItem,
  isWindItem,
  TILE_FLAG_SILENCED,
} from "./mechanical-tiles.mjs";
import {
  applyPlacementFacingFlag,
  isFlippableItem,
  TILE_FLAG_FLIPPED_X,
} from "./placement-facing.mjs";
import {
  createSpecialWeatherExtra,
  isSpecialWeatherExtraItem,
} from "./special-weather-extra.mjs";
import {
  createVendingExtra,
  VENDING_ITEM_IDS,
  isVendingItem,
} from "./vending-extra.mjs";
import {
  createDisplayShelfExtra,
  isDisplayShelfItem,
} from "./display-shelf-extra.mjs";
import {
  createStorageExtra,
  isStorageItem,
  sanitizeStorageExtra,
  storageTileHasProtectedContents,
  UNTRADE_A_BOX_ITEM_ID,
} from "./storage-extra.mjs";
import {
  createAudioGearExtra,
  isAudioGearItem,
} from "./audio-gear-extra.mjs";
import {
  createPathMarkerExtra,
  isPathMarkerItem,
} from "./path-marker-extra.mjs";
import {
  createDressupExtra,
  isDressupItem,
  PHONE_BOOTH_ITEM_ID,
} from "./phone-booth-extra.mjs";
import {
  createPaintingEaselExtra,
  isPaintingEaselItem,
} from "./painting-easel-extra.mjs";
import {
  createSpotlightExtra,
  isSpotlightItem,
} from "./spotlight-extra.mjs";
import {
  createCountryFlagExtra,
  isCountryFlagItem,
} from "./country-flag-extra.mjs";
import {
  createStormCloudExtra,
  isStormCloudItem,
} from "./storm-cloud-extra.mjs";
import {
  BEDROCK_ITEM_ID,
  isDataBedrockItem,
  isPermanentBedrockBoundaryTile,
  isPlainStrongItem,
  PLAIN_STRONG_ITEM_IDS,
} from "./strong-tiles.mjs";
import {
  DIGGERS_SPADE_POWER,
  FIRE_HOSE_POWER,
  POSEIDONS_DIGGER_TRIDENT_POWER,
  MINING_MECH_POWER,
} from "./wearable-effects.mjs";
import { planSeedGrowthStart } from "./seed-growth-modifiers.mjs";
import { GAME_TILE_IDS, sanitizeGameTileExtra } from './game-tile-extra.mjs';
import { GAME_GENERATOR_ID, createGameGeneratorExtra } from './game-generator-extra.mjs';
import { CHALLENGE_TIMER_ID, CHALLENGE_FLAG_IDS, sanitizeChallengeFlagExtra, sanitizeChallengeTimerExtra } from './challenge-extra.mjs';
import { maxClientItemID } from "./item-limits.mjs";

export { BEDROCK_ITEM_ID, isPermanentBedrockBoundaryTile };

export { MAX_INVENTORY_ENTRIES };
// The untouched official client hard-rejects these inventory records. Keep the
// recovered list as an executable audit fixture even though the exact-hash
// launcher bypasses this predicate in process-private memory.
export const CLIENT_REJECTED_ITEM_IDS = new Set([
  0, 1, 6, 7, 9, 19, 33, 113, 203, 227, 229, 243, 244, 245, 1401,
  1425, 1459, 1461, 1489, 1493, 1508, 1509, 1675, 1785, 1797, 1805,
  1877, 1905, 2221, 3495, 4073, 4491, 4995, 5481, 5639, 5739, 5814,
  5815, 5817, 5993, 6000, 6021, 6546, 6547, 6548, 6850, 6852, 6864,
  6955, 7180, 7182, 7189, 7194, 7372, 7782, 7975, 8282, 8285, 8287,
  8515, 8625, 8627, 8631, 8633, 8637, 8639, 8643, 8645, 8649, 8651,
  8655, 8657, 8661, 8663, 8667, 8669, 8673, 8675, 8679, 8681, 8685,
  8687, 8691, 8693, 8697, 8699, 8703, 8705, 8709, 8711, 8715, 8717,
  8777, 9299, 9367, 9438, 9471, 9472, 9473, 9475, 9476, 9479, 9490,
  9500, 9540, 9550, 9560, 9570, 9590, 9625, 9629, 9631, 9635, 9636,
  9637, 9639, 9641, 9643, 9649, 9675, 9677, 9679, 9683, 9687, 9713,
  9715, 9717, 9726, 9727, 12251, 12982, 12983, 14490, 14491, 14492,
  14493, 14908, 15025, 15600, 15601,
]);

const CLIENT_REJECTED_FLAGS_2 = (1 << 19) | (1 << 20);
const CLIENT_STILL_REMOVES_ITEM_IDS = new Set([5814]); // explicit Guild Lock path

// These nominal type-17 foregrounds append CBOR payloads in this client
// generation. Treating them as ordinary eight-byte tiles would desynchronize
// the rest of the map stream.
const TYPE_17_WITH_EXTRA_DATA = new Set([
  8624,
  8630,
  8636,
  8642,
  8648,
  8654,
  8660,
  8666,
  8672,
  8678,
  8684,
  8690,
  8696,
  8702,
  8708,
  8714,
  12_598,
  14_662,
  14_666,
  15_376,
  15_546,
]);
const PLAIN_FOREGROUND_ITEM_TYPES = new Set([
  6, 7, 11, 12, 14, 16, 17, 21, 24, 25, 29,
  136, // Acid: native constructor takes the no-extra path, like lava/pain.
]);
const PLAIN_BACKGROUND_ITEM_TYPES = new Set([18, 22, 23, 28]);
export const NORMAL_FIST_BLOCK_DAMAGE = 6;
export const DIGGERS_SPADE_FAST_ITEM_IDS = new Set([2, 14]);
export const POSEIDONS_DIGGER_FAST_ITEM_IDS = new Set([850, 1536]);
const MINING_MECH_FAST_ITEM_IDS = new Set([3556, 3564, 9380, 9382]);
export const GROW_SPRAY_FERTILIZER_ITEM_ID = 228;
export const GROW_SPRAY_ADVANCE_MS = 60 * 60 * 1_000;
export const TARGETED_GROW_SPRAY_ADVANCE_MS = Object.freeze({
  228: GROW_SPRAY_ADVANCE_MS, // Grow Spray Fertilizer
  1062: 30 * 24 * 60 * 60 * 1_000, // Ultra Grow Spray
  1778: 24 * 60 * 60 * 1_000, // Deluxe Grow Spray
  10_672: GROW_SPRAY_ADVANCE_MS, // My First Grow Spray Fertilizer
});
export const WORLD_GROW_SPRAY_ADVANCE_MS = Object.freeze({
  12_600: 30 * 24 * 60 * 60 * 1_000, // Ultra World Spray
  13_574: 24 * 60 * 60 * 1_000, // Deluxe World Spray
});

export function isTargetedGrowSprayItem(item) {
  return Number.isInteger(TARGETED_GROW_SPRAY_ADVANCE_MS[item?.id]);
}

export function isWorldGrowSprayItem(item) {
  return Number.isInteger(WORLD_GROW_SPRAY_ADVANCE_MS[item?.id]);
}

export function localRequiredBreakHits(item, profile = {}) {
  const durability = localBlockDurability(item);
  const damage = localPunchBlockDamage(profile, item);
  if (damage <= 0) return Infinity;
  return Math.max(
    1,
    Math.min(100, Math.ceil(durability / damage)),
  );
}

export function localBlockDurability(item) {
  if (Number.isFinite(item?.breakDamage)) return Math.max(1, item.breakDamage);
  if (Number.isFinite(item?.breakHits)) {
    return Math.max(1, item.breakHits * NORMAL_FIST_BLOCK_DAMAGE);
  }
  return NORMAL_FIST_BLOCK_DAMAGE;
}

export function localPunchBlockDamage(profile = {}, item = null) {
  const powers = Array.isArray(profile?.powers) ? profile.powers : [];
  // The catalogue explicitly states that Fire Hose does no block damage.
  // This takes precedence over creative/temporary damage bonuses and tools.
  if (powers.includes(FIRE_HOSE_POWER)) return 0;
  if (
    DIGGERS_SPADE_FAST_ITEM_IDS.has(item?.id) &&
    powers.includes(DIGGERS_SPADE_POWER)
  ) {
    return localBlockDurability(item);
  }
  if (
    POSEIDONS_DIGGER_FAST_ITEM_IDS.has(item?.id) &&
    powers.includes(POSEIDONS_DIGGER_TRIDENT_POWER)
  ) {
    return localBlockDurability(item);
  }
  if (MINING_MECH_FAST_ITEM_IDS.has(item?.id) && powers.includes(MINING_MECH_POWER)) {
    return localBlockDurability(item);
  }
  const bonus = Number.isFinite(profile?.blockDamage)
    ? Math.max(0, profile.blockDamage)
    : 0;
  return NORMAL_FIST_BLOCK_DAMAGE + bonus;
}

export function localBlockRestoreDelayMs(item) {
  return Number.isInteger(item?.restoreTime) && item.restoreTime > 0
    ? item.restoreTime * 1_000
    : 0;
}

/** Advance one raw-damage record and lazily apply inactivity healing. */
export function applyLocalBreakHit(
  previous,
  item,
  profile = {},
  { nowMs = Date.now() } = {},
) {
  const current = Number.isSafeInteger(nowMs) && nowMs >= 0 ? nowMs : Date.now();
  const previousDamage = Number.isFinite(previous?.damage) && previous.damage > 0
    ? previous.damage
    : null;
  const previousHitAtMs = Number.isSafeInteger(previous?.lastHitAtMs) &&
    previous.lastHitAtMs >= 0
    ? previous.lastHitAtMs
    : null;
  const restoreMs = localBlockRestoreDelayMs(item);
  const validPrevious = previousDamage !== null && previousHitAtMs !== null;
  const retainsDamage = validPrevious && restoreMs > 0 &&
    current >= previousHitAtMs && current - previousHitAtMs < restoreMs;
  const recovered = previous != null && !retainsDamage;
  const punchDamage = localPunchBlockDamage(profile, item);
  if (punchDamage <= 0) {
    return {
      breaks: false,
      progress: retainsDamage ? { damage: previousDamage, lastHitAtMs: previousHitAtMs } : null,
      recovered,
    };
  }
  const damage = (retainsDamage ? previousDamage : 0) +
    punchDamage;
  const breaks = damage >= localBlockDurability(item);
  return {
    breaks,
    progress: breaks ? null : { damage, lastHitAtMs: current },
    recovered,
  };
}

export function clearLocalBreakProgressAt(progress, worldName, x, y) {
  if (!(progress instanceof Map) || typeof worldName !== "string") return 0;
  const prefix = `${worldName}:${x},${y}:`;
  let removed = 0;
  for (const key of progress.keys()) {
    if (typeof key !== "string" || !key.startsWith(prefix)) continue;
    progress.delete(key);
    removed += 1;
  }
  return removed;
}

export function isPlainForegroundItem(item) {
  return (
    isChemicalCombinerItem(item) || isSteamConductorItem(item) || isPlainStrongItem(item) || isAdventureGorilla(item) || isPunchToggleDeadlyItem(item) || isSupportedTreasure(item) ||
    (PLAIN_FOREGROUND_ITEM_TYPES.has(item?.type) &&
      !TYPE_17_WITH_EXTRA_DATA.has(item.id))
  );
}

export function isPlainBackgroundItem(item) {
  return PLAIN_BACKGROUND_ITEM_TYPES.has(item?.type);
}

export function isSeedItem(item) {
  return item?.type === 19;
}

export function isProviderItem(item) {
  return item?.type === 38 && SAFE_PROVIDER_ITEM_IDS.has(item.id);
}

export function isClassicChestItem(item) {
  return item?.type === 32;
}

export function worldHasWorldLock(world, exceptTile = null) {
  return Boolean(
    world?.tiles?.some(
      (candidate) =>
        candidate !== exceptTile && WORLD_LOCK_STYLE_ITEM_IDS.has(candidate?.fg),
    ),
  );
}

export function worldHasXenonite(world, exceptTile = null) {
  return Boolean(
    world?.tiles?.some(
      (candidate) => candidate !== exceptTile && candidate?.fg === XENONITE_ITEM_ID,
    ),
  );
}

export function toggleClassicChest(tile, item) {
  if (!tile || tile.fg !== item?.id || !isClassicChestItem(item)) {
    return { changed: false, supported: false, reason: "not-classic-chest" };
  }
  tile.flags = (tile.flags ^ TILE_FLAG_IS_ON) & 0xffff;
  delete tile.extra;
  return {
    changed: true,
    supported: true,
    reason: (tile.flags & TILE_FLAG_IS_ON) !== 0 ? "chest-opened" : "chest-closed",
  };
}

function timedAgeSeconds(extra, nowMs) {
  const placedAtMs = Number.isSafeInteger(extra?.placedAtMs)
    ? extra.placedAtMs
    : nowMs;
  return Math.max(0, Math.floor((nowMs - placedAtMs) / 1000));
}

export function applyTimedTilePunch(
  tile,
  item,
  { nowMs = Date.now(), acceptSeedReward = null } = {},
) {
  const growTime = Number.isInteger(item?.growTime)
    ? Math.max(0, item.growTime)
    : 0;

  if (isSeedItem(item) && tile?.fg === item.id && tile.extra?.kind === "seed") {
    const ageSeconds = timedAgeSeconds(tile.extra, nowMs);
    if (ageSeconds < growTime) {
      return {
        handled: true,
        changed: false,
        supported: true,
        reason: "seed-growing",
        remainingSeconds: growTime - ageSeconds,
      };
    }
    const fruitCount = sanitizeSeedExtra(tile.extra, { nowMs }).fruitCount;
    const rewardItemID = Math.max(0, item.id - 1);
    const reward = { itemID: rewardItemID, amount: fruitCount };
    const rewardResult = typeof acceptSeedReward === "function"
      ? acceptSeedReward(reward)
      : { accepted: false, changed: false, reason: "reward-handler-missing" };
    if (!rewardResult?.accepted) {
      return {
        handled: true,
        changed: false,
        supported: false,
        reason: "seed-reward-rejected",
        rewardItemID,
        rewardAmount: fruitCount,
        rewardReason: rewardResult?.reason ?? "reward-rejected",
      };
    }
    tile.fg = 0;
    tile.flags = (tile.flags & TILE_FLAG_FLIPPED_X) | tileEnvironmentFlags(tile.flags);
    delete tile.extra;
    return {
      handled: true,
      changed: true,
      supported: true,
      reason: "seed-harvested",
      rewardItemID,
      rewardAmount: fruitCount,
      rewardResult,
    };
  }

  if (
    isProviderItem(item) &&
    tile?.fg === item.id &&
    tile.extra?.kind === "provider"
  ) {
    const ageSeconds = timedAgeSeconds(tile.extra, nowMs);
    if (ageSeconds < growTime) {
      return {
        handled: true,
        changed: false,
        supported: true,
        reason: "provider-charging",
        remainingSeconds: growTime - ageSeconds,
      };
    }
    return {
      handled: true,
      changed: false,
      supported: false,
      reason: "provider-reward-unsupported",
    };
  }

  return {
    handled: false,
    changed: false,
    supported: false,
    reason: "not-timed-tile",
  };
}

export function applyGrowSprayToSeed(
  tile,
  item,
  {
    nowMs = Date.now(),
    sprayItemID = GROW_SPRAY_FERTILIZER_ITEM_ID,
  } = {},
) {
  const advanceMs = TARGETED_GROW_SPRAY_ADVANCE_MS[sprayItemID];
  if (!Number.isInteger(advanceMs)) {
    return {
      handled: false,
      changed: false,
      supported: false,
      reason: "not-targeted-grow-spray",
    };
  }
  if (!isSeedItem(item) || tile?.fg !== item.id || tile.extra?.kind !== "seed") {
    return {
      handled: true,
      changed: false,
      supported: false,
      reason: "grow-spray-needs-seed",
    };
  }
  const seed = sanitizeSeedExtra(tile.extra, { nowMs });
  const growTime = Number.isInteger(item.growTime) ? Math.max(0, item.growTime) : 0;
  if (timedAgeSeconds(seed, nowMs) >= growTime) {
    return {
      handled: true,
      changed: false,
      supported: false,
      reason: "tree-already-mature",
      remainingSeconds: 0,
    };
  }
  const placedAtMs = Math.max(0, seed.placedAtMs - advanceMs);
  if (placedAtMs === seed.placedAtMs) {
    return {
      handled: true,
      changed: false,
      supported: false,
      reason: "grow-spray-saturated",
    };
  }
  tile.extra = { ...seed, placedAtMs };
  const ageSeconds = timedAgeSeconds(tile.extra, nowMs);
  return {
    handled: true,
    changed: placedAtMs !== seed.placedAtMs,
    supported: true,
    reason: "grow-spray-applied",
    advanceMs,
    remainingSeconds: Math.max(0, growTime - ageSeconds),
  };
}

export function applyWorldGrowSpray(
  world,
  itemLookup,
  sprayItemID,
  { nowMs = Date.now() } = {},
) {
  const advanceMs = WORLD_GROW_SPRAY_ADVANCE_MS[sprayItemID];
  if (!Number.isInteger(advanceMs) || !Array.isArray(world?.tiles)) {
    return {
      handled: false,
      changed: false,
      supported: false,
      reason: "not-world-grow-spray",
      changedTileIndices: [],
    };
  }

  const changedTileIndices = [];
  let growingTreeCount = 0;
  for (let index = 0; index < world.tiles.length; index += 1) {
    const tile = world.tiles[index];
    const item = itemLookup?.byID?.get?.(tile?.fg) ?? null;
    if (!isSeedItem(item) || tile?.extra?.kind !== "seed") continue;
    const growTime = Number.isInteger(item.growTime)
      ? Math.max(0, item.growTime)
      : 0;
    const seed = sanitizeSeedExtra(tile.extra, { nowMs });
    if (timedAgeSeconds(seed, nowMs) >= growTime) continue;
    growingTreeCount += 1;
    const placedAtMs = Math.max(0, seed.placedAtMs - advanceMs);
    if (placedAtMs === seed.placedAtMs) continue;
    tile.extra = { ...seed, placedAtMs };
    changedTileIndices.push(index);
  }

  return {
    handled: true,
    changed: changedTileIndices.length > 0,
    supported: true,
    reason: changedTileIndices.length > 0
      ? "world-grow-spray-applied"
      : growingTreeCount > 0
        ? "world-grow-spray-saturated"
        : "world-grow-spray-no-growing-trees",
    advanceMs,
    growingTreeCount,
    changedTileIndices,
  };
}

export function applyDisplayBlockSelection(tile, item) {
  if (tile?.fg !== DISPLAY_BLOCK_ITEM_ID) {
    return { changed: false, supported: false, reason: "not-display-block" };
  }
  if (
    !isClientInventorySafeItem(item) ||
    item.id === DISPLAY_BLOCK_ITEM_ID ||
    LOCK_ITEM_IDS.has(item.id)
  ) {
    return { changed: false, supported: false, reason: "display-item-rejected" };
  }
  const previous = tile.extra?.displayedItemID ?? 0;
  tile.extra = createDisplayBlockExtra({ displayedItemID: item.id });
  return {
    changed: previous !== tile.extra.displayedItemID,
    supported: true,
    reason: "display-item",
  };
}

function isStructurallyValidInventoryItem(item) {
  if (
    !item ||
    !Number.isInteger(item.id) ||
    item.id < 1 ||
    item.id > maxClientItemID() ||
    CLIENT_STILL_REMOVES_ITEM_IDS.has(item.id)
  ) {
    return false;
  }
  return item.id === 18 || item.id === 32 || item.maxAmount > 0;
}

/** The untouched v5.55 executable's inventory predicate, retained for audit. */
export function isStockClientInventorySafeItem(item) {
  return isStructurallyValidInventoryItem(item) &&
    !CLIENT_REJECTED_ITEM_IDS.has(item.id) &&
    ((item.flags2 ?? 0) & CLIENT_REJECTED_FLAGS_2) === 0;
}

/**
 * Safety predicate for the exact-hash offline launcher. Its process-private
 * patch permits every structurally valid catalogue item except Guild Lock,
 * which the inventory parser removes in a separate unaudited-guild branch.
 */
export function isClientInventorySafeItem(item) {
  return isStructurallyValidInventoryItem(item);
}

export function creativeStackAmount(item, requestedAmount = 200) {
  if (!isClientInventorySafeItem(item)) return null;
  if (item.id === 18 || item.id === 32) return 1;
  const maximum = Math.max(1, Math.min(200, item.maxAmount));
  const amount = Number.isInteger(requestedAmount) ? requestedAmount : 200;
  return Math.max(1, Math.min(maximum, amount));
}

/** Add a complete local reward without replacing or partially filling a stack. */
export function creditCreativeStack(
  inventory,
  item,
  requestedAmount,
  { maximumEntries = MAX_INVENTORY_ENTRIES } = {},
) {
  if (!(inventory instanceof Map) || !Number.isInteger(requestedAmount) || requestedAmount < 0) {
    return { accepted: false, changed: false, reason: "invalid-reward" };
  }
  if (!isClientInventorySafeItem(item)) {
    return { accepted: false, changed: false, reason: "client-rejected" };
  }
  if (requestedAmount === 0) {
    return { accepted: true, changed: false, reason: "empty-reward", credited: 0 };
  }
  const maximum = creativeStackAmount(item, 200);
  const current = inventory.get(item.id) ?? 0;
  if (!Number.isInteger(current) || current < 0 || maximum === null) {
    return { accepted: false, changed: false, reason: "invalid-stack" };
  }
  // PETFISH count is a single fish's weight, not a stack quantity. GTOSLatest
  // d2108f6e6c60f69f6e02cf1ae4cff98b375352bf rejects another of the same species
  // before ordinary object pickup capacity handling (Main.cpp, case 11).
  if (item.type === 64 && current > 0) {
    return { accepted: false, changed: false, reason: "fish-already-held" };
  }
  if (!inventory.has(item.id) && inventory.size >= maximumEntries) {
    return { accepted: false, changed: false, reason: "inventory-full" };
  }
  if (current + requestedAmount > maximum) {
    return { accepted: false, changed: false, reason: "stack-full" };
  }
  inventory.set(item.id, current + requestedAmount);
  return {
    accepted: true,
    changed: true,
    reason: "reward-credited",
    credited: requestedAmount,
    amount: current + requestedAmount,
  };
}

export function normalizeCreativeInventory(inventory, itemLookup) {
  const normalized = new Map();
  for (const [id, count] of inventory) {
    const item = itemLookup.byID.get(id);
    const amount = creativeStackAmount(item, count);
    if (amount === null) continue;
    if (!normalized.has(item.id) && normalized.size >= MAX_INVENTORY_ENTRIES) throw new Error("Saved inventory exceeds backpack capacity");
    normalized.set(item.id, amount);
  }
  return normalized;
}

export function removeCreativeStack(
  inventory,
  itemID,
  { protectedItemIDs = new Set([18, 32]) } = {},
) {
  if (!(inventory instanceof Map) || !Number.isInteger(itemID)) {
    return { accepted: false, changed: false, reason: "invalid-inventory" };
  }
  const protectedIDs = protectedItemIDs instanceof Set
    ? protectedItemIDs
    : new Set(protectedItemIDs ?? []);
  if (protectedIDs.has(itemID)) {
    return { accepted: false, changed: false, reason: "protected-item" };
  }
  if (!inventory.has(itemID)) {
    return { accepted: true, changed: false, reason: "item-not-present" };
  }
  inventory.delete(itemID);
  return { accepted: true, changed: true, reason: "item-removed" };
}

export function makeInventoryData(
  inventory,
  itemLookup,
  capacity = MAX_INVENTORY_ENTRIES,
  equippedItemIDs = [],
) {
  return encodeInventoryData([...normalizeCreativeInventory(inventory, itemLookup)], {capacity, equippedItemIDs});
}

export function parseCreativeItemRequest(argumentsText, itemLookup) {
  const source = argumentsText.trim();
  if (!source) return { error: "missing" };

  // Resolve the whole text first because hundreds of real item names end in a
  // number (for example, "Slash 3"). Only then interpret a trailing number as
  // a requested stack size.
  let item = findItem(source, itemLookup);
  let requestedAmount = 200;
  if (!item) {
    const match = /^(.*\S)\s+(\d+)$/.exec(source);
    if (match) {
      item = findItem(match[1], itemLookup);
      requestedAmount = Number.parseInt(match[2], 10);
    }
  }
  if (!item) return { error: "not-found" };
  const amount = creativeStackAmount(item, requestedAmount);
  if (amount === null) return { error: "client-rejected", item };
  return { item, amount };
}

export function foregroundRemovalBlockReason(world, tile) {
  if (phoneBoothHasContents(tile)) return "phone-booth-not-empty";
  if (displayShelfHasContents(tile)) return "display-shelf-not-empty";
  if (VENDING_ITEM_IDS.has(tile.fg) && (tile.extra?.stock || tile.extra?.worldLockCount)) return "vending-not-empty";
  if (tile.fg === BUNNY_EGG_ID) return "bunny-egg-reward-unsupported";
  if (storageTileHasProtectedContents(tile)) return "storage-not-empty";
  if (
    WORLD_LOCK_STYLE_ITEM_IDS.has(tile.fg) &&
    world?.tiles?.some((candidate) => candidate.fg === UNTRADE_A_BOX_ITEM_ID)
  ) return "untrade-a-box-lock-protected";
  return null;
}

export function normalModeProtectedForegroundReason(world, tile) {
  if (MAIN_DOOR_ITEM_IDS.has(tile?.fg)) return "main-door-protected";
  if (tile?.fg === BEDROCK_ITEM_ID) return "bedrock-permanent";
  if (PLAIN_STRONG_ITEM_IDS.has(tile?.fg)) {
    return "strong-block-protected";
  }
  return null;
}

export function applyBasicTileAction(
  tile,
  item,
  {
    world = null,
    nowMs = Date.now(),
    tankState = 0,
    seedWillSpawnSeed = false,
    equippedHandItem = null,
    placementCountry = null,
    playerDisplayName = null,
    playerUserID = 1,
    allowProtectedEdits = false,
  } = {},
) {
  if (!tile || !item || item.id === 0) {
    return { changed: false, supported: true, reason: "blank" };
  }

  // These IDs make the exact client allocate discriminator-42 state even
  // when the incoming base tile omitted HAS_EXTRA. Never let them reach the
  // ordinary type-15 path or mutate a local tile without their paired state.
  if (isDataBedrockItem(item)) {
    return {
      changed: false,
      supported: false,
      reason: "internal-data-bedrock",
    };
  }

  if ([BUNNY_EGG_ID, MAGIC_EGG_ID].includes(item.id)) return { changed: false, supported: false, reason: "magic-egg-needs-owned-placement" };
  if (isGuardianPineapple(item)) {
    if (tile.fg === item.id) return { changed: false, supported: true, reason: "already-placed" };
    if (world?.tiles?.some(candidate => candidate !== tile && candidate.fg === item.id)) {
      return { changed: false, supported: false, reason: "guardian-pineapple-exists" };
    }
  }

  const affectedTileIndices = new Set();

  const releaseExistingForegroundState = () => {
    if (!world || tile.fg === 0) return;
    const index = world.tiles.indexOf(tile);
    if (isAreaLockItemID(tile.fg) && index > 0) {
      for (const changedIndex of releaseAreaLockOwnership(world, index)) {
        affectedTileIndices.add(changedIndex);
      }
    }
    const weather = clearWeatherSourceForTile(world, tile);
    for (const changedIndex of weather.changedTileIndices) {
      affectedTileIndices.add(changedIndex);
    }
  };

  const replaceForeground = (
    foregroundID,
    extra,
    reason,
    { keepParent = true, flags = 0 } = {},
  ) => {
    const blockedReason = foregroundRemovalBlockReason(world, tile);
    if (blockedReason) return { changed: false, supported: false, reason: blockedReason };
    const before = JSON.stringify(tile);
    const parent = keepParent ? tile.parent : 0;
    const preservedFlags = (tile.flags & TILE_FLAG_FLIPPED_X) | tileEnvironmentFlags(tile.flags);
    const tileIndex = world?.tiles?.indexOf(tile) ?? -1;
    if (
      tile.fg !== foregroundID ||
      (tileIndex >= 0 && world?.weatherSourceIndex === tileIndex)
    ) {
      releaseExistingForegroundState();
    }
    tile.fg = foregroundID;
    tile.parent = parent;
    tile.flags = applyPlacementFacingFlag(
      (flags | preservedFlags) & 0xffff,
      item,
      { tankState },
    );
    if (extra === undefined) delete tile.extra;
    else tile.extra = extra;
    return {
      changed: before !== JSON.stringify(tile) || affectedTileIndices.size > 0,
      supported: true,
      reason,
      affectedTileIndices: [...affectedTileIndices],
    };
  };

  if (item.id === 18) {
    const blockedReason = foregroundRemovalBlockReason(world, tile);
    if (blockedReason) return { changed: false, supported: false, reason: blockedReason };
    const protectedReason = normalModeProtectedForegroundReason(world, tile);
    if (!allowProtectedEdits && protectedReason) {
      return {
        changed: false,
        supported: false,
        reason: protectedReason,
      };
    }
    if (tile.fg !== 0) {
      const wasLock = LOCK_ITEM_IDS.has(tile.fg);
      releaseExistingForegroundState();
      tile.fg = 0;
      delete tile.extra;
      if (wasLock) tile.parent = 0;
      // Facing belongs to the surviving layer. Do not save a foreground's
      // facing bit on a nonflippable background only to strip it at restart.
      const backgroundFacing = tile.bg !== 0 &&
        (!world?.itemLookup || isFlippableItem(world.itemLookup.byID.get(tile.bg)))
        ? tile.flags & TILE_FLAG_FLIPPED_X : 0;
      tile.flags = backgroundFacing | tileEnvironmentFlags(tile.flags);
    } else if (tile.bg !== 0) {
      tile.bg = 0;
      tile.flags = tileEnvironmentFlags(tile.flags);
    } else {
      return { changed: false, supported: true, reason: "empty" };
    }
    return {
      changed: true,
      supported: true,
      reason: "fist",
      affectedTileIndices: [...affectedTileIndices],
    };
  }

  if (item.id === 32) {
    return { changed: false, supported: true, reason: "wrench" };
  }

  // Normal mode preserves structural foregrounds everywhere. Backgrounds may
  // still be decorated behind them, while admin mode can explicitly replace
  // or clear them through ordinary actions and rectangle edits.
  if (
    !allowProtectedEdits &&
    normalModeProtectedForegroundReason(world, tile) &&
    !isPlainBackgroundItem(item)
  ) {
    return {
      changed: false,
      supported: false,
      reason: normalModeProtectedForegroundReason(world, tile),
    };
  }

  if (
    item.id === SUNGATE_ID ||
    DOOR_ITEM_IDS.has(item.id) ||
    MAIN_DOOR_ITEM_IDS.has(item.id) ||
    PORTAL_ITEM_IDS.has(item.id)
  ) {
    const mainDoor = MAIN_DOOR_ITEM_IDS.has(item.id);
    return replaceForeground(
      item.id,
      createDoorExtra({ mainDoor, foregroundID: item.id }),
      mainDoor ? "main-door" : PORTAL_ITEM_IDS.has(item.id) ? "portal" : "door",
      { keepParent: !mainDoor },
    );
  }

  if (SIGN_ITEM_IDS.has(item.id)) {
    return replaceForeground(item.id, createSignExtra(), "sign");
  }

  if (isPathMarkerItem(item)) {
    return replaceForeground(
      item.id,
      createPathMarkerExtra(),
      "path-marker",
    );
  }

  if (isDressupItem(item)) {
    return replaceForeground(
      item.id,
      createDressupExtra({}, { foregroundID: item.id }),
      item.id === PHONE_BOOTH_ITEM_ID
        ? "phone-booth"
        : "transmutabooth-inert",
    );
  }

  if (BULLETIN_ITEM_IDS.has(item.id)) {
    return replaceForeground(item.id, createBulletinExtra(), "bulletin");
  }

  if (MANNEQUIN_ITEM_IDS.has(item.id)) {
    return replaceForeground(
      item.id,
      createMannequinExtra({}, {
        foregroundID: item.id,
        itemLookup: world?.itemLookup,
      }),
      "mannequin",
    );
  }

  if (LOCK_ITEM_IDS.has(item.id)) {
    if (!Number.isSafeInteger(playerUserID) || playerUserID < 1 || playerUserID > 0x7fffffff) {
      return { changed: false, supported: false, reason: "invalid-lock-owner" };
    }
    const placementKind = lockPlacementKind(item.id);
    if (placementKind === "currency-or-special") {
      return {
        changed: false,
        supported: false,
        reason: "lock-currency-or-special",
      };
    }
    if (tile.fg !== 0) {
      return { changed: false, supported: false, reason: "lock-needs-blank" };
    }
    if (tile.parent !== 0) {
      return { changed: false, supported: false, reason: "lock-area-owned" };
    }
    const index = world?.tiles?.indexOf(tile) ?? -1;
    if (placementKind === "area" && index === 0) {
      return { changed: false, supported: false, reason: "lock-index-zero" };
    }
    if (placementKind === "world" && worldHasWorldLock(world, tile)) {
      return { changed: false, supported: false, reason: "world-lock-exists" };
    }
    const placed = replaceForeground(
      item.id,
      createWorldLockExtra({ ownerUserID: playerUserID }),
      placementKind === "world" ? "world-lock" : "area-lock",
      { keepParent: false },
    );
    if (placementKind === "area" && world) {
      const applied = applyAreaLockOwnership(
        world,
        index % world.width,
        Math.floor(index / world.width),
      );
      for (const changedIndex of applied.changedTileIndices) {
        affectedTileIndices.add(changedIndex);
      }
      placed.affectedTileIndices = [...affectedTileIndices];
      placed.lockedTileIndices = applied.lockedTileIndices;
    }
    return {
      ...placed,
      ownerUserID: playerUserID,
    };
  }

  if (item.id === XENONITE_ITEM_ID) {
    if (worldHasXenonite(world, tile)) {
      return { changed: false, supported: false, reason: "xenonite-exists" };
    }
    return replaceForeground(item.id, createXenoniteExtra(), "xenonite");
  }

  if (item.id === DISPLAY_BLOCK_ITEM_ID) {
    return replaceForeground(
      item.id,
      createDisplayBlockExtra(),
      "display-block",
    );
  }

  if (isWeatherMachineItem(item)) {
    return replaceForeground(
      item.id,
      isSpecialWeatherExtraItem(item)
        ? createSpecialWeatherExtra(item.id)
        : undefined,
      "weather-machine",
    );
  }

  if (isSpecialWeatherExtraItem(item)) {
    return replaceForeground(
      item.id,
      createSpecialWeatherExtra(item.id),
      "special-weather-controller",
    );
  }

  if (isRandomBlockItem(item)) {
    return replaceForeground(
      item.id,
      createRandomBlockExtra(item.id),
      "random-block",
    );
  }

  if (isVendingItem(item)) {
    return replaceForeground(
      item.id,
      createVendingExtra(),
      "vending-machine",
    );
  }

  if (isDisplayShelfItem(item)) {
    return replaceForeground(
      item.id,
      createDisplayShelfExtra(),
      "display-shelf",
    );
  }

  if (isStorageItem(item)) {
    return replaceForeground(
      item.id,
      createStorageExtra(),
      "empty-storage",
    );
  }

  if (isAudioGearItem(item)) {
    return replaceForeground(
      item.id,
      createAudioGearExtra(),
      "audio-gear",
    );
  }

  if (isPaintingEaselItem(item)) {
    return replaceForeground(
      item.id,
      createPaintingEaselExtra(),
      "painting-easel",
    );
  }

  if (isSpotlightItem(item)) {
    return replaceForeground(
      item.id,
      createSpotlightExtra(),
      "spotlight",
    );
  }

  if (isCountryFlagItem(item)) {
    return replaceForeground(
      item.id,
      createCountryFlagExtra(
        placementCountry === null ? {} : { country: placementCountry },
      ),
      "country-flag",
    );
  }

  if (isHeartMonitorItem(item)) {
    if (world?.tiles?.filter(candidate => candidate !== tile && candidate.fg === HEART_MONITOR_ID).length >= HEART_MONITOR_WORLD_LIMIT) {
      return { changed: false, supported: false, reason: 'heart-monitor-world-full' };
    }
    return replaceForeground(item.id, sanitizeHeartMonitorExtra({ ownerUserID: playerUserID, displayName: playerDisplayName }), 'heart-monitor');
  }
  if (isPortraitItem(item)) return replaceForeground(item.id, sanitizePortraitExtra(), 'portrait');
  if (isSecurityCameraItem(item)) {
    if (world?.tiles?.filter(candidate => SECURITY_CAMERA_IDS.has(candidate.fg)).length >= SECURITY_CAMERA_WORLD_LIMIT) return {changed:false,supported:false,reason:'camera-world-full'};
    return replaceForeground(item.id, createCameraExtra(), 'security-camera');
  }
  if (isVIPEntranceItem(item)) return replaceForeground(item.id, sanitizeVIPEntranceExtra({ownerUserID: playerUserID}), 'vip-entrance');
  if (isHowlerItem(item)) return replaceForeground(item.id, sanitizeHowlerExtra(), 'howler');
  if (isSilkwormItem(item)) {
    if (world?.tiles?.filter(candidate=>candidate.fg===3316).length >= 40) return {changed:false,supported:false,reason:'silkworm-world-full'};
    return replaceForeground(item.id, sanitizeSilkwormExtra(), 'silkworm');
  }
  if (isForgeItem(item)) return replaceForeground(item.id, sanitizeForgeExtra(), "forge");
  if (isStormCloudItem(item)) {
    return replaceForeground(
      item.id,
      createStormCloudExtra(),
      "storm-cloud",
    );
  }

  if (isGivingTreeItem(item)) {
    return replaceForeground(item.id, sanitizeGivingTreeExtra({ placedAtMs: nowMs }, { nowMs }), "giving-tree");
  }

  if (GAME_TILE_IDS.has(item.id)) {
    return replaceForeground(item.id, sanitizeGameTileExtra(), "game-tile");
  }

  if (item.id === GAME_GENERATOR_ID) {
    return replaceForeground(item.id, createGameGeneratorExtra(), "game-generator");
  }

  if (item.id === CHALLENGE_TIMER_ID) {
    return replaceForeground(item.id, sanitizeChallengeTimerExtra(), 'challenge-timer');
  }

  if (CHALLENGE_FLAG_IDS.has(item.id)) {
    return replaceForeground(item.id, sanitizeChallengeFlagExtra(), 'challenge-flag');
  }

  if (
    isGatewayItem(item) ||
    isCheckpointItem(item) ||
    isSwitcherooItem(item) ||
    isWindItem(item) ||
    isAudiovisualActionItem(item)
  ) {
    const reason = isGatewayItem(item)
      ? "gateway"
      : isCheckpointItem(item)
        ? "checkpoint"
        : isSwitcherooItem(item)
          ? "switcheroo"
          : isWindItem(item)
            ? "wind"
            : "audiovisual-action";
    return replaceForeground(item.id, undefined, reason, {
      flags: initialMechanicalTileFlags(item),
    });
  }

  if (isSeedItem(item)) {
    if (typeof seedWillSpawnSeed !== "boolean") {
      return {
        changed: false,
        supported: false,
        reason: "invalid-seed-drop-decision",
      };
    }
    const growth = planSeedGrowthStart(item, equippedHandItem, nowMs);
    const result = replaceForeground(
      item.id,
      createSeedExtra({
        nowMs,
        placedAtMs: growth.modified ? growth.placedAtMs : nowMs,
        willSpawnSeed: seedWillSpawnSeed,
      }),
      "seed",
    );
    return growth.modified && result.changed
      ? {
          ...result,
          growthModifierItemID: growth.modifierItemID,
          growthReductionMs: growth.growthReductionMs,
        }
      : result;
  }

  if (isProviderItem(item)) {
    return replaceForeground(
      item.id,
      createProviderExtra({ nowMs, placedAtMs: nowMs }),
      "provider",
    );
  }

  if (isClassicChestItem(item)) {
    return replaceForeground(item.id, undefined, "classic-chest");
  }

  if (isPlainForegroundItem(item)) {
    return replaceForeground(item.id, undefined, "foreground", {
      keepParent: item.id !== BEDROCK_ITEM_ID,
      flags: isAdventureGorilla(item) ? TILE_FLAG_IS_ON : 0,
    });
  }

  if (isPlainBackgroundItem(item)) {
    const beforeFlags = tile.flags;
    const changedBackground = tile.bg !== item.id;
    tile.bg = item.id;
    tile.flags = applyPlacementFacingFlag(tile.flags, item, { tankState });
    return {
      changed: changedBackground || beforeFlags !== tile.flags,
      supported: true,
      reason: "background",
    };
  }

  return { changed: false, supported: false, reason: "needs-extra-data" };
}

export function sanitizeBasicWorld(
  world,
  itemLookup,
  { nowMs = Date.now() } = {},
) {
  const repairedTileIndices = new Set();
  let foundWorldLock = false;
  let foundXenonite = false;
  for (let index = 0; index < world.tiles.length; index += 1) {
    const tile = world.tiles[index];
    let changed = false;
    if (index >= world.tiles.length - world.width && tile.fg !== BEDROCK_ITEM_ID) {
      tile.fg = BEDROCK_ITEM_ID;
      tile.parent = 0;
      tile.flags = 0;
      delete tile.extra;
      changed = true;
    }
    const item = itemLookup.byID.get(tile.fg);
    const isDoor =
      tile.fg === SUNGATE_ID ||
      DOOR_ITEM_IDS.has(tile.fg) ||
      MAIN_DOOR_ITEM_IDS.has(tile.fg) ||
      PORTAL_ITEM_IDS.has(tile.fg);
    const isSign = SIGN_ITEM_IDS.has(tile.fg);
    const isBulletin = BULLETIN_ITEM_IDS.has(tile.fg);
    const isMannequin = MANNEQUIN_ITEM_IDS.has(tile.fg);
    const isWorldLockStyle = WORLD_LOCK_STYLE_ITEM_IDS.has(tile.fg);
    const isDuplicateWorldLock = isWorldLockStyle && foundWorldLock;
    const isLock = LOCK_ITEM_IDS.has(tile.fg) && !isDuplicateWorldLock;
    const isXenonite = tile.fg === XENONITE_ITEM_ID && !foundXenonite;
    const isSeed = isSeedItem(item);
    // A repaired/missing extra must not turn an arbitrary persisted flag bit
    // into splice history. Only a record that was already a seed record may
    // retain the semantic bit through normalization.
    const hadSeedExtra = isSeed && tile.extra?.kind === "seed";
    const isProvider = isProviderItem(item);
    const isDisplayBlock = tile.fg === DISPLAY_BLOCK_ITEM_ID;
    const isClassicChest = isClassicChestItem(item);
    const isWeatherMachine = isWeatherMachineItem(item);
    const isRandomBlock = isRandomBlockItem(item);
    const isGateway = isGatewayItem(item);
    const isCheckpoint = isCheckpointItem(item);
    const isSwitcheroo = isSwitcherooItem(item);
    const isToggleableAnimated = isToggleableAnimatedItem(item);
    const isWind = isWindItem(item);
    const isAudiovisualAction = isAudiovisualActionItem(item);
    const isSpecialWeather = isSpecialWeatherExtraItem(item);
    const isVending = isVendingItem(item);
    const isDisplayShelf = isDisplayShelfItem(item);
    const isStorage = isStorageItem(item);
    const isAudioGear = isAudioGearItem(item);
    const isPathMarker = isPathMarkerItem(item);
    const isDressup = isDressupItem(item);
    const isPaintingEasel = isPaintingEaselItem(item);
    const isSpotlight = isSpotlightItem(item);
    const isCountryFlag = isCountryFlagItem(item);
    const isForge = isForgeItem(item);
    const isHeartMonitor = isHeartMonitorItem(item);
    const isPortrait = isPortraitItem(item);
    const isVIPEntrance = isVIPEntranceItem(item);
    const isCamera = isSecurityCameraItem(item);
    const isHowler = isHowlerItem(item);
    const isSilkworm = isSilkwormItem(item);
    const isStormCloud = isStormCloudItem(item);
    const isGivingTree = isGivingTreeItem(item);
    const isBunnyEgg = isBunnyEggItem(item);
    const isGameTile = GAME_TILE_IDS.has(tile.fg);
    const isGameGenerator = tile.fg === GAME_GENERATOR_ID;
    const isChallengeTimer = tile.fg === CHALLENGE_TIMER_ID;
    const isChallengeFlag = CHALLENGE_FLAG_IDS.has(tile.fg);
    if (isWorldLockStyle && !isDuplicateWorldLock) foundWorldLock = true;
    if (isXenonite) foundXenonite = true;

    if (
      tile.fg !== 0 &&
      tile.fg !== BEDROCK_ITEM_ID &&
      !isPlainForegroundItem(item) &&
      !isDoor &&
      !isSign &&
      !isBulletin &&
      !isMannequin &&
      !isLock &&
      !isXenonite &&
      !isSeed &&
      !isProvider &&
      !isDisplayBlock &&
      !isClassicChest &&
      !isWeatherMachine &&
      !isRandomBlock &&
      !isGateway &&
      !isCheckpoint &&
      !isSwitcheroo &&
      !isWind &&
      !isAudiovisualAction &&
      !isSpecialWeather &&
      !isVending &&
      !isDisplayShelf &&
      !isStorage &&
      !isAudioGear &&
      !isPathMarker &&
      !isDressup &&
      !isPaintingEasel &&
      !isSpotlight &&
      !isCountryFlag &&
      !isForge &&
      !isHeartMonitor &&
      !isPortrait &&
      !isVIPEntrance &&
      !isCamera &&
      !isHowler &&
      !isSilkworm &&
      !isStormCloud &&
      !isGivingTree &&
      !isBunnyEgg &&
      !isGameTile &&
      !isGameGenerator &&
      !isChallengeTimer &&
      !isChallengeFlag
    ) {
      tile.fg = 0;
      tile.flags &= ~(TILE_FLAG_GLUED | TILE_PAINT_MASK);
      delete tile.extra;
      changed = true;
    } else if (
      isDoor ||
      isSign ||
      isBulletin ||
      isMannequin ||
      isLock ||
      isXenonite ||
      isSeed ||
      isProvider ||
      isDisplayBlock ||
      isRandomBlock ||
      isSpecialWeather ||
      isVending ||
      isDisplayShelf ||
      isStorage ||
      isAudioGear ||
      isPathMarker ||
      isDressup ||
      isPaintingEasel ||
      isSpotlight ||
      isCountryFlag ||
      isForge ||
      isHeartMonitor ||
      isPortrait ||
      isVIPEntrance ||
      isCamera ||
      isHowler ||
      isSilkworm ||
      isStormCloud ||
      isGivingTree ||
      isBunnyEgg ||
      isGameTile ||
      isGameGenerator ||
      isChallengeTimer ||
      isChallengeFlag
    ) {
      let normalized = isSeed
        ? sanitizeSeedExtra(tile.extra, { nowMs })
        : isProvider
          ? sanitizeProviderExtra(tile.extra, { nowMs })
          : normalizeTileExtra(tile.extra, tile.fg, { itemLookup });
      if (isDisplayBlock && normalized.displayedItemID !== 0) {
        const displayedItem = itemLookup.byID.get(normalized.displayedItemID);
        if (
          !isClientInventorySafeItem(displayedItem) ||
          normalized.displayedItemID === DISPLAY_BLOCK_ITEM_ID ||
          LOCK_ITEM_IDS.has(normalized.displayedItemID)
        ) {
          normalized = { displayedItemID: 0 };
        }
      }
      if (isStorage) {
        normalized = sanitizeStorageExtra({
          ...normalized,
          contents: normalized.contents.filter((entry) => {
            const storedItem = itemLookup.byID.get(entry.itemID);
            return (
              isClientInventorySafeItem(storedItem) &&
              entry.itemID !== 18 &&
              entry.itemID !== 32
            );
          }),
        });
      }
      if (JSON.stringify(tile.extra) !== JSON.stringify(normalized)) {
        tile.extra = normalized;
        changed = true;
      }
    } else if (tile.extra !== undefined) {
      delete tile.extra;
      changed = true;
    }
    if (tile.bg !== 0 && !isPlainBackgroundItem(itemLookup.byID.get(tile.bg))) {
      tile.bg = 0;
      changed = true;
    }
    let allowedFlagMask = TILE_FLAG_IS_WET | (tile.flags & TILE_FLAG_IS_WET ? 0 : TILE_FLAG_ON_FIRE);
    if (tile.fg !== 0 || tile.bg !== 0) allowedFlagMask |= TILE_PAINT_MASK;
    if (tile.fg % 2 === 0) allowedFlagMask |= TILE_FLAG_GLUED;
    if (isAdventureGorilla(item)) {
      if (!(tile.flags & TILE_FLAG_IS_ON)) { tile.flags |= TILE_FLAG_IS_ON; changed = true; }
      allowedFlagMask |= TILE_FLAG_IS_ON;
    } else if (isAdventureItem(item)) {
      // A carried source is hidden only in that player's native map.
    } else if (tile.fg === STEAM_CRANK_ID || isSwitcheroo || isSignalJammerItem(item) || isPunchToggleDeadlyItem(item)) {
      allowedFlagMask |= TILE_FLAG_IS_ON | TILE_FLAG_OPEN_TO_PUBLIC;
    } else if (isToggleableAnimated || isAudiovisualAction || isGuardianPineapple(item)) {
      allowedFlagMask |= TILE_FLAG_IS_ON | TILE_FLAG_OPEN_TO_PUBLIC | TILE_FLAG_SILENCED;
    } else if (
      isChemicalCombinerItem(item) ||
      isClassicChest ||
      isWeatherMachine ||
      isCheckpoint
    ) {
      allowedFlagMask |= TILE_FLAG_IS_ON;
    } else if (isVIPEntrance || isDoor || isLock || isGateway || isRandomBlock) {
      allowedFlagMask |= TILE_FLAG_OPEN_TO_PUBLIC;
    }
    if (hadSeedExtra && tile.extra?.kind === "seed") {
      allowedFlagMask |= TILE_FLAG_WAS_SPLICED;
    }
    const currentForegroundItem = itemLookup.byID.get(tile.fg);
    const currentBackgroundItem = itemLookup.byID.get(tile.bg);
    if (
      (tile.fg !== 0 && isFlippableItem(currentForegroundItem)) ||
      (tile.bg !== 0 && isFlippableItem(currentBackgroundItem))
    ) {
      allowedFlagMask |= TILE_FLAG_FLIPPED_X;
    }
    const allowedFlags = tile.flags & allowedFlagMask;
    if (tile.flags !== allowedFlags) {
      tile.flags = allowedFlags;
      changed = true;
    }
    if (changed) repairedTileIndices.add(index);
  }
  for (const index of validateAreaLockParents(world).changedTileIndices) {
    repairedTileIndices.add(index);
  }
  const weatherFlagsBefore = world.tiles.map((tile) => tile.flags);
  const weatherRepaired = sanitizeWorldWeather(world);
  for (let index = 0; index < world.tiles.length; index += 1) {
    if (weatherFlagsBefore[index] !== world.tiles[index].flags) {
      repairedTileIndices.add(index);
    }
  }
  // A source/weather mismatch can be metadata-only. Include one stable
  // sentinel index so callers know the world must be persisted even when no
  // tile flag needed repair.
  if (weatherRepaired && repairedTileIndices.size === 0) {
    repairedTileIndices.add(world.weatherSourceIndex ?? 0);
  }
  return repairedTileIndices.size;
}
