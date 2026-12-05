export const GEM_ITEM_ID = 112;
// Balances stay within a signed 32-bit range, which every client displays.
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

// OnSetBux arguments: balance, unused int, recycle flag (selects the native
// Recycle label), then a vec3. Client 5.62's handler (0x100837630) reads the
// balance as a 64-bit Variant (type 10) once the protocol is above 226, and
// the other two as signed ints (type 9). These bytes are deliberately
// independent of growtopia.js, which only knows 32-bit integer Variants.
export function encodeGemBalanceVariant(balance, { recycle = false } = {}) {
  if (!isGemBalance(balance)) throw new Error("Invalid local gem balance");
  const event = Buffer.from("OnSetBux", "ascii");
  const payload = Buffer.alloc(1 + 6 + event.length + 10 + 2 * 6 + 14);
  payload[0] = 5;
  payload[1] = 0;
  payload[2] = 2;
  payload.writeUInt32LE(event.length, 3);
  event.copy(payload, 7);
  let offset = 7 + event.length;
  payload[offset++] = 1;
  payload[offset++] = 10;
  payload.writeBigInt64LE(BigInt(balance), offset);
  offset += 8;
  for (const [index, value] of [[2, 0], [3, recycle ? 1 : 0]]) {
    payload[offset++] = index;
    payload[offset++] = 9;
    payload.writeInt32LE(value, offset);
    offset += 4;
  }
  payload[offset] = 4;
  payload[offset + 1] = 4; // VECTOR3: zero-initialized three floats
  return payload;
}
