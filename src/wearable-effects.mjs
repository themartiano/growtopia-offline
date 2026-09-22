/**
 * Pure wearable and character-effect helpers for the offline sandbox.
 *
 * Item metadata tells the client how clothing looks. Gameplay effects remain
 * an explicit local table so an unknown wearable can safely stay cosmetic.
 */

import { readFileSync } from "node:fs";
import { BLUEBERRY_SKIN_COLOR, TEMPORARY_POWER } from "./temporary-effects.mjs";

import {
  RING_OF_NATURE_ITEM_ID,
  RING_OF_NATURE_POWER,
} from "./seed-growth-modifiers.mjs";
import {
  DREAMCATCHER_STAFF_ITEM_ID,
  FUEL_PACK_ITEM_ID,
  HARVESTER_ITEM_IDS,
} from "./tree-harvest-modifiers.mjs";

// Explicit wiki mod declarations, matched to the pinned local clothing names.
// This grants the shared damage mod only, not every power on these items.
export const PUNCH_DAMAGE_ITEMS = Object.freeze(JSON.parse(readFileSync(
  new URL("./punch-damage-items.json", import.meta.url), "utf8",
)).items.map(entry => Object.freeze(entry)));
export const ENHANCED_DIGGING_BONUS = 2;
export const PUNCH_RANGE_ITEMS = Object.freeze(JSON.parse(readFileSync(
  new URL("./punch-range-items.json", import.meta.url), "utf8",
)).items.map(entry => Object.freeze(entry)));
export const MAX_ORDINARY_PUNCH_RANGE_BONUS = 2;
export const BUILD_RANGE_ITEMS = Object.freeze(JSON.parse(readFileSync(
  new URL("./build-range-items.json", import.meta.url), "utf8",
)).items.map(entry => Object.freeze(entry)));

export const CLOTHING_ITEM_TYPE = 20;
export const DIGGERS_SPADE_POWER = "diggersSpade";
export const POSEIDONS_DIGGER_TRIDENT_POWER = "poseidonsDiggerTrident";
export const MINING_MECH_POWER = "miningMech";
export const HAZMAT_BOOTS_ITEM_ID = 4646;
export const RING_OF_RANGE_ITEM_ID = 11094;
export const RING_OF_RANGE_UNOWNED_DELTA = 1;
export const RING_OF_RANGE_OWNED_DELTA = 3;
export const FIRE_HOSE_ITEM_ID = 3066;
export const FIRE_HOSE_POWER = "fireHose";

export const CLOTHING_SLOTS = Object.freeze([
  "hat",
  "shirt",
  "pants",
  "shoes",
  "face",
  "hand",
  "back",
  "hair",
  "chest",
]);

export const CHARACTER_STATE = Object.freeze({
  DOUBLE_JUMP: 1 << 1,
  RENDER_EYES_ONLY: 1 << 2,
});

export const CHARACTER_STATE_2 = Object.freeze({
  SLOW_FALL: 1 << 18,
});

export const XENONITE_FLAGS = Object.freeze({
  FORCE_DOUBLE_JUMP: 1 << 0,
  BLOCK_DOUBLE_JUMP: 1 << 1,
  FORCE_HIGH_JUMP: 1 << 2,
  BLOCK_HIGH_JUMP: 1 << 3,
  FORCE_STRONG_PUNCH: 1 << 4,
  BLOCK_STRONG_PUNCH: 1 << 5,
  FORCE_SPEED: 1 << 6,
  BLOCK_SPEED: 1 << 7,
});

export const XENONITE_FLAGS_2 = Object.freeze({
  FORCE_HEAT_RESISTANCE: 1 << 0,
  BLOCK_HEAT_RESISTANCE: 1 << 1,
  FORCE_LONG_PUNCH: 1 << 2,
  BLOCK_LONG_PUNCH: 1 << 3,
  BLOCK_TEMPORARY_POWERUPS: 1 << 4,
  FORCE_LONG_BUILD: 1 << 5,
  BLOCK_LONG_BUILD: 1 << 6,
});

export const XENONITE_FLAGS_2_KNOWN_MASK = Object.values(
  XENONITE_FLAGS_2,
).reduce((mask, flag) => mask | flag, 0) >>> 0;

export const DEFAULT_CHARACTER_PROFILE = Object.freeze({
  charState: 0,
  char2State: 0,
  punchID: 0,
  buildRange: 0x80,
  punchRange: 0x80,
  speed: 1200,
  waterSpeed: 125,
  punchPower: 200,
  blockDamage: 0,
  acceleration: 250,
  gravity: 1000,
  skinColor: 0x8295c3ff,
  fireDamageMultiplier: 1,
  temporaryPowerupsAllowed: true,
});

// These are public-community values, kept together so experiments against a
// particular client build can tune them without changing resolver ordering.
export const DEFAULT_XENONITE_TARGETS = Object.freeze({
  highJumpGravity: 700,
  strongPunchPower: 500,
  speedySpeedDelta: 60,
  speedyAcceleration: 310,
  heatDamageMultiplier: 0.5,
  longPunchRange: 0x82,
  longBuildRange: 0x81,
});

export const DEFAULT_TEMPORARY_POWER_TARGETS = Object.freeze({
  punchDamage: ENHANCED_DIGGING_BONUS,
});

export const CHARACTER_STATE_TANK = Object.freeze({
  TYPE: 20,
  WATER_SPEED_OFFSET: 20,
});

const NO_EFFECT = Object.freeze({
  kind: "cosmetic",
  charState: 0,
  char2State: 0,
  speedDelta: 0,
  waterSpeedDelta: 0,
  punchPowerDelta: 0,
  blockDamageDelta: 0,
  accelerationDelta: 0,
  gravityDelta: 0,
  buildRangeDelta: 0,
  punchRangeDelta: 0,
  punchID: null,
  skinColor: null,
  fireDamageMultiplier: 1,
  powers: Object.freeze([]),
});

function gameplayEffect(effect) {
  return Object.freeze({
    ...NO_EFFECT,
    kind: "gameplay",
    ...effect,
    powers: Object.freeze([...(effect.powers ?? [])]),
  });
}

const DOUBLE_JUMP_EFFECT = gameplayEffect({
  charState: CHARACTER_STATE.DOUBLE_JUMP,
  powers: ["doubleJump"],
});

const SPEED_EFFECT = gameplayEffect({
  speedDelta: 60,
  powers: ["speedy"],
});

const SLOW_EFFECT = gameplayEffect({
  speedDelta: -100,
  powers: ["slow"],
});

const HEAT_RESISTANCE_EFFECT = gameplayEffect({
  fireDamageMultiplier: 0.5,
  powers: ["heatResistance"],
});

const DIAMOND_HORN_EFFECT = gameplayEffect({
  punchID: 75,
  powers: ["longBuild"],
});

const DIAMOND_HORNS_EFFECT = gameplayEffect({
  punchID: 40,
  powers: ["longBuild"],
});

const DIAMOND_DEVIL_HORNS_EFFECT = gameplayEffect({
  powers: ["longBuild"],
});

const FIRE_HOSE_EFFECT = gameplayEffect({
  punchID: 57,
  punchPowerDelta: 300,
  powers: ["strongPunch", "longPunch", FIRE_HOSE_POWER],
});

const FOCUSED_EYES_EFFECT = gameplayEffect({
  punchID: 10,
  powers: ["focusedPunch"],
});

const GHOST_HUNTER_EFFECT = gameplayEffect({
  punchID: 69,
  powers: ["ghostPunch"],
});

const NINJA_MASK_EFFECT = gameplayEffect({
  skinColor: 0x64646496,
  powers: ["ninjaSkin"],
});

const ONE_RING_EFFECT = gameplayEffect({
  charState: CHARACTER_STATE.RENDER_EYES_ONLY,
  powers: ["renderEyesOnly"],
});

const SLOW_FALL_EFFECT = gameplayEffect({
  char2State: CHARACTER_STATE_2.SLOW_FALL,
  powers: ["slowFall"],
});

// The pinned descriptions and current item categories confirm High Jump, and
// the local gravity target matches the Xenonite implementation. Keep the
// value centralized because exact per-item gravity remains an experiment.
const HIGH_JUMP_EFFECT = gameplayEffect({
  gravityDelta: -300,
  powers: ["highJump"],
});

const DRAGON_OF_LEGEND_EFFECT = gameplayEffect({
  punchID: 21,
  punchPowerDelta: 300,
  powers: ["blockDamage", "strongPunch"],
});

// Small, deliberately conservative seeds from the public GTopia playmod
// table. New/unknown clothing still renders but grants no gameplay power.
const DOUBLE_JUMP_ITEM_IDS = [
  156, 350, 362, 678, 736, 1166, 3112, 1206, 1460, 1550, 1574, 1672,
  1674, 1738, 1784, 1824, 1934, 1936, 1938, 2254, 2256, 2258, 2260,
  2262, 2264, 4184, 3104, 3114, 3120, 3134, 3144, 3576, 3514, 4820,
  4412,
  // Additional clothing whose pinned v5.33 descriptions explicitly mention
  // double-jumping. Item 4536 is intentionally absent: its description says
  // that it cannot double-jump.
  2642, 2722, 4414, 4534, 4628, 4970, 4972, 5020, 5754, 6004, 6284, 7304,
  7910, 8286, 8576, 8578, 8580, 8582, 9182, 9210, 9760, 2390, 2392,
  3442, 9352,
  10632, 10634, 15232, // Wiki-confirmed Silk Scarf family, including Golden/Rainbow.
];

const SLOW_FALL_ITEM_IDS = [
  1020, 1762, 1876, 3074, 4880, 4946, 5482, 7034, 7696, 8286, 9424,
  10632, 10634, 11048, 11588, 13610, 15232, 15524,
];

const HIGH_JUMP_ITEM_IDS = [
  160, 1140, 1762, 2050, 4880, 4946, 7584, 10718, 13104, 13936, 14334,
  14336, 15524, 15652,
];

function mergeGameplayEffects(left, right) {
  if (!left) return right;
  return gameplayEffect({
    charState: (left.charState | right.charState) >>> 0,
    char2State: (left.char2State | right.char2State) >>> 0,
    speedDelta: left.speedDelta + right.speedDelta,
    waterSpeedDelta: left.waterSpeedDelta + right.waterSpeedDelta,
    punchPowerDelta: left.punchPowerDelta + right.punchPowerDelta,
    blockDamageDelta: left.blockDamageDelta + right.blockDamageDelta,
    accelerationDelta: left.accelerationDelta + right.accelerationDelta,
    gravityDelta: left.gravityDelta + right.gravityDelta,
    buildRangeDelta: left.buildRangeDelta + right.buildRangeDelta,
    punchRangeDelta: left.punchRangeDelta + right.punchRangeDelta,
    punchID: right.punchID ?? left.punchID,
    skinColor: right.skinColor ?? left.skinColor,
    fireDamageMultiplier: Math.min(
      finite(left.fireDamageMultiplier, 1),
      finite(right.fireDamageMultiplier, 1),
    ),
    powers: [...new Set([...left.powers, ...right.powers])],
  });
}

function combineEffectEntries(entries) {
  const combined = new Map();
  for (const [itemID, effect] of entries) {
    combined.set(itemID, mergeGameplayEffects(combined.get(itemID), effect));
  }
  return [...combined];
}

function punchVisualEffect(punchID) {
  return gameplayEffect({ punchID, powers: ["punchVisual"] });
}

export const KNOWN_WEARABLE_EFFECTS = Object.freeze(
  Object.fromEntries(combineEffectEntries([
    ...DOUBLE_JUMP_ITEM_IDS.map((id) => [id, DOUBLE_JUMP_EFFECT]),
    ...SLOW_FALL_ITEM_IDS.map((id) => [id, SLOW_FALL_EFFECT]),
    ...HIGH_JUMP_ITEM_IDS.map((id) => [id, HIGH_JUMP_EFFECT]),
    // One shared, non-stacking mod: the same eight damage as Pickaxe.
    ...PUNCH_DAMAGE_ITEMS.map(({ itemID }) => [itemID,
      gameplayEffect({ powers: ["enhancedDigging"] })]),
    ...[496, 1822, 1940, 2574].map((id) => [id, SPEED_EFFECT]),
    ...[898, 1830, 1966].map((id) => [id, SLOW_EFFECT]),
    [250, HEAT_RESISTANCE_EFFECT],
    // v5.55 names item type 16 ITEM_TYPE_LAVA and the pinned description for
    // this exact shoe-slot wearable specifies the same 50% reduction as
    // Asbestos Boots. Keep both on the existing heat-only multiplier path.
    [HAZMAT_BOOTS_ITEM_ID, HEAT_RESISTANCE_EFFECT],
    [4746, DIAMOND_HORN_EFFECT],
    [4748, DIAMOND_HORNS_EFFECT],
    [4750, DIAMOND_DEVIL_HORNS_EFFECT],
    [290, NINJA_MASK_EFFECT],
    [1782, DRAGON_OF_LEGEND_EFFECT],
    [1904, ONE_RING_EFFECT],
    ...PUNCH_RANGE_ITEMS.map(({ itemID }) => [itemID,
      gameplayEffect({ punchRangeDelta: 1, powers: ["longPunch"] })]),
    ...BUILD_RANGE_ITEMS.map(({ itemID }) => [itemID,
      gameplayEffect({ buildRangeDelta: 1, powers: ["longBuild"] })]),
    [FIRE_HOSE_ITEM_ID, FIRE_HOSE_EFFECT],
    [1204, FOCUSED_EYES_EFFECT],
    [3716, GHOST_HUNTER_EFFECT],
    // The pinned description names Dirt and Cave Background explicitly. The
    // actual one-hit target check lives beside block durability so this entry
    // only advertises the equipped gameplay capability.
    [2952, gameplayEffect({ powers: [DIGGERS_SPADE_POWER] })],
    // The pinned v5.33 description restricts this tool to Deep Sand and Ocean
    // Rock. Gurotopia's public store resource independently preserves the
    // single-hit wording; treat that as compatibility evidence, not proof of
    // unpublished server internals. Target IDs remain beside durability.
    [7434, gameplayEffect({ powers: [POSEIDONS_DIGGER_TRIDENT_POWER] })],
    [9376, gameplayEffect({ powers: [MINING_MECH_POWER] })],
    // Its pinned description specifies an exact two-percent reduction when a
    // seed is planted or spliced. Timestamp application lives beside those
    // actions; this entry exposes the equipped capability to the local profile.
    [RING_OF_NATURE_ITEM_ID, gameplayEffect({ powers: [RING_OF_NATURE_POWER] })],
    // The exact item description distinguishes owned from non-owned worlds.
    // Its observed 7x7 and 11x11 reach correspond to one and three additional
    // tiles respectively; the character-state protocol represents each extra
    // tile as one increment over the default 0x80 range byte. The resolver
    // applies the world-dependent delta after recognizing this wearable.
    [RING_OF_RANGE_ITEM_ID, gameplayEffect({ powers: ["ringOfRange"] })],
    [
      DREAMCATCHER_STAFF_ITEM_ID,
      gameplayEffect({ powers: ["extraTreeFruitChance"] }),
    ],
    ...HARVESTER_ITEM_IDS.map((id) => [
      id,
      gameplayEffect({ powers: ["fuelledDoubleFruit"] }),
    ]),
    [FUEL_PACK_ITEM_ID, gameplayEffect({ powers: ["harvesterFuel"] })],
    ...[
      [138, 1],
      [366, 2],
      [472, 3],
      [594, 4],
      [768, 5],
      [900, 6],
      [930, 8],
      [7504, 17],
      [2908, 29],
      [2952, 29],
      [3108, 29],
      [3466, 29],
    ].map(([id, punchID]) => [id, punchVisualEffect(punchID)]),
  ])),
);

function byte(value) {
  return Number.isFinite(value)
    ? Math.max(0, Math.min(0xff, Math.trunc(value)))
    : 0;
}

function finite(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function uint32(value) {
  return Number.isFinite(value) ? Math.trunc(value) >>> 0 : 0;
}

export function clothingSlotForBodyPart(bodyPart) {
  return Number.isInteger(bodyPart) ? CLOTHING_SLOTS[bodyPart] ?? null : null;
}

export function clothingSlotForItem(item) {
  if (!item || item.type !== CLOTHING_ITEM_TYPE) return null;
  return clothingSlotForBodyPart(item.bodyPart);
}

export function createClothingSlots(source = {}) {
  return Object.fromEntries(
    CLOTHING_SLOTS.map((slot) => {
      const itemID = source?.[slot];
      return [slot, Number.isInteger(itemID) && itemID > 0 ? itemID : 0];
    }),
  );
}

export function clothingVariantGroups(clothing = {}) {
  const slots = createClothingSlots(clothing);
  return [
    [slots.hair, slots.shirt, slots.pants],
    [slots.shoes, slots.face, slots.hand],
    [slots.back, slots.hat, slots.chest],
  ];
}

/**
 * Toggle one metadata-verified clothing item without mutating the input.
 */
export function toggleWearable(clothing, item) {
  const normalized = createClothingSlots(clothing);
  const slot = clothingSlotForItem(item);
  if (!slot || !Number.isInteger(item?.id) || item.id <= 0) {
    return {
      accepted: false,
      changed: false,
      equipped: false,
      slot: null,
      replacedItemID: 0,
      clothing: normalized,
    };
  }

  const replacedItemID = normalized[slot];
  const equipped = replacedItemID !== item.id;
  normalized[slot] = equipped ? item.id : 0;
  return {
    accepted: true,
    changed: true,
    equipped,
    slot,
    replacedItemID,
    clothing: normalized,
  };
}

export function unequipAllWearables(clothing = {}) {
  const previous = createClothingSlots(clothing);
  const next = createClothingSlots();
  return {
    accepted: true,
    changed: CLOTHING_SLOTS.some((slot) => previous[slot] !== 0),
    clothing: next,
    unequippedItemIDs: CLOTHING_SLOTS
      .map((slot) => previous[slot])
      .filter((itemID) => itemID > 0),
  };
}

export function wearableEffectForItem(itemID, table = KNOWN_WEARABLE_EFFECTS) {
  if (!Number.isInteger(itemID) || itemID <= 0) return NO_EFFECT;
  return table?.[itemID] ?? NO_EFFECT;
}

function xenoniteMode(flags, forceFlag, blockFlag) {
  // Matches the protocol's force-first branch if malformed data contains both.
  if ((flags & forceFlag) !== 0) return "force";
  if ((flags & blockFlag) !== 0) return "block";
  return "inherit";
}

export function decodeXenonitePolicy(value = {}) {
  const { flags = 0, flags2 = 0 } = value ?? {};
  const primary = byte(flags);
  const secondary = uint32(flags2);
  return Object.freeze({
    flags: primary,
    flags2: secondary,
    doubleJump: xenoniteMode(
      primary,
      XENONITE_FLAGS.FORCE_DOUBLE_JUMP,
      XENONITE_FLAGS.BLOCK_DOUBLE_JUMP,
    ),
    highJump: xenoniteMode(
      primary,
      XENONITE_FLAGS.FORCE_HIGH_JUMP,
      XENONITE_FLAGS.BLOCK_HIGH_JUMP,
    ),
    strongPunch: xenoniteMode(
      primary,
      XENONITE_FLAGS.FORCE_STRONG_PUNCH,
      XENONITE_FLAGS.BLOCK_STRONG_PUNCH,
    ),
    speedy: xenoniteMode(
      primary,
      XENONITE_FLAGS.FORCE_SPEED,
      XENONITE_FLAGS.BLOCK_SPEED,
    ),
    heatResistance: xenoniteMode(
      secondary,
      XENONITE_FLAGS_2.FORCE_HEAT_RESISTANCE,
      XENONITE_FLAGS_2.BLOCK_HEAT_RESISTANCE,
    ),
    longPunch: xenoniteMode(
      secondary,
      XENONITE_FLAGS_2.FORCE_LONG_PUNCH,
      XENONITE_FLAGS_2.BLOCK_LONG_PUNCH,
    ),
    longBuild: xenoniteMode(
      secondary,
      XENONITE_FLAGS_2.FORCE_LONG_BUILD,
      XENONITE_FLAGS_2.BLOCK_LONG_BUILD,
    ),
    blockTemporaryPowerups:
      (secondary & XENONITE_FLAGS_2.BLOCK_TEMPORARY_POWERUPS) !== 0,
  });
}

function itemIDsFrom(equipped) {
  const values = Array.isArray(equipped)
    ? equipped
    : CLOTHING_SLOTS.map((slot) => equipped?.[slot]);
  return [
    ...new Set(values.filter((itemID) => Number.isInteger(itemID) && itemID > 0)),
  ];
}

function applyPowerMode(mode, force, block) {
  if (mode === "force") force();
  else if (mode === "block") block();
}

/**
 * Aggregate wearable effects, then apply Xenonite last. This function has no
 * side effects and returns enough server-only state for hazards/powerups too.
 */
export function resolveWearableEffects({
  equipped = [],
  temporaryPowers = [],
  xenonite = {},
  ownsWorld = false,
  base = DEFAULT_CHARACTER_PROFILE,
  effectTable = KNOWN_WEARABLE_EFFECTS,
  xenoniteTargets = DEFAULT_XENONITE_TARGETS,
} = {}) {
  const defaults = DEFAULT_CHARACTER_PROFILE;
  const requestedBase = base ?? defaults;
  const requestedTargets = xenoniteTargets ?? DEFAULT_XENONITE_TARGETS;
  const baseProfile = {
    charState: uint32(requestedBase.charState),
    char2State: uint32(requestedBase.char2State),
    punchID: byte(requestedBase.punchID),
    buildRange: byte(requestedBase.buildRange ?? defaults.buildRange),
    punchRange: byte(requestedBase.punchRange ?? defaults.punchRange),
    speed: finite(requestedBase.speed, defaults.speed),
    waterSpeed: finite(requestedBase.waterSpeed, defaults.waterSpeed),
    punchPower: finite(requestedBase.punchPower, defaults.punchPower),
    blockDamage: finite(requestedBase.blockDamage, defaults.blockDamage),
    acceleration: finite(requestedBase.acceleration, defaults.acceleration),
    gravity: finite(requestedBase.gravity, defaults.gravity),
    skinColor: uint32(requestedBase.skinColor ?? defaults.skinColor),
    fireDamageMultiplier: finite(
      requestedBase.fireDamageMultiplier,
      defaults.fireDamageMultiplier,
    ),
    temporaryPowerupsAllowed:
      requestedBase.temporaryPowerupsAllowed !== false,
  };
  const targets = {
    highJumpGravity: finite(
      requestedTargets.highJumpGravity,
      DEFAULT_XENONITE_TARGETS.highJumpGravity,
    ),
    strongPunchPower: finite(
      requestedTargets.strongPunchPower,
      DEFAULT_XENONITE_TARGETS.strongPunchPower,
    ),
    speedySpeedDelta: finite(
      requestedTargets.speedySpeedDelta,
      DEFAULT_XENONITE_TARGETS.speedySpeedDelta,
    ),
    speedyAcceleration: finite(
      requestedTargets.speedyAcceleration,
      DEFAULT_XENONITE_TARGETS.speedyAcceleration,
    ),
    heatDamageMultiplier: finite(
      requestedTargets.heatDamageMultiplier,
      DEFAULT_XENONITE_TARGETS.heatDamageMultiplier,
    ),
    longPunchRange: byte(
      requestedTargets.longPunchRange ??
        DEFAULT_XENONITE_TARGETS.longPunchRange,
    ),
    longBuildRange: byte(
      requestedTargets.longBuildRange ??
        DEFAULT_XENONITE_TARGETS.longBuildRange,
    ),
  };
  const profile = { ...baseProfile };
  const powers = new Set();
  const recognizedItemIDs = [];
  const cosmeticItemIDs = [];
  let punchRangeBonus = 0;

  for (const itemID of itemIDsFrom(equipped)) {
    const effect = wearableEffectForItem(itemID, effectTable);
    if (effect.kind !== "gameplay") {
      cosmeticItemIDs.push(itemID);
      continue;
    }
    recognizedItemIDs.push(itemID);
    profile.charState = (profile.charState | uint32(effect.charState)) >>> 0;
    profile.char2State = (profile.char2State | uint32(effect.char2State)) >>> 0;
    profile.speed += finite(effect.speedDelta, 0);
    profile.waterSpeed += finite(effect.waterSpeedDelta, 0);
    profile.punchPower += finite(effect.punchPowerDelta, 0);
    profile.blockDamage += finite(effect.blockDamageDelta, 0);
    profile.acceleration += finite(effect.accelerationDelta, 0);
    profile.gravity += finite(effect.gravityDelta, 0);
    profile.fireDamageMultiplier = Math.min(
      profile.fireDamageMultiplier,
      finite(effect.fireDamageMultiplier, 1),
    );
    profile.buildRange = byte(profile.buildRange + finite(effect.buildRangeDelta, 0));
    punchRangeBonus += finite(effect.punchRangeDelta, 0);
    if (Number.isInteger(effect.punchID)) profile.punchID = byte(effect.punchID);
    if (Number.isInteger(effect.skinColor)) {
      profile.skinColor = uint32(effect.skinColor);
    }
    for (const power of effect.powers ?? []) powers.add(power);
  }

  if (powers.has("enhancedDigging")) {
    profile.blockDamage = Math.max(profile.blockDamage, ENHANCED_DIGGING_BONUS);
  }

  if (powers.has("ringOfRange")) {
    const rangeDelta = ownsWorld
      ? RING_OF_RANGE_OWNED_DELTA
      : RING_OF_RANGE_UNOWNED_DELTA;
    profile.buildRange = byte(profile.buildRange + rangeDelta);
    // In owned worlds the ring supplies the documented larger radius. It is
    // not another ordinary +1 modifier on top of that radius. Elsewhere it
    // contributes one of the two permitted ordinary range increments.
    punchRangeBonus = ownsWorld
      ? RING_OF_RANGE_OWNED_DELTA
      : punchRangeBonus + RING_OF_RANGE_UNOWNED_DELTA;
    powers.add("longBuild");
    powers.add("longPunch");
  }

  const rangeCap = powers.has("ringOfRange") && ownsWorld
    ? RING_OF_RANGE_OWNED_DELTA : MAX_ORDINARY_PUNCH_RANGE_BONUS;
  profile.punchRange = byte(baseProfile.punchRange + Math.min(rangeCap, punchRangeBonus));

  const policy = decodeXenonitePolicy(xenonite);
  const requestedTemporaryPowers = new Set(
    Array.isArray(temporaryPowers)
      ? temporaryPowers.filter((power) =>
          Object.values(TEMPORARY_POWER).includes(power),
        )
      : [],
  );
  const effectiveTemporaryPowers = new Set();
  profile.temporaryPowerupsAllowed =
    baseProfile.temporaryPowerupsAllowed && !policy.blockTemporaryPowerups;
  if (profile.temporaryPowerupsAllowed) {
    if (requestedTemporaryPowers.has(TEMPORARY_POWER.LUCKY)) {
      powers.add(TEMPORARY_POWER.LUCKY);
      effectiveTemporaryPowers.add(TEMPORARY_POWER.LUCKY);
    }
    if (requestedTemporaryPowers.has(TEMPORARY_POWER.DOUBLE_BLOCK_GEMS)) {
      powers.add(TEMPORARY_POWER.DOUBLE_BLOCK_GEMS);
      effectiveTemporaryPowers.add(TEMPORARY_POWER.DOUBLE_BLOCK_GEMS);
    }
    if (requestedTemporaryPowers.has(TEMPORARY_POWER.BLUE_SKIN)) {
      profile.skinColor = BLUEBERRY_SKIN_COLOR;
      powers.add(TEMPORARY_POWER.BLUE_SKIN);
      effectiveTemporaryPowers.add(TEMPORARY_POWER.BLUE_SKIN);
    }
    if (requestedTemporaryPowers.has(TEMPORARY_POWER.HIGH_JUMP)) {
      profile.gravity = Math.min(profile.gravity, targets.highJumpGravity);
      powers.add("highJump");
      effectiveTemporaryPowers.add(TEMPORARY_POWER.HIGH_JUMP);
    }
    if (requestedTemporaryPowers.has(TEMPORARY_POWER.SPEEDY)) {
      profile.speed = Math.max(
        profile.speed,
        baseProfile.speed + targets.speedySpeedDelta,
      );
      profile.acceleration = Math.max(
        profile.acceleration,
        targets.speedyAcceleration,
      );
      powers.add("speedy");
      effectiveTemporaryPowers.add(TEMPORARY_POWER.SPEEDY);
    }
    if (requestedTemporaryPowers.has(TEMPORARY_POWER.PUNCH_DAMAGE)) {
      profile.blockDamage = Math.max(
        profile.blockDamage,
        DEFAULT_TEMPORARY_POWER_TARGETS.punchDamage,
      );
      powers.add("punchDamage");
      effectiveTemporaryPowers.add(TEMPORARY_POWER.PUNCH_DAMAGE);
    }
    if (
      requestedTemporaryPowers.has(TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY) &&
      policy.heatResistance !== "block"
    ) {
      powers.add(TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY);
      effectiveTemporaryPowers.add(TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY);
    }
  }
  applyPowerMode(
    policy.doubleJump,
    () => {
      profile.charState |= CHARACTER_STATE.DOUBLE_JUMP;
      powers.add("doubleJump");
    },
    () => {
      profile.charState &= ~CHARACTER_STATE.DOUBLE_JUMP;
      powers.delete("doubleJump");
    },
  );
  applyPowerMode(
    policy.highJump,
    () => {
      profile.gravity = Math.min(profile.gravity, targets.highJumpGravity);
      powers.add("highJump");
    },
    () => {
      profile.gravity = baseProfile.gravity;
      powers.delete("highJump");
      effectiveTemporaryPowers.delete(TEMPORARY_POWER.HIGH_JUMP);
    },
  );
  applyPowerMode(
    policy.strongPunch,
    () => {
      profile.punchPower = Math.max(
        profile.punchPower,
        targets.strongPunchPower,
      );
      powers.add("strongPunch");
    },
    () => {
      profile.punchPower = baseProfile.punchPower;
      powers.delete("strongPunch");
    },
  );
  applyPowerMode(
    policy.speedy,
    () => {
      profile.speed = Math.max(
        profile.speed,
        baseProfile.speed + targets.speedySpeedDelta,
      );
      profile.acceleration = Math.max(
        profile.acceleration,
        targets.speedyAcceleration,
      );
      powers.add("speedy");
    },
    () => {
      profile.speed = baseProfile.speed;
      profile.acceleration = baseProfile.acceleration;
      powers.delete("speedy");
      effectiveTemporaryPowers.delete(TEMPORARY_POWER.SPEEDY);
    },
  );
  applyPowerMode(
    policy.heatResistance,
    () => {
      profile.fireDamageMultiplier = Math.min(
        profile.fireDamageMultiplier,
        targets.heatDamageMultiplier,
      );
      powers.add("heatResistance");
    },
    () => {
      profile.fireDamageMultiplier = baseProfile.fireDamageMultiplier;
      powers.delete("heatResistance");
      powers.delete(TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY);
      effectiveTemporaryPowers.delete(TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY);
    },
  );
  applyPowerMode(
    policy.longPunch,
    () => {
      profile.punchRange = Math.max(
        profile.punchRange,
        targets.longPunchRange,
      );
      powers.add("longPunch");
    },
    () => {
      profile.punchRange = baseProfile.punchRange;
      powers.delete("longPunch");
    },
  );
  applyPowerMode(
    policy.longBuild,
    () => {
      profile.buildRange = Math.max(
        profile.buildRange,
        targets.longBuildRange,
      );
      powers.add("longBuild");
    },
    () => {
      profile.buildRange = baseProfile.buildRange;
      powers.delete("longBuild");
    },
  );
  profile.charState >>>= 0;
  profile.char2State >>>= 0;
  profile.buildRange = byte(profile.buildRange);
  profile.punchRange = byte(profile.punchRange);

  return Object.freeze({
    ...profile,
    powers: Object.freeze([...powers].sort()),
    recognizedItemIDs: Object.freeze(recognizedItemIDs),
    cosmeticItemIDs: Object.freeze(cosmeticItemIDs),
    temporaryPowers: Object.freeze([...effectiveTemporaryPowers].sort()),
    xenonite: policy,
  });
}

/**
 * Return the growtopia.js TankPacket input plus its one missing manual write.
 */
export function buildCharacterStateTankConfig(profile, { netID = 1 } = {}) {
  const source = profile ?? DEFAULT_CHARACTER_PROFILE;
  const tank = Object.freeze({
    type: CHARACTER_STATE_TANK.TYPE,
    punchID: byte(source.punchID),
    buildRange: byte(source.buildRange),
    punchRange: byte(source.punchRange),
    netID: Number.isInteger(netID) ? netID : 1,
    targetNetID: 0,
    state: uint32(source.char2State),
    info: uint32(source.charState),
    xPos: finite(source.speed, DEFAULT_CHARACTER_PROFILE.speed),
    yPos: finite(source.punchPower, DEFAULT_CHARACTER_PROFILE.punchPower),
    xSpeed: finite(source.acceleration, DEFAULT_CHARACTER_PROFILE.acceleration),
    ySpeed: finite(source.gravity, DEFAULT_CHARACTER_PROFILE.gravity),
    xPunch: 0,
    yPunch: 0,
  });

  return Object.freeze({
    tank,
    manualWrites: Object.freeze([
      Object.freeze({
        method: "writeFloatLE",
        offset: CHARACTER_STATE_TANK.WATER_SPEED_OFFSET,
        value: finite(source.waterSpeed, DEFAULT_CHARACTER_PROFILE.waterSpeed),
      }),
    ]),
  });
}

/** Serialize the exact 60-byte SET_CHARACTER_STATE packet header. */
export function serializeCharacterStatePacket(profile, { netID = 1 } = {}) {
  const source = profile ?? DEFAULT_CHARACTER_PROFILE;
  const data = Buffer.alloc(60);
  data.writeUInt32LE(4, 0);
  data.writeUInt8(CHARACTER_STATE_TANK.TYPE, 4);
  data.writeUInt8(byte(source.punchID), 5);
  data.writeUInt8(byte(source.buildRange), 6);
  data.writeUInt8(byte(source.punchRange), 7);
  data.writeInt32LE(Number.isInteger(netID) ? netID : 1, 8);
  data.writeInt32LE(0, 12);
  data.writeUInt32LE(uint32(source.char2State), 16);
  data.writeFloatLE(
    finite(source.waterSpeed, DEFAULT_CHARACTER_PROFILE.waterSpeed),
    20,
  );
  data.writeUInt32LE(uint32(source.charState), 24);
  data.writeFloatLE(finite(source.speed, DEFAULT_CHARACTER_PROFILE.speed), 28);
  data.writeFloatLE(
    finite(source.punchPower, DEFAULT_CHARACTER_PROFILE.punchPower),
    32,
  );
  data.writeFloatLE(
    finite(source.acceleration, DEFAULT_CHARACTER_PROFILE.acceleration),
    36,
  );
  data.writeFloatLE(finite(source.gravity, DEFAULT_CHARACTER_PROFILE.gravity), 40);
  return data;
}
