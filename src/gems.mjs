export const GEM_ITEM_ID = 112;
// OnSetBux consumes a signed 32-bit balance in the exact v5.55 client.
export const MAX_GEM_BALANCE = 0x7fff_ffff;

export function isGemBalance(value) {
  return Number.isInteger(value) && value >= 0 && value <= MAX_GEM_BALANCE;
}

export function creditGems(balance, amount) {
  if (!isGemBalance(balance) || !Number.isInteger(amount) || amount < 1) {
    return { accepted: false, changed: false, reason: "invalid-gem-credit" };
  }
  if (amount > MAX_GEM_BALANCE - balance) {
    return { accepted: false, changed: false, reason: "gem-balance-full" };
  }
  return { accepted: true, changed: true, reason: "gems-credited", balance: balance + amount, credited: amount };
}

// Exact client ARM64 OnSetBux handler 0x1007f5058 reads three signed ints
// (default initializer 0x100b65f28 writes Variant type 9), then a vec3.
// First int is the balance; third int selects the native Recycle label.
// These bytes are deliberately independent of growtopia.js, which encodes
// nonnegative JS numbers as unsigned Variant type 5.
export function encodeGemBalanceVariant(balance, { recycle = false } = {}) {
  if (!isGemBalance(balance)) throw new Error("Invalid local gem balance");
  const event = Buffer.from("OnSetBux", "ascii");
  const payload = Buffer.alloc(1 + 6 + event.length + 3 * 6 + 14);
  payload[0] = 5;
  payload[1] = 0;
  payload[2] = 2;
  payload.writeUInt32LE(event.length, 3);
  event.copy(payload, 7);
  let offset = 7 + event.length;
  for (const [index, value] of [[1, balance], [2, 0], [3, recycle ? 1 : 0]]) {
    payload[offset++] = index;
    payload[offset++] = 9;
    payload.writeInt32LE(value, offset);
    offset += 4;
  }
  payload[offset] = 4;
  payload[offset + 1] = 4; // VECTOR3: zero-initialized three floats
  return payload;
}
