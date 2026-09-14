// Pinned GTopia World::ThrowItemToPlayerFromPosition, mode 5 of subtype 19.
// The item travels from the supplied world position to the target avatar.
export function encodeItemRecoveryEffect(itemID, x, y, netID = 1) {
  if (!Number.isInteger(itemID) || itemID < 1 || itemID > 0xffff) throw new Error("Invalid recovery item");
  if (!Number.isInteger(netID) || netID < 1 || netID > 0x7fffffff) throw new Error("Invalid recovery avatar");
  if (![x, y].every(value => typeof value === "number" && Number.isFinite(value) && Number.isFinite(Math.fround(value)))) throw new Error("Invalid recovery position");
  const packet = Buffer.alloc(60);
  packet.writeUInt32LE(4, 0);
  packet[4] = 19;
  packet[7] = 5;
  packet.writeInt32LE(netID, 12);
  packet.writeFloatLE(x, 28);
  packet.writeFloatLE(y, 32);
  packet.writeInt32LE(itemID, 48);
  packet.writeInt32LE(1, 52);
  return packet;
}

// Display deposits use the matching outbound item effect (subtype 19, mode 4).
export function encodeItemDepositEffect(itemID, x, y, netID = 1) {
  const packet = encodeItemRecoveryEffect(itemID, x, y, netID);
  packet[7] = 4;
  return packet;
}
