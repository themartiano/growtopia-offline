// Decodes the Variant list carried by a game-message tank packet (type 1).
// growtopia.js's Variant.toArray stops at types it doesn't know; the 5.62
// client also uses type 10 (64-bit integer, e.g. the OnSetBux balance).
export const VariantListType = Object.freeze({ FLOAT: 1, STRING: 2, VEC2: 3, VEC3: 4, UINT32: 5, RECT: 8, INT32: 9, INT64: 10 });

const TYPE_NAMES = { 1: "FLOAT_1", 2: "STRING", 3: "FLOAT_2", 4: "FLOAT_3", 5: "UNSIGNED_INT", 8: "RECT", 9: "SIGNED_INT", 10: "INT64" };

export function decodeVariantList(packet, start = 60) {
  const entries = [];
  const count = packet.readUInt8(start);
  let pos = start + 1;
  for (let i = 0; i < count; i++) {
    const index = packet.readUInt8(pos);
    const type = packet.readUInt8(pos + 1);
    pos += 2;
    let value;
    switch (type) {
      case VariantListType.STRING: {
        const length = packet.readUInt32LE(pos);
        value = packet.subarray(pos + 4, pos + 4 + length).toString();
        pos += 4 + length;
        break;
      }
      case VariantListType.UINT32: value = packet.readUInt32LE(pos); pos += 4; break;
      case VariantListType.INT32: value = packet.readInt32LE(pos); pos += 4; break;
      case VariantListType.INT64: value = Number(packet.readBigInt64LE(pos)); pos += 8; break;
      case VariantListType.FLOAT: case VariantListType.VEC2: case VariantListType.VEC3: case VariantListType.RECT: {
        const floats = { 1: 1, 3: 2, 4: 3, 8: 4 }[type];
        value = Array.from({ length: floats }, (_, k) => packet.readFloatLE(pos + 4 * k));
        pos += 4 * floats;
        break;
      }
      default: throw new Error(`Unknown Variant type ${type}`);
    }
    entries.push({ index, type, typeName: TYPE_NAMES[type], value });
  }
  return entries;
}
