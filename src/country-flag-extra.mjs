// Exact Mac v5.55 ARM64 evidence (slice SHA-256
// 8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21):
// - item type 74 enters the constructor at 0x100aa3d24, selects TileExtra
//   discriminator 33, and assigns the literal country code "us";
// - discriminator 33 enters the network codec at 0x100aa0c04, requires
//   foreground item 0x0d42 (3394), then calls the shared u16-length string
//   codec at 0x100b64314 on the country field.
// The complete v27 payload is therefore discriminator + u16LE byte length +
// the lower-case ASCII country code.
export const COUNTRY_FLAG_ITEM_ID = 3394;
export const COUNTRY_FLAG_ITEM_TYPE = 74;
export const TILE_EXTRA_TYPE_COUNTRY_FLAG = 33;
export const DEFAULT_COUNTRY_FLAG_CODE = "us";

export function isCountryFlagItem(item) {
  return Boolean(
    item?.id === COUNTRY_FLAG_ITEM_ID &&
      item?.type === COUNTRY_FLAG_ITEM_TYPE,
  );
}

export function normalizeCountryFlagCode(value) {
  if (typeof value !== "string") return null;
  const code = value.trim().toLowerCase();
  return /^[a-z]{2}$/u.test(code) ? code : null;
}

export function sanitizeCountryFlagExtra(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    country:
      normalizeCountryFlagCode(source.country ?? source.countryCode) ??
      DEFAULT_COUNTRY_FLAG_CODE,
  };
}

export function createCountryFlagExtra(options = {}) {
  return sanitizeCountryFlagExtra(options);
}

export function serializeCountryFlagExtra(value = {}) {
  const country = Buffer.from(sanitizeCountryFlagExtra(value).country, "ascii");
  const data = Buffer.alloc(1 + 2 + country.length);
  data.writeUInt8(TILE_EXTRA_TYPE_COUNTRY_FLAG, 0);
  data.writeUInt16LE(country.length, 1);
  country.copy(data, 3);
  return data;
}
