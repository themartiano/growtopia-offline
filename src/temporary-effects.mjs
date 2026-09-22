export const TEMPORARY_EFFECT_ITEM_TYPE = 8;

export const TEMPORARY_POWER = Object.freeze({
  HIGH_JUMP: "highJump",
  SPEEDY: "speedy",
  PUNCH_DAMAGE: "punchDamage",
  SPIKE_JUICE_IMMUNITY: "spikeJuiceImmunity",
  BLUE_SKIN: "blueSkin",
  DOCTOR_REPULSION: "doctorRepulsion",
  DOUBLE_BLOCK_GEMS: "doubleBlockGems",
  LUCKY: "lucky",
});

// Catalogue ID 196 specifies blue skin for one hour. GTopia's pinned
// caaddd843efc5e8b295979a7dd3eb5eb9f005202/Configs/playmods.txt corroborates
// the 3600-second duration and RGBA 0,0,255,255, in the same packing used by
// the existing Ninja Mask and native OnSetClothing path.
export const BLUEBERRY_SKIN_COLOR = 0x0000ffff;

// The item-to-power mapping is pinned by the v22 catalogue descriptions.
// Blueberry and Spike Juice encode duration in their descriptions. Community
// references corroborate Bunny (30 minutes), Janeway's Coffee and Biscuits
// (10 minutes each); see docs/temporary-effect-evidence.md.
export const TEMPORARY_EFFECTS_BY_ITEM_ID = Object.freeze({
  196: Object.freeze({
    itemID: 196,
    power: TEMPORARY_POWER.BLUE_SKIN,
    durationMs: 60 * 60 * 1000,
  }),
  528: Object.freeze({
    itemID: 528,
    power: TEMPORARY_POWER.LUCKY,
    durationMs: 30 * 60 * 1000,
  }),
  676: Object.freeze({
    itemID: 676,
    power: TEMPORARY_POWER.DOCTOR_REPULSION,
    durationMs: 24 * 60 * 60 * 1000,
  }),
  1662: Object.freeze({
    itemID: 1662,
    power: TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY,
    durationMs: 5 * 1000,
  }),
  2002: Object.freeze({
    itemID: 2002,
    power: TEMPORARY_POWER.DOCTOR_REPULSION,
    durationMs: 24 * 60 * 60 * 1000,
  }),
  4348: Object.freeze({
    itemID: 4348,
    power: TEMPORARY_POWER.DOUBLE_BLOCK_GEMS,
    durationMs: 30 * 60 * 1000,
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

export function formatTemporaryEffectDuration(durationMs) {
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0) return "unknown duration";
  for (const [unit, milliseconds] of [["hour", 3_600_000], ["minute", 60_000], ["second", 1_000]]) {
    if (durationMs % milliseconds !== 0) continue;
    const count = durationMs / milliseconds;
    return `${count} ${unit}${count === 1 ? "" : "s"}`;
  }
  return `${durationMs} milliseconds`;
}

const KNOWN_POWERS = new Set(Object.values(TEMPORARY_POWER));

export function temporaryEffectsToJSON(effects) {
  if (!(effects instanceof Map)) throw new Error("Temporary effects must be a Map");
  const rows = [...effects].sort(([left], [right]) => left.localeCompare(right)).map(([key, effect]) => {
    const definition = TEMPORARY_EFFECTS_BY_ITEM_ID[effect?.itemID];
    if (!definition || key !== definition.power || effect?.power !== key ||
      !Number.isSafeInteger(effect.expiresAt) || effect.expiresAt <= 0 ||
      effect.expiresAt > 8_640_000_000_000_000 ||
      Object.keys(effect).sort().join(",") !== "expiresAt,itemID,power") {
      throw new Error("Invalid temporary effect record");
    }
    return { itemID: effect.itemID, power: effect.power, expiresAt: effect.expiresAt };
  });
  return { schema: 1, effects: rows };
}

export function temporaryEffectsFromJSON(value, { nowMs = Date.now() } = {}) {
  if (!value || typeof value !== "object" ||
    Object.keys(value).sort().join(",") !== "effects,schema" ||
    value.schema !== 1 || !Array.isArray(value.effects) ||
    value.effects.length > KNOWN_POWERS.size) throw new Error("Invalid temporary effects save");
  const effects = new Map(value.effects.map((effect) => [effect?.power, effect]));
  if (effects.size !== value.effects.length) throw new Error("Duplicate temporary effect power");
  temporaryEffectsToJSON(effects); // Validate expired records too, before pruning.
  return pruneTemporaryEffects(effects, { nowMs }).effects;
}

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

export function stageTemporaryConsumable(inventory, effects, item, options = {}) {
  const held = inventory instanceof Map ? inventory.get(item?.id) : null;
  if (!Number.isInteger(held) || held < 1 || held > 200) {
    return { accepted: false, changed: false, reason: "item-not-held" };
  }
  const activated = activateTemporaryEffect(effects, item, options);
  if (!activated.accepted) return activated;
  const afterInventory = new Map(inventory);
  if (held === 1) afterInventory.delete(item.id);
  else afterInventory.set(item.id, held - 1);
  return { ...activated, inventory: afterInventory, remaining: held - 1 };
}
