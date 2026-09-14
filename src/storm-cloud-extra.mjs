// Exact Mac v5.55 ARM64 evidence (slice SHA-256
// 8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21):
// - item type 126 enters the constructor at 0x100aa3ae4 and selects
//   TileExtra discriminator 72;
// - that constructor clears the u32 at object offset 0x124 and initializes
//   the following u64 at 0x128 to one (the literal at 0x10123a738);
// - discriminator 72 enters the network codec at 0x100aa14c8 and writes those
//   three little-endian u32 words in order.
// The exact constructor-default v27 payload is therefore the discriminator
// followed by 0, 1, and 0. The stock description advertises no Wrench editor,
// so the local server keeps this record immutable and does not invent runtime
// shock timing or a state mutation protocol.
export const STORM_CLOUD_ITEM_ID = 7202;
export const STORM_CLOUD_ITEM_TYPE = 126;
export const TILE_EXTRA_TYPE_STORM_CLOUD = 72;

export function isStormCloudItem(item) {
  return Boolean(
    item?.id === STORM_CLOUD_ITEM_ID && item?.type === STORM_CLOUD_ITEM_TYPE,
  );
}

export function sanitizeStormCloudExtra() {
  return { kind: "storm-cloud" };
}

export function createStormCloudExtra() {
  return sanitizeStormCloudExtra();
}

export function serializeStormCloudExtra() {
  const data = Buffer.alloc(13);
  data.writeUInt8(TILE_EXTRA_TYPE_STORM_CLOUD, 0);
  data.writeUInt32LE(0, 1);
  data.writeUInt32LE(1, 5);
  data.writeUInt32LE(0, 9);
  return data;
}
