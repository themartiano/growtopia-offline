// GTPS3 ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e, World.h 13946-13970.
// The exact v5.55 decoder routes mode 3 from packet+12 to packet+8 and uses
// packet+24 as the OnItemEffect scheduling delay. Both item fields contain ID.
export function encodeTradeTransferEffect(itemID, fromAvatarNetID, toAvatarNetID, delayMs) {
  if (!Number.isInteger(itemID) || itemID < 1 || itemID > 0xffff) throw new Error("Invalid trade effect item");
  for (const id of [fromAvatarNetID, toAvatarNetID]) {
    // Mode 3 routes the recipient through a native float before converting it
    // back to an integer. Do not emit an avatar that would change in transit.
    if (!Number.isInteger(id) || id < 1 || id > 0x7fffffff || Math.fround(id) !== id) throw new Error("Invalid trade effect avatar");
  }
  if (fromAvatarNetID === toAvatarNetID) throw new Error("Invalid self trade effect");
  if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > 0x7fffffff) throw new Error("Invalid trade effect delay");
  const packet = Buffer.alloc(60);
  packet.writeUInt32LE(4, 0);
  packet[4] = 19;
  packet[7] = 3;
  packet.writeInt32LE(toAvatarNetID, 8);
  packet.writeInt32LE(fromAvatarNetID, 12);
  packet.writeInt32LE(delayMs, 24);
  packet.writeInt32LE(itemID, 48);
  packet.writeInt32LE(itemID, 52);
  return packet;
}

export function planTradeFeedback(players, offers) {
  if (!Array.isArray(players) || players.length !== 2 || !Array.isArray(offers) || offers.length !== 2
    || offers.some(offer => !(offer instanceof Map) || offer.size > 4)) throw new Error("Invalid trade feedback participants or offers");
  const transfers = [], sounds = [];
  for (const [index, offer] of offers.entries()) {
    for (const [itemID, count] of offer) {
      if (!Number.isInteger(count) || count < 1 || count > 200) throw new Error("Invalid trade feedback quantity");
      const delayMs = (transfers.length + 1) * 450;
      const fromAvatarNetID = players[index]?.avatarNetID, toAvatarNetID = players[1 - index]?.avatarNetID;
      const packet = encodeTradeTransferEffect(itemID, fromAvatarNetID, toAvatarNetID, delayMs);
      transfers.push({ packet, itemID, fromAvatarNetID, toAvatarNetID, delayMs });
      for (const [recipient, player] of players.entries()) {
        if (player.controls?.feedbackSounds !== false) sounds.push({ recipient, avatarNetID: player.avatarNetID, delayMs, file: "audio/change_clothes.wav" });
      }
    }
  }
  // The reference emits one completion click for both participants at 1250ms,
  // positioned on the second participant, independently of offer slot count.
  if (transfers.length) for (const [recipient, player] of players.entries()) {
    if (player.controls?.feedbackSounds !== false) sounds.push({ recipient, avatarNetID: players[1].avatarNetID, delayMs: 1250, file: "audio/keypad_hit.wav" });
  }
  return { transfers, sounds };
}
