export const TEMPORARY_EFFECT_ITEM_TYPE = 8;

export const TEMPORARY_POWER = Object.freeze({
  HIGH_JUMP: "highJump",
  SPEEDY: "speedy",
  PUNCH_DAMAGE: "punchDamage",
  SPIKE_JUICE_IMMUNITY: "spikeJuiceImmunity",
});

// The item-to-power mapping is pinned by the v22 catalogue descriptions.
// Durations are provisional community-observed behavior: items.dat names the
// powers but does not encode their expiry times.
export const TEMPORARY_EFFECTS_BY_ITEM_ID = Object.freeze({
  1662: Object.freeze({
    itemID: 1662,
    power: TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY,
    durationMs: 5 * 1000,
  }),
  5984: Object.freeze({
    itemID: 5984,
    power: TEMPORARY_POWER.HIGH_JUMP,
    durationMs: 30 * 60 * 1000,
  }),
  12152: Object.freeze({
    itemID: 12152,
    power: TEMPORARY_POWER.SPEEDY,
    durationMs: 10 * 60 * 1000,
  }),
  12156: Object.freeze({
    itemID: 12156,
    power: TEMPORARY_POWER.PUNCH_DAMAGE,
    durationMs: 10 * 60 * 1000,
  }),
});

const KNOWN_POWERS = new Set(Object.values(TEMPORARY_POWER));

export function temporaryEffectForItem(item) {
  if (
    !item ||
    item.type !== TEMPORARY_EFFECT_ITEM_TYPE ||
    !Number.isInteger(item.id)
  ) {
    return null;
  }
  return TEMPORARY_EFFECTS_BY_ITEM_ID[item.id] ?? null;
}

function finiteNow(value) {
  return Number.isFinite(value) ? Math.trunc(value) : Date.now();
}

export function pruneTemporaryEffects(source, { nowMs = Date.now() } = {}) {
  const now = finiteNow(nowMs);
  const effects = new Map();
  const expiredPowers = [];
  const entries = source instanceof Map ? source.entries() : [];
  for (const [key, value] of entries) {
    const definition = TEMPORARY_EFFECTS_BY_ITEM_ID[value?.itemID];
    if (
      !definition ||
      key !== definition.power ||
      value?.power !== definition.power ||
      !KNOWN_POWERS.has(value.power) ||
      !Number.isFinite(value.expiresAt)
    ) {
      continue;
    }
    const expiresAt = Math.trunc(value.expiresAt);
    if (expiresAt <= now) {
      expiredPowers.push(definition.power);
      continue;
    }
    effects.set(definition.power, {
      itemID: definition.itemID,
      power: definition.power,
      expiresAt,
    });
  }
  return {
    effects,
    expiredPowers: expiredPowers.sort(),
    changed: !(source instanceof Map) || effects.size !== source.size,
  };
}

export function activeTemporaryPowers(source, options = {}) {
  return [...pruneTemporaryEffects(source, options).effects.keys()].sort();
}

export function nextTemporaryEffectExpiry(source, options = {}) {
  const effects = pruneTemporaryEffects(source, options).effects;
  let next = null;
  for (const { expiresAt } of effects.values()) {
    if (next === null || expiresAt < next) next = expiresAt;
  }
  return next;
}

export function activateTemporaryEffect(
  source,
  item,
  { nowMs = Date.now() } = {},
) {
  const definition = temporaryEffectForItem(item);
  if (!definition) {
    return {
      accepted: false,
      changed: false,
      reason: "not-audited-temporary-effect",
      effects: pruneTemporaryEffects(source, { nowMs }).effects,
    };
  }
  const now = finiteNow(nowMs);
  const effects = pruneTemporaryEffects(source, { nowMs: now }).effects;
  const expiresAt = now + definition.durationMs;
  effects.set(definition.power, {
    itemID: definition.itemID,
    power: definition.power,
    expiresAt,
  });
  return {
    accepted: true,
    changed: true,
    reason: "temporary-effect-activated",
    itemID: definition.itemID,
    power: definition.power,
    durationMs: definition.durationMs,
    expiresAt,
    effects,
  };
}
