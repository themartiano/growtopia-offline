// Exact Mac v5.55 ARM64 map branches for weather-controller TileExtra records.
// The values remain zero until controller-specific dialogs are implemented;
// framing is complete and safe for map placement today.

export const WEATHER_SPECIAL_U32_ITEM_IDS = new Set([
  3694, 4892, 5000, 5654, 5716, 6854,
]);
export const WEATHER_SPECIAL_COMPOSITE_ITEM_IDS = new Set([
  3832, 5958, 6280,
]);
export const WEATHER_INFINITY_ITEM_IDS = new Set([10058]);

export const TILE_EXTRA_TYPE_WEATHER_SPECIAL_U32 = 40;
export const TILE_EXTRA_TYPE_WEATHER_SPECIAL_COMPOSITE = 49;
export const TILE_EXTRA_TYPE_WEATHER_INFINITY = 77;

export const SPECIAL_WEATHER_EXTRA_ITEM_IDS = new Set([
  ...WEATHER_SPECIAL_U32_ITEM_IDS,
  ...WEATHER_SPECIAL_COMPOSITE_ITEM_IDS,
  ...WEATHER_INFINITY_ITEM_IDS,
]);

function u32(value) {
  return Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff
    ? value >>> 0
    : 0;
}

export function sanitizeSpecialWeatherExtra(value = {}, itemID) {
  if (!SPECIAL_WEATHER_EXTRA_ITEM_IDS.has(itemID)) return null;
  const source = value && typeof value === "object" ? value : {};
  if (WEATHER_SPECIAL_COMPOSITE_ITEM_IDS.has(itemID)) {
    return {
      primary: u32(source.primary),
      secondary: u32(source.secondary),
      flags: Number.isInteger(source.flags) ? source.flags & 0xff : 0,
    };
  }
  return { value: u32(source.value) };
}

export function createSpecialWeatherExtra(itemID, options = {}) {
  return sanitizeSpecialWeatherExtra(options, itemID);
}

export function serializeSpecialWeatherExtra(value = {}, itemID) {
  const extra = sanitizeSpecialWeatherExtra(value, itemID);
  if (!extra) return null;
  if (WEATHER_SPECIAL_U32_ITEM_IDS.has(itemID)) {
    const data = Buffer.alloc(5);
    data.writeUInt8(TILE_EXTRA_TYPE_WEATHER_SPECIAL_U32, 0);
    data.writeUInt32LE(extra.value, 1);
    return data;
  }
  if (WEATHER_SPECIAL_COMPOSITE_ITEM_IDS.has(itemID)) {
    const data = Buffer.alloc(10);
    data.writeUInt8(TILE_EXTRA_TYPE_WEATHER_SPECIAL_COMPOSITE, 0);
    data.writeUInt32LE(extra.primary, 1);
    data.writeUInt32LE(extra.secondary, 5);
    data.writeUInt8(extra.flags, 9);
    return data;
  }
  const data = Buffer.alloc(5);
  data.writeUInt8(TILE_EXTRA_TYPE_WEATHER_INFINITY, 0);
  data.writeUInt32LE(extra.value, 1);
  return data;
}

export function isSpecialWeatherExtraItem(item) {
  return Boolean(item && SPECIAL_WEATHER_EXTRA_ITEM_IDS.has(item.id));
}

