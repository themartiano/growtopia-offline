// Pinned exact-client constructor and codec: docs/magic-egg-evidence.md.
export const BUNNY_EGG_ID = 610;
export const MAGIC_EGG_ID = 611;
export const MAX_PLACED_EGG_COUNT = 2000;
export function isBunnyEggItem(item) { return item?.id === BUNNY_EGG_ID && item.type === 51; }
export function sanitizeBunnyEggExtra(value) {
  return { kind: "bunny-egg", eggCount: Number.isInteger(value?.eggCount) && value.eggCount >= 0 && value.eggCount <= 0xffffffff ? value.eggCount : 0 };
}
export function serializeBunnyEggExtra(value) {
  const data = Buffer.alloc(5);
  data[0] = 15;
  data.writeUInt32LE(sanitizeBunnyEggExtra(value).eggCount, 1);
  return data;
}
