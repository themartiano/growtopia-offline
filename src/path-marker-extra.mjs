export const PATH_MARKER_ITEM_IDS = new Set([1684, 1912, 4446, 4482]);
export const PATH_MARKER_ITEM_TYPE = 10;
export const TILE_EXTRA_TYPE_PATH_MARKER = 2;
export const MAX_PATH_MARKER_ID_BYTES = 11;

export function isPathMarkerItem(item) {
  return Boolean(
    item &&
      item.type === PATH_MARKER_ITEM_TYPE &&
      PATH_MARKER_ITEM_IDS.has(item.id),
  );
}

export function normalizePathMarkerID(value) {
  if (typeof value !== "string") return null;
  const source = value.toWellFormed().normalize("NFC");
  if (/[\u0000-\u001f\u007f|\u2028\u2029]/u.test(source)) return null;
  const normalized = source.replace(/`./gu, "").trim().toUpperCase();
  if (
    Buffer.byteLength(normalized, "utf8") > MAX_PATH_MARKER_ID_BYTES ||
    !/^[A-Z0-9]*$/u.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

export function sanitizePathMarkerExtra(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  const id = normalizePathMarkerID(source.id ?? source.destinationID ?? "");
  return { kind: "path-marker", id: id ?? "" };
}

export function createPathMarkerExtra(options = {}) {
  return sanitizePathMarkerExtra(options);
}

export function serializePathMarkerExtra() {
  const data = Buffer.alloc(7);
  data.writeUInt8(TILE_EXTRA_TYPE_PATH_MARKER, 0);
  data.writeUInt16LE(0, 1); // configured ID is deliberately network-hidden
  data.writeInt32LE(-1, 3);
  return data;
}
