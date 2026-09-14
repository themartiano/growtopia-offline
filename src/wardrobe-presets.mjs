import {
  CLOTHING_SLOTS,
  clothingSlotForItem,
  createClothingSlots,
} from "./wearable-effects.mjs";

export const WARDROBE_PRESET_KEYS = Object.freeze(["one", "two"]);
export const WARDROBE_PRESET_SLOT_COUNT = CLOTHING_SLOTS.length + 1;
export const WARDROBE_ARTIFACT_SLOT_INDEX = CLOTHING_SLOTS.length;
export const WARDROBE_PRESET_UPDATE_EVENT = "OnWardrobePresetUpdate";

function isWardrobeItemID(value) {
  return Number.isInteger(value) && value >= 0 && value <= 0xffff;
}

export function isWardrobePresetKey(value) {
  return WARDROBE_PRESET_KEYS.includes(value);
}

export function isExactWardrobePreset(value) {
  return Array.isArray(value) &&
    value.length === WARDROBE_PRESET_SLOT_COUNT &&
    value.every(isWardrobeItemID);
}

export function isExactWardrobePresets(value) {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).length === WARDROBE_PRESET_KEYS.length &&
      WARDROBE_PRESET_KEYS.every(
        (key) => Object.hasOwn(value, key) && isExactWardrobePreset(value[key]),
      ),
  );
}

export function createWardrobePresets(source = {}) {
  return Object.fromEntries(
    WARDROBE_PRESET_KEYS.map((key) => [
      key,
      isExactWardrobePreset(source?.[key])
        ? [...source[key]]
        : Array(WARDROBE_PRESET_SLOT_COUNT).fill(0),
    ]),
  );
}

export function wardrobePresetFromClothing(clothing = {}) {
  const slots = createClothingSlots(clothing);
  return [
    ...CLOTHING_SLOTS.map((slot) => slots[slot]),
    // The exact client reserves this final token for the separately managed
    // artifact/ancestral slot. The sandbox does not yet equip that family.
    0,
  ];
}

export function saveCurrentWardrobePreset(presets, key, clothing = {}) {
  if (!isExactWardrobePresets(presets)) {
    throw new Error("Invalid local wardrobe preset state");
  }
  if (!isWardrobePresetKey(key)) {
    throw new Error("Invalid local wardrobe preset key");
  }
  return {
    ...createWardrobePresets(presets),
    [key]: wardrobePresetFromClothing(clothing),
  };
}

export function serializeWardrobePreset(preset) {
  if (!isExactWardrobePreset(preset)) {
    throw new Error("Invalid local wardrobe preset");
  }
  return preset.join("|");
}

export function wardrobePresetUpdateArguments(presets) {
  if (!isExactWardrobePresets(presets)) {
    throw new Error("Invalid local wardrobe preset state");
  }
  return [
    WARDROBE_PRESET_UPDATE_EVENT,
    serializeWardrobePreset(presets.one),
    serializeWardrobePreset(presets.two),
  ];
}

/**
 * Apply one native ten-ID preset without mutating the current clothing.
 *
 * A saved zero explicitly clears its normal clothing slot. A nonzero ID only
 * changes that slot when the item is still owned and its pinned catalogue
 * metadata identifies the matching type-20 body part. Missing, malformed, or
 * wrong-slot nonzero IDs leave the current slot untouched. The tenth
 * artifact/ancestral token remains deliberately inert until its separate
 * equip/appearance protocol is implemented.
 */
export function applyWardrobePreset(
  clothing,
  preset,
  { inventory, itemLookup } = {},
) {
  if (!isExactWardrobePreset(preset)) {
    return {
      accepted: false,
      changed: false,
      clothing: createClothingSlots(clothing),
      appliedSlots: [],
      clearedSlots: [],
      ignoredSlots: [],
      deferredArtifactID: 0,
    };
  }

  const previous = createClothingSlots(clothing);
  const next = createClothingSlots(previous);
  const appliedSlots = [];
  const clearedSlots = [];
  const ignoredSlots = [];

  for (let bodyPart = 0; bodyPart < CLOTHING_SLOTS.length; bodyPart += 1) {
    const slot = CLOTHING_SLOTS[bodyPart];
    const itemID = preset[bodyPart];
    if (itemID === 0) {
      next[slot] = 0;
      clearedSlots.push(slot);
      continue;
    }

    const item = itemLookup?.byID?.get(itemID);
    const amount = inventory instanceof Map ? inventory.get(itemID) : null;
    if (
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      item?.id !== itemID ||
      clothingSlotForItem(item) !== slot
    ) {
      ignoredSlots.push({ slot, itemID });
      continue;
    }

    next[slot] = itemID;
    appliedSlots.push(slot);
  }

  return {
    accepted: true,
    changed: CLOTHING_SLOTS.some((slot) => next[slot] !== previous[slot]),
    clothing: next,
    appliedSlots,
    clearedSlots,
    ignoredSlots,
    deferredArtifactID: preset[WARDROBE_ARTIFACT_SLOT_INDEX],
  };
}
