/**
 * Pure heat/pain/acid contact damage for the local sandbox.
 *
 * The v5.55 client emits one-shot movement-state bits for native collision
 * contacts, but it does not expose ordinary-world health. The 10-unit pool,
 * 2-unit contact damage, and five-second full recovery below are therefore a
 * provisional normalized emulation of the observed five-hit/ten-hit behavior.
 * Nothing in this module is persisted or sent to the client.
 */

export const LOCAL_HEAT_CONTACT_STATE_FLAG = 0x00000040;
export const LOCAL_PAIN_CONTACT_STATE_FLAG = 0x00010000;
// v5.55 type-136 collision -> 0x1009beacc -> movement state bit 28.
export const LOCAL_ACID_CONTACT_STATE_FLAG = 0x10000000;
export const LOCAL_CONTACT_MAX_HEALTH = 10;
export const LOCAL_CONTACT_DAMAGE = 2;
export const LOCAL_HEAT_RESIST_MULTIPLIER = 0.5;
export const LOCAL_CONTACT_RECOVERY_MS = 5_000;

const UINT32_MAX = 0xffffffff;

function isUint32(value) {
  return Number.isInteger(value) && value >= 0 && value <= UINT32_MAX;
}

function isTimestamp(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function normalizedHealthState(value) {
  if (
    !value ||
    !Number.isInteger(value.currentHealth) ||
    value.currentHealth <= 0 ||
    value.currentHealth > LOCAL_CONTACT_MAX_HEALTH ||
    !isTimestamp(value.lastContactAtMs)
  ) {
    return null;
  }
  return {
    currentHealth: value.currentHealth,
    lastContactAtMs: value.lastContactAtMs,
  };
}

/** Decode at most one native contact of each family from a Tank state dword. */
export function decodeLocalContactState(tankState) {
  if (!isUint32(tankState)) {
    return {
      accepted: false,
      heat: false,
      pain: false,
      acid: false,
      contactCount: 0,
      reason: "invalid-state",
    };
  }

  const heat = (tankState & LOCAL_HEAT_CONTACT_STATE_FLAG) !== 0;
  const pain = (tankState & LOCAL_PAIN_CONTACT_STATE_FLAG) !== 0;
  const acid = (tankState & LOCAL_ACID_CONTACT_STATE_FLAG) !== 0;
  return {
    accepted: heat || pain || acid,
    heat,
    pain,
    acid,
    contactCount: Number(heat) + Number(pain) + Number(acid),
    reason: heat || pain || acid ? "contact" : "no-contact",
  };
}

/**
 * Only the audited 0.5 heat multiplier grants resistance. Invalid, stronger,
 * or stringly-typed values fail closed to normal damage rather than immunity.
 */
export function localHeatDamageMultiplier(profile = {}) {
  return profile?.fireDamageMultiplier === LOCAL_HEAT_RESIST_MULTIPLIER
    ? LOCAL_HEAT_RESIST_MULTIPLIER
    : 1;
}

/** Return the normalized damage represented by one Tank state dword. */
export function localContactDamageForState(tankState, profile = {}) {
  const contact = decodeLocalContactState(tankState);
  const multiplier = localHeatDamageMultiplier(profile);
  const heatDamage = contact.heat
    ? LOCAL_CONTACT_DAMAGE * multiplier
    : 0;
  const painDamage = contact.pain ? LOCAL_CONTACT_DAMAGE : 0;
  const acidDamage = contact.acid ? LOCAL_CONTACT_DAMAGE : 0;
  return {
    ...contact,
    heatMultiplier: multiplier,
    heatDamage,
    painDamage,
    acidDamage,
    totalDamage: heatDamage + painDamage + acidDamage,
  };
}

function rejectedResult(reason, previous, contact = null) {
  const health = normalizedHealthState(previous);
  return {
    accepted: false,
    reason,
    contact,
    damage: 0,
    previousHealth: health?.currentHealth ?? LOCAL_CONTACT_MAX_HEALTH,
    currentHealth: health?.currentHealth ?? LOCAL_CONTACT_MAX_HEALTH,
    died: false,
    recovered: false,
    resetReason: null,
    health,
  };
}

/**
 * Apply one movement packet's native contact bits to ephemeral local health.
 * Each contact family contributes once when present in the same packet.
 */
export function applyLocalContactDamage(
  previous,
  tankState,
  profile = {},
  { nowMs = Date.now(), heatImmune = false } = {},
) {
  const effectiveTankState = heatImmune === true && isUint32(tankState)
    ? (tankState & ~LOCAL_HEAT_CONTACT_STATE_FLAG) >>> 0
    : tankState;
  const contact = localContactDamageForState(effectiveTankState, profile);
  if (contact.reason === "invalid-state") {
    return rejectedResult("invalid-state", previous, contact);
  }
  if (!isTimestamp(nowMs)) {
    return rejectedResult("invalid-time", previous, contact);
  }
  if (!contact.accepted) {
    return rejectedResult("no-contact", previous, contact);
  }

  const prior = normalizedHealthState(previous);
  let previousHealth = LOCAL_CONTACT_MAX_HEALTH;
  let recovered = false;
  let resetReason = null;

  if (previous != null && !prior) {
    recovered = true;
    resetReason = "invalid-health";
  } else if (prior) {
    if (nowMs < prior.lastContactAtMs) {
      recovered = true;
      resetReason = "clock-rollback";
    } else if (
      nowMs - prior.lastContactAtMs >= LOCAL_CONTACT_RECOVERY_MS
    ) {
      recovered = true;
      resetReason = "inactivity";
    } else {
      previousHealth = prior.currentHealth;
    }
  }

  const currentHealth = Math.max(0, previousHealth - contact.totalDamage);
  const died = currentHealth <= 0;
  return {
    accepted: true,
    reason: died ? "death" : "contact",
    contact,
    damage: contact.totalDamage,
    previousHealth,
    currentHealth,
    died,
    recovered,
    resetReason,
    health: died ? null : { currentHealth, lastContactAtMs: nowMs },
  };
}
