// Exact Mac v5.55 arm64 audit:
// - registry constructor 0x100846c84 inserts IDs 1, 2, and 3 for each family;
//   ID 0 is the Options screen's built-in Default entry;
// - senders 0x1008038ec and 0x100803b8c emit setDeath/animDeath and
//   setRespawn/animRespawn respectively;
// - callbacks 0x1009acc0c/0x1009accd8 apply one unsigned selection, while
//   0x1009acda4/0x1009aceb4 consume a signed ownership mask. All animation
//   definitions and playback code are client-local.
export const DEATH_ANIMATION_IDS = Object.freeze([0, 1, 2, 3]);
export const RESPAWN_ANIMATION_IDS = Object.freeze([0, 1, 2, 3]);
export const OWNED_DEATH_ANIMATION_MASK = 0x7;
export const OWNED_RESPAWN_ANIMATION_MASK = 0x7;

export const ANIMATION_PREFERENCE_EVENT = Object.freeze({
  CHANGE_DEATH: "OnChangeDeathAnim",
  CHANGE_RESPAWN: "OnChangeRespawnAnim",
  OWNED_DEATH: "UpdateOwnedDeathAnim",
  OWNED_RESPAWN: "UpdateOwnedRespawnAnim",
});

export const ANIMATION_PREFERENCE_INTEGER_TYPE = Object.freeze({
  UNSIGNED: 5,
  SIGNED: 9,
});

const ACTION_DEFINITIONS = Object.freeze({
  setDeath: Object.freeze({
    field: "animDeath",
    key: "death",
    allowedIDs: DEATH_ANIMATION_IDS,
    event: ANIMATION_PREFERENCE_EVENT.CHANGE_DEATH,
  }),
  setRespawn: Object.freeze({
    field: "animRespawn",
    key: "respawn",
    allowedIDs: RESPAWN_ANIMATION_IDS,
    event: ANIMATION_PREFERENCE_EVENT.CHANGE_RESPAWN,
  }),
});

const RESPONSE_DEFINITIONS = new Map([
  [
    ANIMATION_PREFERENCE_EVENT.CHANGE_DEATH,
    {
      integerType: ANIMATION_PREFERENCE_INTEGER_TYPE.UNSIGNED,
      valid: (value) => DEATH_ANIMATION_IDS.includes(value),
    },
  ],
  [
    ANIMATION_PREFERENCE_EVENT.CHANGE_RESPAWN,
    {
      integerType: ANIMATION_PREFERENCE_INTEGER_TYPE.UNSIGNED,
      valid: (value) => RESPAWN_ANIMATION_IDS.includes(value),
    },
  ],
  [
    ANIMATION_PREFERENCE_EVENT.OWNED_DEATH,
    {
      integerType: ANIMATION_PREFERENCE_INTEGER_TYPE.SIGNED,
      valid: (value) => value === OWNED_DEATH_ANIMATION_MASK,
    },
  ],
  [
    ANIMATION_PREFERENCE_EVENT.OWNED_RESPAWN,
    {
      integerType: ANIMATION_PREFERENCE_INTEGER_TYPE.SIGNED,
      valid: (value) => value === OWNED_RESPAWN_ANIMATION_MASK,
    },
  ],
]);

export function isExactAnimationPreferences(value) {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).length === 2 &&
      Object.hasOwn(value, "death") &&
      Object.hasOwn(value, "respawn") &&
      DEATH_ANIMATION_IDS.includes(value.death) &&
      RESPAWN_ANIMATION_IDS.includes(value.respawn),
  );
}

export function createAnimationPreferences(source = {}) {
  return {
    death: DEATH_ANIMATION_IDS.includes(source?.death) ? source.death : 0,
    respawn: RESPAWN_ANIMATION_IDS.includes(source?.respawn) ? source.respawn : 0,
  };
}

export function parseAnimationPreferenceAction(fields = {}) {
  const definition = Object.hasOwn(ACTION_DEFINITIONS, fields?.action)
    ? ACTION_DEFINITIONS[fields.action]
    : null;
  if (!definition) return null;
  const rawValue = fields[definition.field];
  if (typeof rawValue !== "string" || !/^(?:0|[1-3])$/.test(rawValue)) {
    return null;
  }
  const value = Number(rawValue);
  if (!definition.allowedIDs.includes(value)) return null;
  return {
    key: definition.key,
    value,
    event: definition.event,
  };
}

export function stageAnimationPreference(source, key, value) {
  if (!isExactAnimationPreferences(source)) {
    throw new Error("Invalid local animation preference state");
  }
  const allowedIDs = key === "death"
    ? DEATH_ANIMATION_IDS
    : key === "respawn"
      ? RESPAWN_ANIMATION_IDS
      : null;
  if (!allowedIDs?.includes(value)) {
    throw new Error("Invalid local animation preference selection");
  }
  return { ...source, [key]: value };
}

// v5.55's UpdateOwned* callbacks require Variant type 9 (signed int), while
// OnChange* requires type 5 (unsigned int). growtopia.js chooses unsigned for
// every nonnegative JavaScript number, so build this tiny exact payload here.
export function encodeAnimationPreferenceVariant(event, value) {
  const definition = RESPONSE_DEFINITIONS.get(event);
  if (!definition || !definition.valid(value)) {
    throw new Error("Invalid animation preference Variant");
  }
  const eventBytes = Buffer.from(event, "ascii");
  const payload = Buffer.alloc(1 + 2 + 4 + eventBytes.length + 2 + 4);
  let offset = 0;
  payload.writeUInt8(2, offset++);
  payload.writeUInt8(0, offset++);
  payload.writeUInt8(2, offset++);
  payload.writeUInt32LE(eventBytes.length, offset);
  offset += 4;
  eventBytes.copy(payload, offset);
  offset += eventBytes.length;
  payload.writeUInt8(1, offset++);
  payload.writeUInt8(definition.integerType, offset++);
  if (definition.integerType === ANIMATION_PREFERENCE_INTEGER_TYPE.SIGNED) {
    payload.writeInt32LE(value, offset);
  } else {
    payload.writeUInt32LE(value, offset);
  }
  return payload;
}

export function animationPreferenceStateVariants(source) {
  if (!isExactAnimationPreferences(source)) {
    throw new Error("Invalid local animation preference state");
  }
  // Publish each ownership mask before its current selection. The native
  // UpdateOwned* callbacks clear a selection whose corresponding bit is absent.
  return [
    encodeAnimationPreferenceVariant(
      ANIMATION_PREFERENCE_EVENT.OWNED_DEATH,
      OWNED_DEATH_ANIMATION_MASK,
    ),
    encodeAnimationPreferenceVariant(
      ANIMATION_PREFERENCE_EVENT.CHANGE_DEATH,
      source.death,
    ),
    encodeAnimationPreferenceVariant(
      ANIMATION_PREFERENCE_EVENT.OWNED_RESPAWN,
      OWNED_RESPAWN_ANIMATION_MASK,
    ),
    encodeAnimationPreferenceVariant(
      ANIMATION_PREFERENCE_EVENT.CHANGE_RESPAWN,
      source.respawn,
    ),
  ];
}
