import { GAME_TILE_IDS, sanitizeGameTileExtra, serializeGameTileExtra } from './game-tile-extra.mjs';
import { GAME_GENERATOR_ID, sanitizeGameGeneratorExtra, serializeGameGeneratorExtra } from './game-generator-extra.mjs';
import { CHALLENGE_TIMER_ID, CHALLENGE_FLAG_IDS, sanitizeChallengeFlagExtra, sanitizeChallengeTimerExtra, serializeChallengeFlagExtra, serializeChallengeTimerExtra } from './challenge-extra.mjs';
import { SECURITY_CAMERA_IDS, sanitizeCameraExtra, serializeCameraExtra } from './security-camera-extra.mjs';
import { SUNGATE_ID } from './sungates.mjs';
import { PORTRAIT_IDS, sanitizePortraitExtra, serializePortraitExtra } from './portrait-extra.mjs';
import { VIP_ENTRANCE_ID, sanitizeVIPEntranceExtra, serializeVIPEntranceExtra } from './vip-entrance-extra.mjs';
import { HEART_MONITOR_ID, sanitizeHeartMonitorExtra, serializeHeartMonitorExtra } from './heart-monitor-extra.mjs';
import { HOWLER_ID, sanitizeHowlerExtra, serializeHowlerExtra } from './howler-extra.mjs';
import { SILKWORM_ITEM_ID, sanitizeSilkwormExtra, serializeSilkwormExtra } from './silkworm-extra.mjs';
import { BUNNY_EGG_ID, sanitizeBunnyEggExtra, serializeBunnyEggExtra } from "./magic-egg-extra.mjs";
import { FORGE_ITEM_ID, sanitizeForgeExtra, serializeForgeExtra } from "./forge-extra.mjs";
import {
  RANDOM_BLOCK_ITEM_IDS,
  sanitizeRandomBlockExtra,
  serializeRandomBlockExtra,
} from "./mechanical-tiles.mjs";
import {
  sanitizeSpecialWeatherExtra,
  serializeSpecialWeatherExtra,
  SPECIAL_WEATHER_EXTRA_ITEM_IDS,
} from "./special-weather-extra.mjs";
import {
  sanitizeVendingExtra,
  serializeVendingExtra,
  VENDING_ITEM_IDS,
} from "./vending-extra.mjs";
import {
  DISPLAY_SHELF_ITEM_IDS,
  sanitizeDisplayShelfExtra,
  serializeDisplayShelfExtra,
} from "./display-shelf-extra.mjs";
import {
  sanitizeStorageExtra,
  serializeStorageExtra,
  STORAGE_ITEM_IDS,
} from "./storage-extra.mjs";
import {
  AUDIO_GEAR_ITEM_IDS,
  sanitizeAudioGearExtra,
  serializeAudioGearExtra,
} from "./audio-gear-extra.mjs";
import {
  PATH_MARKER_ITEM_IDS,
  sanitizePathMarkerExtra,
  serializePathMarkerExtra,
} from "./path-marker-extra.mjs";
import {
  DRESSUP_ITEM_IDS,
  sanitizeDressupExtra,
  serializeDressupExtra,
} from "./phone-booth-extra.mjs";
import {
  PAINTING_EASEL_ITEM_ID,
  sanitizePaintingEaselExtra,
  serializePaintingEaselExtra,
} from "./painting-easel-extra.mjs";
import {
  sanitizeSpotlightExtra,
  serializeSpotlightExtra,
  SPOTLIGHT_ITEM_ID,
} from "./spotlight-extra.mjs";
import {
  COUNTRY_FLAG_ITEM_ID,
  sanitizeCountryFlagExtra,
  serializeCountryFlagExtra,
} from "./country-flag-extra.mjs";
import { GIVING_TREE_ITEM_ID, sanitizeGivingTreeExtra, serializeGivingTreeExtra } from "./giving-tree-extra.mjs";
import {
  sanitizeStormCloudExtra,
  serializeStormCloudExtra,
  STORM_CLOUD_ITEM_ID,
} from "./storm-cloud-extra.mjs";
import {
  CLOTHING_ITEM_TYPE,
  CLOTHING_SLOTS,
} from "./wearable-effects.mjs";

export { TILE_EXTRA_TYPE_SPOTLIGHT } from "./spotlight-extra.mjs";
export { TILE_EXTRA_TYPE_COUNTRY_FLAG } from "./country-flag-extra.mjs";
export { TILE_EXTRA_TYPE_STORM_CLOUD } from "./storm-cloud-extra.mjs";

export const TILE_FLAG_HAS_EXTRA_DATA = 0x0001;
export const TILE_FLAG_HAS_PARENT = 0x0002;
// Unlike framing bits, this records gameplay history and must be persisted.
export const TILE_FLAG_WAS_SPLICED = 0x0004;
export const TILE_FLAG_WILL_SPAWN_SEEDS_TOO = 0x0008;
export const TILE_FLAG_IS_SEEDLING = 0x0010;
export const TILE_FLAG_IS_ON = 0x0040;
export const TILE_FLAG_OPEN_TO_PUBLIC = 0x0080;
// Short aliases keep call sites readable while the longer names document the
// protocol meaning at the definition site.
export const TILE_FLAG_EXTRA = TILE_FLAG_HAS_EXTRA_DATA;
export const TILE_FLAG_PARENT = TILE_FLAG_HAS_PARENT;
export const TILE_FLAG_PUBLIC = TILE_FLAG_OPEN_TO_PUBLIC;
export const TILE_FLAGS = Object.freeze({
  EXTRA: TILE_FLAG_HAS_EXTRA_DATA,
  PARENT: TILE_FLAG_HAS_PARENT,
  SPLICED: TILE_FLAG_WAS_SPLICED,
  PUBLIC: TILE_FLAG_OPEN_TO_PUBLIC,
});

export const TILE_EXTRA_TYPE_DOOR = 1;
export const TILE_EXTRA_TYPE_SIGN = 2;
export const TILE_EXTRA_TYPE_LOCK = 3;
export const TILE_EXTRA_TYPE_SEED = 4;
export const TILE_EXTRA_TYPE_BULLETIN = 7;
export const TILE_EXTRA_TYPE_PROVIDER = 9;
export const TILE_EXTRA_TYPE_MANNEQUIN = 14;
export const TILE_EXTRA_TYPE_XENONITE = 18;
export const TILE_EXTRA_TYPE_DISPLAY_BLOCK = 23;
export const TILE_EXTRA_DOOR_LOCKED = 0x08;

export const MAIN_DOOR_ITEM_ID = 6;
export const DOOR_ITEM_ID = 12;
export const PASSWORD_DOOR_ITEM_IDS = new Set([762, 4190]);
export const MAX_PASSWORD_DOOR_BYTES = 24;
export const WORLD_LOCK_ITEM_ID = 242;
export const XENONITE_ITEM_ID = 2072;
export const DISPLAY_BLOCK_ITEM_ID = 2946;

export const MAIN_DOOR_ITEM_IDS = new Set([6, 6548]);
export const DOOR_ITEM_IDS = new Set([
  12, 30, 762, 858, 886, 1040, 1294, 1326, 1682, 1910, 2274, 4164, 4190,
  4218, 4466, 4468, 4718, 5054, 5056, 5058, 5060, 5354, 5362, 6178, 6390,
  6850, 7184, 7322, 7708, 7812, 7850, 8260, 8266, 8320, 8658, 9358, 9662,
  10202, 10702, 10734, 10882, 11336, 11746, 12006, 12652, 12954,
]);

// Type-26 portals use the same discriminator-1 string/flags payload as Doors,
// despite not sharing catalogue type 2. Treating them as plain tiles would
// omit five mandatory bytes and shift every following v27 map record.
export const PORTAL_ITEM_IDS = new Set([
  382, 544, 546, 3116, 4520, 10654, 11136,
]);

// Ordinary item-type-3 locks in the pinned v5.33 catalogue share discriminator
// 3. Guild Lock 5814 is deliberately absent: v27 appends a separate 16-byte
// guild payload, so treating it as an ordinary lock would shift the map stream.
export const LOCK_ITEM_IDS = new Set([
  202, 204, 206, 242, 1796, 2408, 2950, 4428, 4802, 4994, 5260,
  5980, 7188, 8470, 9640, 10410, 11550, 11586, 11902, 12654, 13200, 13636,
  14296, 14536, 14538,
]);
// Every remaining non-area type-3 lock in the pinned catalogue protects the
// whole world. The four flood-fill area locks are 202/204/206/4994; Guild Lock
// 5814 is absent from LOCK_ITEM_IDS because its v27 guild tail is unaudited.
export const WORLD_LOCK_STYLE_ITEM_IDS = new Set([
  242, 1796, 2408, 2950, 4428, 4802, 5260, 5980, 7188, 8470, 9640,
  10410, 11550, 11586, 11902, 12654, 13200, 13636, 14296, 14536, 14538,
]);

// Type 10 is broader than editable signs. This conservative v5.33 allowlist
// excludes Path Marker and online NPC/prop variants until their own behavior
// is implemented.
export const SIGN_ITEM_IDS = new Set([
  20, 24, 26, 28, 608, 784, 986, 1042, 1426, 1428, 1430, 1432, 1906, 2396,
  2414, 2586, 2948, 3522, 3758, 4470, 5622, 6102, 7456, 11186, 11426,
  13802,
]);

export const BULLETIN_ITEM_IDS = new Set([658, 1752, 3524, 4472]);
export const MANNEQUIN_ITEM_IDS = new Set([
  1420, 6214, 9202, 10072, 10074, 10076, 10078, 13000, 13602, 15498,
]);
// Mac v5.55 appends two framing-only character-state words to discriminator
// 14 when either of these exact clothing IDs is present. Their gameplay
// semantics are not yet audited, so local code only preserves the words.
export const MANNEQUIN_SPECIAL_STATE_ITEM_IDS = new Set([5712, 10044]);
// The pinned catalogue descriptions explicitly remove pants and shoes from
// these two figures. Ordinary Mannequins retain all nine body-part slots.
export const MANNEQUIN_NO_PANTS_OR_SHOES_ITEM_IDS = new Set([9202, 13602]);

// Generic discriminator-9 providers with no known historical conditional
// network tail. Calendar/Item-O-Matic variants stay fail-closed until they are
// captured against this exact desktop generation.
export const SAFE_PROVIDER_ITEM_IDS = new Set([
  866, 872, 928, 1008, 1044, 1632, 1636, 2798, 3044, 3888, 4858, 5116,
  6212, 6414, 7766, 7770, 7774, 7778, 8050, 9302, 10450, 10656,
  12680,
]);

export const MAX_DOOR_LABEL_BYTES = 100;
export const MAX_DOOR_DESTINATION_BYTES = 24;
export const MAX_DOOR_ID_BYTES = 11;
export const MAX_LOCK_ACCESS_UIDS = 26;
export const MAX_SIGN_TEXT_BYTES = 128;
export const MAX_BULLETIN_POSTS = 20;

const INT32_MIN = -0x8000_0000;
const INT32_MAX = 0x7fff_ffff;
const UINT32_MAX = 0xffff_ffff;

function wellFormedString(value) {
  if (typeof value !== "string") return "";
  // A Buffer round trip replaces unpaired UTF-16 surrogates with U+FFFD on
  // every Node version supported by this project.
  return Buffer.from(value, "utf8").toString("utf8").normalize("NFC");
}

function truncateUTF8(value, maximumBytes) {
  if (Buffer.byteLength(value, "utf8") <= maximumBytes) return value;
  let result = "";
  let byteLength = 0;
  for (const character of value) {
    const characterBytes = Buffer.byteLength(character, "utf8");
    if (byteLength + characterBytes > maximumBytes) break;
    result += character;
    byteLength += characterBytes;
  }
  return result;
}

function stripGrowtopiaColorCodes(value) {
  // Growtopia formatting codes are a backtick plus one following character.
  // Door destinations and IDs are plain identifiers, so these are display
  // metadata rather than meaningful identifier bytes.
  return value.replace(/`./gu, "");
}

function normalizeDoorIdentifier(value, maximumBytes, allowColon) {
  if (typeof value !== "string") return null;
  const source = wellFormedString(value);
  // These bytes delimit game-message/dialog fields. Reject rather than repair
  // them so a dialog return can never smuggle a second command or field.
  if (/[\u0000-\u001f\u007f|\u2028\u2029]/u.test(source)) return null;
  const normalized = stripGrowtopiaColorCodes(source).trim().toUpperCase();
  if (Buffer.byteLength(normalized, "utf8") > maximumBytes) return null;

  if (!allowColon) return /^[A-Z0-9]*$/u.test(normalized) ? normalized : null;
  if (normalized === "") return "";
  // Destination forms used by the client are WORLD, WORLD:ID, and :ID.
  // Limit the ID to the ordinary Door dialog's 11-byte value even though the
  // whole destination field has its own 24-byte limit.
  if (/^[A-Z0-9]+(?::[A-Z0-9]{0,11})?$/u.test(normalized)) return normalized;
  if (/^:[A-Z0-9]{1,11}$/u.test(normalized)) return normalized;
  return null;
}

/**
 * Make a Door label safe to interpolate into an OnDialogRequest command.
 * The official dialog enforces 100 bytes server-side. Structural delimiters
 * become spaces, and truncation never splits a UTF-8 code point.
 */
export function normalizeDoorLabel(value) {
  const source = wellFormedString(value).replace(
    /[\u0000-\u001f\u007f|\u2028\u2029]/gu,
    " ",
  );
  return truncateUTF8(source, MAX_DOOR_LABEL_BYTES);
}

export function normalizeSignText(value) {
  const source = wellFormedString(value).replace(
    /[\u0000-\u001f\u007f|\u2028\u2029]/gu,
    " ",
  );
  return truncateUTF8(source, MAX_SIGN_TEXT_BYTES);
}

export function normalizeDoorDestination(value) {
  return normalizeDoorIdentifier(value, MAX_DOOR_DESTINATION_BYTES, true);
}

export function normalizeDoorID(value) {
  return normalizeDoorIdentifier(value, MAX_DOOR_ID_BYTES, false);
}

export function normalizeDoorPassword(value) {
  return normalizeDoorIdentifier(value, MAX_PASSWORD_DOOR_BYTES, false);
}

export function sanitizeDoorExtra(value = {}, { mainDoor = false, foregroundID = null } = {}) {
  if (mainDoor) {
    return { label: "", destination: "EXIT", id: "", flags: 0 };
  }

  const source = value && typeof value === "object" ? value : {};
  const destination = normalizeDoorDestination(source.destination ?? source.text ?? "");
  const id = (PASSWORD_DOOR_ITEM_IDS.has(foregroundID) ? normalizeDoorPassword : normalizeDoorID)(source.id ?? source.doorID ?? "");
  const rawFlags = Number.isInteger(source.flags) ? source.flags : 0;
  return {
    label: normalizeDoorLabel(source.label ?? source.name ?? ""),
    destination: destination ?? "",
    id: id ?? "",
    // Only the Door lock bit has defined local semantics. Dropping unknown
    // bits prevents corrupt saves from changing future client behavior.
    flags: rawFlags & TILE_EXTRA_DOOR_LOCKED,
  };
}

export function createDoorExtra(options = {}) {
  const source = options && typeof options === "object" ? options : {};
  return sanitizeDoorExtra(source, { mainDoor: source.mainDoor === true, foregroundID: source.foregroundID });
}

export function doorDisplayLabel(value = {}, { mainDoor = false } = {}) {
  const door = sanitizeDoorExtra(value, { mainDoor });
  if (door.label !== "") return door.label;
  const colon = door.destination.indexOf(":");
  return colon === -1
    ? door.destination
    : `${door.destination.slice(0, colon)}...`;
}

/** Serialize the shared network TileExtra payload for the audited Door family. */
export function serializeDoorExtra(value = {}, { mainDoor = false } = {}) {
  const door = sanitizeDoorExtra(value, { mainDoor });
  const label = Buffer.from(doorDisplayLabel(door, { mainDoor }), "utf8");
  const data = Buffer.alloc(1 + 2 + label.length + 1);
  data.writeUInt8(TILE_EXTRA_TYPE_DOOR, 0);
  data.writeUInt16LE(label.length, 1);
  label.copy(data, 3);
  data.writeUInt8(door.flags, 3 + label.length);
  return data;
}

export function sanitizeSignExtra(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  return { text: normalizeSignText(source.text ?? source.label ?? "") };
}

export function createSignExtra(options = {}) {
  return sanitizeSignExtra(options);
}

export function serializeSignExtra(value = {}) {
  const sign = sanitizeSignExtra(value);
  const text = Buffer.from(sign.text, "utf8");
  const data = Buffer.alloc(1 + 2 + text.length + 4);
  data.writeUInt8(TILE_EXTRA_TYPE_SIGN, 0);
  data.writeUInt16LE(text.length, 1);
  text.copy(data, 3);
  data.writeInt32LE(-1, 3 + text.length);
  return data;
}

export function sanitizeBulletinExtra(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  const rawPosts = Array.isArray(source.posts) ? source.posts : [];
  const posts = rawPosts
    .filter((post) => post && typeof post === "object")
    .slice(-MAX_BULLETIN_POSTS)
    .map((post) => ({
      author: truncateUTF8(normalizeSignText(post.author || "OfflineScientist"), 24),
      message: normalizeSignText(post.message ?? post.text ?? ""),
    }))
    .filter((post) => post.message !== "");
  return { posts };
}

export function createBulletinExtra(options = {}) {
  return sanitizeBulletinExtra(options);
}

export function serializeBulletinExtra() {
  // The three legacy strings and flags byte are intentionally empty on the
  // network. Local posts live in the JSON save and are rendered in a
  // server-built dialog, avoiding old client-side post encodings.
  return Buffer.from([TILE_EXTRA_TYPE_BULLETIN, 0, 0, 0, 0, 0, 0, 0]);
}

function mannequinRawClothing(value) {
  if (Array.isArray(value)) return value;
  const source = value && typeof value === "object" ? value : {};
  if (Array.isArray(source.clothing)) return source.clothing;
  const clothing = source.clothing && typeof source.clothing === "object"
    ? source.clothing
    : source.outfit && typeof source.outfit === "object"
      ? source.outfit
      : {};
  return CLOTHING_SLOTS.map((slot) => clothing[slot]);
}

function mannequinUint32(value, fallback) {
  return Number.isInteger(value) && value >= 0 && value <= UINT32_MAX
    ? value
    : fallback;
}

function mannequinSlotSupported(foregroundID, bodyPart) {
  return !(
    MANNEQUIN_NO_PANTS_OR_SHOES_ITEM_IDS.has(foregroundID) &&
    (bodyPart === 2 || bodyPart === 3)
  );
}

function mannequinClothingItemID(
  value,
  bodyPart,
  itemLookup,
  foregroundID,
) {
  if (!mannequinSlotSupported(foregroundID, bodyPart)) return 0;
  if (!Number.isInteger(value) || value <= 0 || value > 0xffff) return 0;
  const item = itemLookup?.byID?.get?.(value);
  return item?.id === value &&
      item.type === CLOTHING_ITEM_TYPE &&
      item.bodyPart === bodyPart
    ? value
    : 0;
}

export function mannequinHasSpecialStateTail(value = {}) {
  return mannequinRawClothing(value).some((itemID) =>
    MANNEQUIN_SPECIAL_STATE_ITEM_IDS.has(itemID));
}

export function sanitizeMannequinExtra(
  value = {},
  { itemLookup = null, foregroundID = null } = {},
) {
  const source = value && typeof value === "object" ? value : {};
  const rawClothing = mannequinRawClothing(source);
  const clothing = CLOTHING_SLOTS.map((_, bodyPart) =>
    mannequinClothingItemID(
      rawClothing[bodyPart],
      bodyPart,
      itemLookup,
      foregroundID,
    ));
  const result = {
    label: normalizeSignText(source.label ?? source.text ?? ""),
    flags:
      Number.isInteger(source.flags) && source.flags >= 0 && source.flags <= 0xff
        ? source.flags
        : 0,
    hairColor: mannequinUint32(source.hairColor, 0xffff_ffff),
    clothing,
  };
  if (mannequinHasSpecialStateTail(clothing)) {
    // These are opaque framing words, not locally interpreted powers.
    result.charState = mannequinUint32(source.charState, 0);
    result.charState2 = mannequinUint32(source.charState2, 0);
  }
  return result;
}

export function createMannequinExtra(options = {}, context = {}) {
  return sanitizeMannequinExtra(options, context);
}

export function serializeMannequinExtra(value = {}, options = {}) {
  const mannequin = sanitizeMannequinExtra(value, options);
  const label = Buffer.from(mannequin.label, "utf8");
  const hasSpecialStateTail = mannequinHasSpecialStateTail(mannequin.clothing);
  const data = Buffer.alloc(
    1 + 2 + label.length + 1 + 4 + CLOTHING_SLOTS.length * 2 +
      (hasSpecialStateTail ? 8 : 0),
  );
  let offset = 0;
  data.writeUInt8(TILE_EXTRA_TYPE_MANNEQUIN, offset);
  offset += 1;
  data.writeUInt16LE(label.length, offset);
  offset += 2;
  label.copy(data, offset);
  offset += label.length;
  data.writeUInt8(mannequin.flags, offset);
  offset += 1;
  data.writeUInt32LE(mannequin.hairColor, offset);
  offset += 4;
  for (const itemID of mannequin.clothing) {
    data.writeUInt16LE(itemID, offset);
    offset += 2;
  }
  if (hasSpecialStateTail) {
    data.writeUInt32LE(mannequin.charState, offset);
    offset += 4;
    data.writeUInt32LE(mannequin.charState2, offset);
  }
  return data;
}

function mannequinSlotIndex(slot) {
  if (Number.isInteger(slot)) {
    return slot >= 0 && slot < CLOTHING_SLOTS.length ? slot : -1;
  }
  return typeof slot === "string" ? CLOTHING_SLOTS.indexOf(slot) : -1;
}

/**
 * Return a new mannequin extra with one catalogue-validated clothing slot set.
 * This helper is deliberately pure and never consumes a creative stack.
 */
export function setMannequinSlot(
  value,
  slot,
  itemID,
  { itemLookup = null, foregroundID = null } = {},
) {
  const context = { itemLookup, foregroundID };
  const previous = sanitizeMannequinExtra(value, context);
  const bodyPart = mannequinSlotIndex(slot);
  if (bodyPart < 0) {
    return {
      accepted: false,
      changed: false,
      reason: "invalid-mannequin-slot",
      extra: previous,
    };
  }
  if (!mannequinSlotSupported(foregroundID, bodyPart)) {
    return {
      accepted: false,
      changed: false,
      reason: "unsupported-mannequin-slot",
      extra: previous,
    };
  }
  const validatedItemID = mannequinClothingItemID(
    itemID,
    bodyPart,
    itemLookup,
    foregroundID,
  );
  if (validatedItemID === 0) {
    return {
      accepted: false,
      changed: false,
      reason: "invalid-mannequin-clothing",
      extra: previous,
    };
  }
  const clothing = [...previous.clothing];
  clothing[bodyPart] = validatedItemID;
  const extra = sanitizeMannequinExtra(
    { ...previous, clothing },
    context,
  );
  const changed = previous.clothing[bodyPart] !== validatedItemID;
  return {
    accepted: true,
    changed,
    reason: changed ? "mannequin-slot-set" : "mannequin-slot-unchanged",
    extra,
  };
}

/** Return a new mannequin extra with one slot cleared, without inventory I/O. */
export function clearMannequinSlot(
  value,
  slot,
  { itemLookup = null, foregroundID = null } = {},
) {
  const context = { itemLookup, foregroundID };
  const previous = sanitizeMannequinExtra(value, context);
  const bodyPart = mannequinSlotIndex(slot);
  if (bodyPart < 0) {
    return {
      accepted: false,
      changed: false,
      reason: "invalid-mannequin-slot",
      extra: previous,
    };
  }
  const clothing = [...previous.clothing];
  clothing[bodyPart] = 0;
  const extra = sanitizeMannequinExtra(
    { ...previous, clothing },
    context,
  );
  const changed = previous.clothing[bodyPart] !== 0;
  return {
    accepted: true,
    changed,
    reason: changed ? "mannequin-slot-cleared" : "mannequin-slot-empty",
    extra,
  };
}

function validPositiveInt32(value) {
  return Number.isInteger(value) && value > 0 && value <= INT32_MAX;
}

function validInt32(value) {
  return Number.isInteger(value) && value >= INT32_MIN && value <= INT32_MAX;
}

function sanitizeBoundedInteger(value, minimum, maximum, fallback) {
  if (!Number.isInteger(value)) return fallback;
  return Math.max(minimum, Math.min(maximum, value));
}

function safeNow(nowMs = Date.now()) {
  return Number.isSafeInteger(nowMs) && nowMs >= 0 ? nowMs : Date.now();
}

function sanitizePlacedAtMs(value, nowMs) {
  const current = safeNow(nowMs);
  if (!Number.isSafeInteger(value) || value < 0) return current;
  return Math.min(value, current);
}

function elapsedSeconds(placedAtMs, nowMs = Date.now()) {
  const elapsed = Math.floor((safeNow(nowMs) - placedAtMs) / 1000);
  return Math.max(0, Math.min(UINT32_MAX, elapsed));
}

export function sanitizeSeedExtra(value = {}, { nowMs = Date.now() } = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    kind: "seed",
    placedAtMs: sanitizePlacedAtMs(source.placedAtMs, nowMs),
    fruitCount: sanitizeBoundedInteger(source.fruitCount, 0, 4, 3),
    willSpawnSeed:
      source.willSpawnSeed === true || source.seedDropped === true,
  };
}

export function createSeedExtra(options = {}) {
  return sanitizeSeedExtra(options, { nowMs: options?.nowMs });
}

export function serializeSeedExtra(value = {}, { nowMs = Date.now() } = {}) {
  const seed = sanitizeSeedExtra(value, { nowMs });
  const data = Buffer.alloc(6);
  data.writeUInt8(TILE_EXTRA_TYPE_SEED, 0);
  data.writeUInt32LE(elapsedSeconds(seed.placedAtMs, nowMs), 1);
  data.writeUInt8(seed.fruitCount, 5);
  return data;
}

export function sanitizeProviderExtra(value = {}, { nowMs = Date.now() } = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    kind: "provider",
    placedAtMs: sanitizePlacedAtMs(source.placedAtMs, nowMs),
  };
}

export function createProviderExtra(options = {}) {
  return sanitizeProviderExtra(options, { nowMs: options?.nowMs });
}

export function serializeProviderExtra(value = {}, { nowMs = Date.now() } = {}) {
  const provider = sanitizeProviderExtra(value, { nowMs });
  const data = Buffer.alloc(5);
  data.writeUInt8(TILE_EXTRA_TYPE_PROVIDER, 0);
  data.writeUInt32LE(elapsedSeconds(provider.placedAtMs, nowMs), 1);
  return data;
}

export function sanitizeDisplayBlockExtra(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    displayedItemID:
      Number.isInteger(source.displayedItemID) &&
      source.displayedItemID >= 0 &&
      source.displayedItemID <= 0xffff
        ? source.displayedItemID
        : 0,
  };
}

export function createDisplayBlockExtra(options = {}) {
  return sanitizeDisplayBlockExtra(options);
}

export function serializeDisplayBlockExtra(value = {}) {
  const display = sanitizeDisplayBlockExtra(value);
  const data = Buffer.alloc(5);
  data.writeUInt8(TILE_EXTRA_TYPE_DISPLAY_BLOCK, 0);
  data.writeInt32LE(display.displayedItemID, 1);
  return data;
}

export function sanitizeWorldLockExtra(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  const candidateOwner = source.ownerUserID ?? source.ownerID;
  const ownerUserID = validPositiveInt32(candidateOwner) ? candidateOwner : 1;
  const rawAccess = Array.isArray(source.accessIDs)
    ? source.accessIDs
    : Array.isArray(source.accessList)
      ? source.accessList
      : [];

  const accessIDs = [];
  const seen = new Set();
  let positiveUIDs = 0;
  let hasTempo = false;
  for (const candidate of rawAccess) {
    if (!validInt32(candidate) || candidate === 0 || candidate === ownerUserID) continue;
    if (seen.has(candidate)) continue;

    if (candidate > 0) {
      if (positiveUIDs >= MAX_LOCK_ACCESS_UIDS) continue;
      positiveUIDs += 1;
    } else {
      // Legacy worlds may store one music BPM value as a negative access-list
      // entry. Keep the known 20-200 range without treating it as a user ID.
      if (hasTempo || candidate < -200 || candidate > -20) continue;
      hasTempo = true;
    }

    seen.add(candidate);
    accessIDs.push(candidate);
  }

  const rawSettings = source.settings ?? source.settingsFlags ?? source.flags;
  return {
    settings: Number.isInteger(rawSettings) ? rawSettings & 0xff : 0,
    ownerUserID,
    accessIDs,
    minimumEntryLevel: sanitizeBoundedInteger(
      source.minimumEntryLevel ?? source.minEntryLevel,
      0,
      125,
      0,
    ),
    worldTimer: sanitizeBoundedInteger(source.worldTimer, 0, INT32_MAX, 0),
  };
}

export function createWorldLockExtra(options = {}) {
  return sanitizeWorldLockExtra(options);
}

export function sanitizeXenoniteExtra(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    flags: Number.isInteger(source.flags) ? source.flags & 0xff : 0,
    flags2: Number.isInteger(source.flags2) ? source.flags2 >>> 0 : 0,
  };
}

export function createXenoniteExtra(options = {}) {
  return sanitizeXenoniteExtra(options);
}

export function serializeXenoniteExtra(value = {}) {
  const xenonite = sanitizeXenoniteExtra(value);
  const data = Buffer.alloc(6);
  data.writeUInt8(TILE_EXTRA_TYPE_XENONITE, 0);
  data.writeUInt8(xenonite.flags, 1);
  data.writeUInt32LE(xenonite.flags2, 2);
  return data;
}

/** Serialize the version-27 World Lock TileExtra payload. */
export function serializeWorldLockExtra(value = {}) {
  const lock = sanitizeWorldLockExtra(value);
  const data = Buffer.alloc(18 + lock.accessIDs.length * 4);
  let offset = 0;
  data.writeUInt8(TILE_EXTRA_TYPE_LOCK, offset);
  offset += 1;
  data.writeUInt8(lock.settings, offset);
  offset += 1;
  data.writeInt32LE(lock.ownerUserID, offset);
  offset += 4;
  data.writeUInt32LE(lock.accessIDs.length, offset);
  offset += 4;
  for (const accessID of lock.accessIDs) {
    data.writeInt32LE(accessID, offset);
    offset += 4;
  }
  // Both fields are present for world versions greater than 12, including 27.
  data.writeInt32LE(lock.minimumEntryLevel, offset);
  offset += 4;
  data.writeInt32LE(lock.worldTimer, offset);
  return data;
}

/** Return a known extra payload for an item, or null for a basic tile. */
function itemTypeFrom(options, itemID) {
  if (Number.isInteger(options?.itemType)) return options.itemType;
  return options?.itemLookup?.byID?.get(itemID)?.type ?? null;
}

export function serializeKnownTileExtra(itemID, value = {}, options = {}) {
  if (itemID === CHALLENGE_TIMER_ID) return serializeChallengeTimerExtra(value?.extra ?? value);
  if (CHALLENGE_FLAG_IDS.has(itemID)) return serializeChallengeFlagExtra(value?.extra ?? value);
  if (itemID === GAME_GENERATOR_ID) return serializeGameGeneratorExtra();
  if (GAME_TILE_IDS.has(itemID)) return serializeGameTileExtra(value?.extra ?? value);
  if (SECURITY_CAMERA_IDS.has(itemID)) return serializeCameraExtra();
  if (itemID === VIP_ENTRANCE_ID) return serializeVIPEntranceExtra(value?.extra ?? value);
  if (MAIN_DOOR_ITEM_IDS.has(itemID)) {
    return serializeDoorExtra(value?.door ?? value?.extra ?? value, {
      mainDoor: true,
    });
  }
  if (itemID === SUNGATE_ID || DOOR_ITEM_IDS.has(itemID) || PORTAL_ITEM_IDS.has(itemID)) {
    return serializeDoorExtra(value?.door ?? value?.extra ?? value);
  }
  if (SIGN_ITEM_IDS.has(itemID)) {
    return serializeSignExtra(value?.sign ?? value?.extra ?? value);
  }
  if (BULLETIN_ITEM_IDS.has(itemID)) return serializeBulletinExtra();
  if (MANNEQUIN_ITEM_IDS.has(itemID)) {
    return serializeMannequinExtra(
      value?.mannequin ?? value?.extra ?? value,
      { itemLookup: options?.itemLookup, foregroundID: itemID },
    );
  }
  if (LOCK_ITEM_IDS.has(itemID)) {
    return serializeWorldLockExtra(value?.lock ?? value?.extra ?? value);
  }
  if (itemID === XENONITE_ITEM_ID) {
    return serializeXenoniteExtra(value?.xenonite ?? value?.extra ?? value);
  }
  if (itemID === DISPLAY_BLOCK_ITEM_ID) {
    return serializeDisplayBlockExtra(value?.display ?? value?.extra ?? value);
  }
  if (RANDOM_BLOCK_ITEM_IDS.has(itemID)) {
    return serializeRandomBlockExtra(
      value?.randomBlock ?? value?.extra ?? value,
      itemID,
    );
  }
  if (SPECIAL_WEATHER_EXTRA_ITEM_IDS.has(itemID)) {
    return serializeSpecialWeatherExtra(
      value?.specialWeather ?? value?.extra ?? value,
      itemID,
    );
  }
  if (VENDING_ITEM_IDS.has(itemID)) {
    return serializeVendingExtra(value?.vending ?? value?.extra ?? value);
  }
  if (DISPLAY_SHELF_ITEM_IDS.has(itemID)) {
    return serializeDisplayShelfExtra(value?.displayShelf ?? value?.extra ?? value);
  }
  if (STORAGE_ITEM_IDS.has(itemID)) return serializeStorageExtra();
  if (AUDIO_GEAR_ITEM_IDS.has(itemID)) {
    return serializeAudioGearExtra(value?.audioGear ?? value?.extra ?? value);
  }
  if (PATH_MARKER_ITEM_IDS.has(itemID)) return serializePathMarkerExtra();
  if (DRESSUP_ITEM_IDS.has(itemID)) {
    return serializeDressupExtra(value?.dressup ?? value?.extra ?? value, {
      foregroundID: itemID,
      itemLookup: options?.itemLookup,
    });
  }
  if (itemID === PAINTING_EASEL_ITEM_ID) {
    return serializePaintingEaselExtra(
      value?.paintingEasel ?? value?.extra ?? value,
      { itemLookup: options?.itemLookup },
    );
  }
  if (itemID === SPOTLIGHT_ITEM_ID) return serializeSpotlightExtra();
  if (itemID === COUNTRY_FLAG_ITEM_ID) {
    return serializeCountryFlagExtra(
      value?.countryFlag ?? value?.extra ?? value,
    );
  }
  if (PORTRAIT_IDS.has(itemID)) return serializePortraitExtra(value?.extra ?? value, options);
  if (itemID === HEART_MONITOR_ID) return serializeHeartMonitorExtra(value?.extra ?? value);
  if (itemID === HOWLER_ID) return serializeHowlerExtra();
  if (itemID === SILKWORM_ITEM_ID) return serializeSilkwormExtra(value?.extra ?? value, options);
  if (itemID === FORGE_ITEM_ID) return serializeForgeExtra(value?.extra ?? value, options);
  if (itemID === STORM_CLOUD_ITEM_ID) return serializeStormCloudExtra();
  if (itemID === BUNNY_EGG_ID) return serializeBunnyEggExtra(value?.extra ?? value);
  if (itemID === GIVING_TREE_ITEM_ID) return serializeGivingTreeExtra(value?.extra ?? value, options);
  const dynamic = value?.extra ?? value;
  if (
    itemTypeFrom(options, itemID) === 19 &&
    dynamic?.kind === "seed"
  ) {
    return serializeSeedExtra(dynamic, options);
  }
  if (
    SAFE_PROVIDER_ITEM_IDS.has(itemID) &&
    dynamic?.kind === "provider"
  ) {
    return serializeProviderExtra(dynamic, options);
  }
  return null;
}

/** Normalize persisted extra data according to the foreground item family. */
export function normalizeTileExtra(extra, foregroundID, options = {}) {
  if (foregroundID === CHALLENGE_TIMER_ID) return sanitizeChallengeTimerExtra(extra);
  if (CHALLENGE_FLAG_IDS.has(foregroundID)) return sanitizeChallengeFlagExtra(extra);
  if (foregroundID === GAME_GENERATOR_ID) return sanitizeGameGeneratorExtra(extra);
  if (GAME_TILE_IDS.has(foregroundID)) return sanitizeGameTileExtra(extra);
  if (SECURITY_CAMERA_IDS.has(foregroundID)) return sanitizeCameraExtra(extra);
  if (foregroundID === VIP_ENTRANCE_ID) return sanitizeVIPEntranceExtra(extra);
  if (MAIN_DOOR_ITEM_IDS.has(foregroundID)) {
    return sanitizeDoorExtra(extra, { mainDoor: true });
  }
  if (foregroundID === SUNGATE_ID || DOOR_ITEM_IDS.has(foregroundID) || PORTAL_ITEM_IDS.has(foregroundID)) {
    return sanitizeDoorExtra(extra, { foregroundID });
  }
  if (SIGN_ITEM_IDS.has(foregroundID)) return sanitizeSignExtra(extra);
  if (BULLETIN_ITEM_IDS.has(foregroundID)) {
    return sanitizeBulletinExtra(extra);
  }
  if (MANNEQUIN_ITEM_IDS.has(foregroundID)) {
    return sanitizeMannequinExtra(extra, {
      itemLookup: options?.itemLookup,
      foregroundID,
    });
  }
  if (LOCK_ITEM_IDS.has(foregroundID)) return sanitizeWorldLockExtra(extra);
  if (foregroundID === XENONITE_ITEM_ID) return sanitizeXenoniteExtra(extra);
  if (foregroundID === DISPLAY_BLOCK_ITEM_ID) {
    return sanitizeDisplayBlockExtra(extra);
  }
  if (RANDOM_BLOCK_ITEM_IDS.has(foregroundID)) {
    return sanitizeRandomBlockExtra(extra, foregroundID);
  }
  if (SPECIAL_WEATHER_EXTRA_ITEM_IDS.has(foregroundID)) {
    return sanitizeSpecialWeatherExtra(extra, foregroundID);
  }
  if (VENDING_ITEM_IDS.has(foregroundID)) return sanitizeVendingExtra(extra);
  if (DISPLAY_SHELF_ITEM_IDS.has(foregroundID)) {
    return sanitizeDisplayShelfExtra(extra);
  }
  if (STORAGE_ITEM_IDS.has(foregroundID)) return sanitizeStorageExtra(extra);
  if (AUDIO_GEAR_ITEM_IDS.has(foregroundID)) {
    return sanitizeAudioGearExtra(extra);
  }
  if (PATH_MARKER_ITEM_IDS.has(foregroundID)) {
    return sanitizePathMarkerExtra(extra);
  }
  if (DRESSUP_ITEM_IDS.has(foregroundID)) {
    return sanitizeDressupExtra(extra, {
      foregroundID,
      itemLookup: options?.itemLookup,
    });
  }
  if (foregroundID === PAINTING_EASEL_ITEM_ID) {
    return sanitizePaintingEaselExtra(extra, {
      itemLookup: options?.itemLookup,
    });
  }
  if (foregroundID === SPOTLIGHT_ITEM_ID) return sanitizeSpotlightExtra(extra);
  if (foregroundID === COUNTRY_FLAG_ITEM_ID) {
    return sanitizeCountryFlagExtra(extra);
  }
  if (foregroundID === STORM_CLOUD_ITEM_ID) {
    return sanitizeStormCloudExtra(extra);
  }
  if (PORTRAIT_IDS.has(foregroundID)) return sanitizePortraitExtra(extra, options);
  if (foregroundID === HEART_MONITOR_ID) return sanitizeHeartMonitorExtra(extra);
  if (foregroundID === HOWLER_ID) return sanitizeHowlerExtra(extra);
  if (foregroundID === SILKWORM_ITEM_ID) return sanitizeSilkwormExtra(extra, options);
  if (foregroundID === FORGE_ITEM_ID) return sanitizeForgeExtra(extra);
  if (foregroundID === BUNNY_EGG_ID) return sanitizeBunnyEggExtra(extra);
  if (foregroundID === GIVING_TREE_ITEM_ID) return sanitizeGivingTreeExtra(extra, options);
  if (itemTypeFrom(options, foregroundID) === 19 && extra?.kind === "seed") {
    return sanitizeSeedExtra(extra, options);
  }
  if (
    SAFE_PROVIDER_ITEM_IDS.has(foregroundID) &&
    extra?.kind === "provider"
  ) {
    return sanitizeProviderExtra(extra, options);
  }
  return null;
}

/** Serialize only the TileExtra bytes, without the eight-byte tile prefix. */
export function serializeTileExtra(extra, foregroundID, options = {}) {
  if (foregroundID === CHALLENGE_TIMER_ID) return serializeChallengeTimerExtra(extra);
  if (CHALLENGE_FLAG_IDS.has(foregroundID)) return serializeChallengeFlagExtra(extra);
  if (foregroundID === GAME_GENERATOR_ID) return serializeGameGeneratorExtra(extra);
  if (GAME_TILE_IDS.has(foregroundID)) return serializeGameTileExtra(extra);
  if (SECURITY_CAMERA_IDS.has(foregroundID)) return serializeCameraExtra();
  if (foregroundID === VIP_ENTRANCE_ID) return serializeVIPEntranceExtra(extra);
  if (MAIN_DOOR_ITEM_IDS.has(foregroundID)) {
    return serializeDoorExtra(extra, { mainDoor: true });
  }
  if (foregroundID === SUNGATE_ID || DOOR_ITEM_IDS.has(foregroundID) || PORTAL_ITEM_IDS.has(foregroundID)) {
    return serializeDoorExtra(extra);
  }
  if (SIGN_ITEM_IDS.has(foregroundID)) return serializeSignExtra(extra);
  if (BULLETIN_ITEM_IDS.has(foregroundID)) return serializeBulletinExtra();
  if (MANNEQUIN_ITEM_IDS.has(foregroundID)) {
    return serializeMannequinExtra(extra, {
      itemLookup: options?.itemLookup,
      foregroundID,
    });
  }
  if (LOCK_ITEM_IDS.has(foregroundID)) return serializeWorldLockExtra(extra);
  if (foregroundID === XENONITE_ITEM_ID) return serializeXenoniteExtra(extra);
  if (foregroundID === DISPLAY_BLOCK_ITEM_ID) {
    return serializeDisplayBlockExtra(extra);
  }
  if (RANDOM_BLOCK_ITEM_IDS.has(foregroundID)) {
    return serializeRandomBlockExtra(extra, foregroundID);
  }
  if (SPECIAL_WEATHER_EXTRA_ITEM_IDS.has(foregroundID)) {
    return serializeSpecialWeatherExtra(extra, foregroundID);
  }
  if (VENDING_ITEM_IDS.has(foregroundID)) return serializeVendingExtra(extra);
  if (DISPLAY_SHELF_ITEM_IDS.has(foregroundID)) {
    return serializeDisplayShelfExtra(extra);
  }
  if (STORAGE_ITEM_IDS.has(foregroundID)) return serializeStorageExtra(extra);
  if (AUDIO_GEAR_ITEM_IDS.has(foregroundID)) {
    return serializeAudioGearExtra(extra);
  }
  if (PATH_MARKER_ITEM_IDS.has(foregroundID)) {
    return serializePathMarkerExtra();
  }
  if (DRESSUP_ITEM_IDS.has(foregroundID)) {
    return serializeDressupExtra(extra, {
      foregroundID,
      itemLookup: options?.itemLookup,
    });
  }
  if (foregroundID === PAINTING_EASEL_ITEM_ID) {
    return serializePaintingEaselExtra(extra, {
      itemLookup: options?.itemLookup,
    });
  }
  if (foregroundID === SPOTLIGHT_ITEM_ID) return serializeSpotlightExtra();
  if (foregroundID === COUNTRY_FLAG_ITEM_ID) {
    return serializeCountryFlagExtra(extra);
  }
  if (foregroundID === STORM_CLOUD_ITEM_ID) {
    return serializeStormCloudExtra();
  }
  if (PORTRAIT_IDS.has(foregroundID)) return serializePortraitExtra(extra, options);
  if (foregroundID === HEART_MONITOR_ID) return serializeHeartMonitorExtra(extra);
  if (foregroundID === HOWLER_ID) return serializeHowlerExtra();
  if (foregroundID === SILKWORM_ITEM_ID) return serializeSilkwormExtra(extra, options);
  if (foregroundID === FORGE_ITEM_ID) return serializeForgeExtra(extra, options);
  if (foregroundID === BUNNY_EGG_ID) return serializeBunnyEggExtra(extra);
  if (foregroundID === GIVING_TREE_ITEM_ID) return serializeGivingTreeExtra(extra, options);
  if (itemTypeFrom(options, foregroundID) === 19 && extra?.kind === "seed") {
    return serializeSeedExtra(extra, options);
  }
  if (
    SAFE_PROVIDER_ITEM_IDS.has(foregroundID) &&
    extra?.kind === "provider"
  ) {
    return serializeProviderExtra(extra, options);
  }
  return null;
}

/** Derive the framing flags owned by the TileExtra payload itself. */
export function tileExtraStructuralFlags(extra, foregroundID, options = {}) {
  if (foregroundID === CHALLENGE_TIMER_ID || CHALLENGE_FLAG_IDS.has(foregroundID)) return TILE_FLAG_HAS_EXTRA_DATA;
  if (foregroundID === GAME_GENERATOR_ID) return TILE_FLAG_HAS_EXTRA_DATA;
  if (GAME_TILE_IDS.has(foregroundID)) return TILE_FLAG_HAS_EXTRA_DATA;
  if (SECURITY_CAMERA_IDS.has(foregroundID)) return TILE_FLAG_HAS_EXTRA_DATA;
  if (foregroundID === VIP_ENTRANCE_ID) return TILE_FLAG_HAS_EXTRA_DATA;
  if (
    foregroundID === SUNGATE_ID ||
    MAIN_DOOR_ITEM_IDS.has(foregroundID) ||
    DOOR_ITEM_IDS.has(foregroundID) ||
    PORTAL_ITEM_IDS.has(foregroundID) ||
    SIGN_ITEM_IDS.has(foregroundID) ||
    BULLETIN_ITEM_IDS.has(foregroundID) ||
    MANNEQUIN_ITEM_IDS.has(foregroundID) ||
    LOCK_ITEM_IDS.has(foregroundID) ||
    foregroundID === XENONITE_ITEM_ID ||
    foregroundID === DISPLAY_BLOCK_ITEM_ID ||
    RANDOM_BLOCK_ITEM_IDS.has(foregroundID) ||
    SPECIAL_WEATHER_EXTRA_ITEM_IDS.has(foregroundID) ||
    VENDING_ITEM_IDS.has(foregroundID) ||
    DISPLAY_SHELF_ITEM_IDS.has(foregroundID) ||
    STORAGE_ITEM_IDS.has(foregroundID) ||
    AUDIO_GEAR_ITEM_IDS.has(foregroundID) ||
    PATH_MARKER_ITEM_IDS.has(foregroundID) ||
    DRESSUP_ITEM_IDS.has(foregroundID) ||
    foregroundID === PAINTING_EASEL_ITEM_ID ||
    foregroundID === SPOTLIGHT_ITEM_ID ||
    foregroundID === COUNTRY_FLAG_ITEM_ID ||
    PORTRAIT_IDS.has(foregroundID) ||
    foregroundID === HEART_MONITOR_ID ||
    foregroundID === HOWLER_ID ||
    foregroundID === SILKWORM_ITEM_ID ||
    foregroundID === FORGE_ITEM_ID ||
    foregroundID === STORM_CLOUD_ITEM_ID ||
    foregroundID === GIVING_TREE_ITEM_ID ||
    foregroundID === BUNNY_EGG_ID
  ) {
    return TILE_FLAG_HAS_EXTRA_DATA;
  }
  if (itemTypeFrom(options, foregroundID) === 19 && extra?.kind === "seed") {
    return (
      TILE_FLAG_HAS_EXTRA_DATA |
      TILE_FLAG_IS_SEEDLING |
      (extra.willSpawnSeed === true
        ? TILE_FLAG_WILL_SPAWN_SEEDS_TOO
        : 0)
    );
  }
  if (
    SAFE_PROVIDER_ITEM_IDS.has(foregroundID) &&
    extra?.kind === "provider"
  ) {
    return TILE_FLAG_HAS_EXTRA_DATA;
  }
  return 0;
}

function uint16(value, fallback = 0) {
  return Number.isInteger(value) && value >= 0 && value <= 0xffff
    ? value
    : fallback;
}

/**
 * Serialize one complete v27 tile record for a supported extra-data family.
 * Unsupported foregrounds are emitted as basic tiles with framing bits clear.
 */
export function serializeTileRecord(tile, options = {}) {
  if (!tile || typeof tile !== "object") throw new TypeError("tile must be an object");
  const fg = uint16(tile.fg);
  const bg = uint16(tile.bg);
  let parent = uint16(tile.parent);
  let flags = uint16(tile.flags);
  const extra = serializeKnownTileExtra(fg, tile, options);
  flags &= ~(
    TILE_FLAG_HAS_EXTRA_DATA |
    TILE_FLAG_WILL_SPAWN_SEEDS_TOO |
    TILE_FLAG_IS_SEEDLING
  );
  if (extra) {
    flags |= tileExtraStructuralFlags(tile.extra ?? tile, fg, options);
  }

  // A World Lock protects the world globally; it is never an area-lock child.
  if (WORLD_LOCK_STYLE_ITEM_IDS.has(fg)) {
    parent = 0;
    flags &= ~TILE_FLAG_HAS_PARENT;
  }

  const hasParent = (flags & TILE_FLAG_HAS_PARENT) !== 0;
  const base = Buffer.alloc(8 + (hasParent ? 2 : 0));
  base.writeUInt16LE(fg, 0);
  base.writeUInt16LE(bg, 2);
  base.writeUInt16LE(parent, 4);
  base.writeUInt16LE(flags, 6);
  if (hasParent) base.writeUInt16LE(parent, 8);
  return extra ? Buffer.concat([base, extra]) : base;
}
