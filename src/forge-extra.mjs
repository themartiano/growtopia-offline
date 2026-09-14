// Exact ARM64 slice SHA256 8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21:
// catalogue type 66 -> constructor 0x100aa3c40 -> discriminator 27;
// 0x100aa4194 initializes temperature (object +0x5c) to zero.
// Codec table entry 27 -> 0x100aa01f8 writes that u32, then advances four bytes.
// Timer 0x100aa3818/0x100aa38a0 subtracts elapsed whole seconds, saturating at zero.
export const FORGE_ITEM_ID = 3194;
export const TILE_EXTRA_TYPE_FORGE = 27;
export const isForgeItem = item => item?.id === FORGE_ITEM_ID && item.type === 66;
export function sanitizeForgeExtra(value = {}) {
  const valid = Number.isInteger(value?.temperature) && value.temperature >= 0 && value.temperature <= 0xffffffff
    && Number.isSafeInteger(value?.updatedAtMs) && value.updatedAtMs >= 0;
  return { kind: "forge", temperature: valid ? value.temperature : 0, updatedAtMs: valid ? value.updatedAtMs : 0 };
}
export function forgeTemperature(extra, nowMs = Date.now()) {
  const state = sanitizeForgeExtra(extra);
  const elapsed = Math.max(0, Math.floor((nowMs - state.updatedAtMs) / 1000));
  return Math.max(0, state.temperature - elapsed);
}
export function serializeForgeExtra(extra, {nowMs = Date.now()} = {}) {
  const data = Buffer.alloc(5);
  data[0] = TILE_EXTRA_TYPE_FORGE;
  data.writeUInt32LE(forgeTemperature(extra, nowMs), 1);
  return data;
}
