export const SUNGATE_ID = 976;
export const OBELISK_ID = 974;
export const OBELISK_DURATION_MS = 15_000;

export function obeliskAnimationPacket(x, y) {
  const packet = Buffer.alloc(60);
  packet.writeUInt32LE(4); packet[4] = 8;
  packet.writeInt32LE(-1, 8); // no avatar: replay the effect without a player's punch
  packet.writeInt32LE(x, 48); packet.writeInt32LE(y, 52);
  return packet; // zero damage; expiry is independently enforced by the server
}

export function expireObelisks(world, timers, nowMs = Date.now()) {
  const expired = [];
  for (const [index, until] of timers) {
    if (world.tiles[index]?.fg !== OBELISK_ID) timers.delete(index);
    else if (until < nowMs) { timers.delete(index); expired.push(index); }
  }
  return expired;
}

// Timers belong to the occupied world, not the player, and are never saved.
// Native type-8 hits start the catalogue animation only while it is idle.
export function activateObelisk(world, timers, x, y, nowMs = Date.now()) {
  if (world?.tileAt(x, y)?.fg !== OBELISK_ID) return false;
  const index = x + y * world.width;
  if ((timers.get(index) ?? -Infinity) >= nowMs) return false;
  timers.set(index, nowMs + OBELISK_DURATION_MS);
  return true;
}

export function activeObeliskCount(world, timers, nowMs = Date.now()) {
  let count = 0;
  for (const [index, until] of timers ?? []) {
    if (world.tiles[index]?.fg === OBELISK_ID && until > nowMs) count++;
  }
  return count;
}

export function sungateEntry(world, timers, x, y, player, nowMs = Date.now()) {
  if (world?.tileAt(x, y)?.fg !== SUNGATE_ID) return { accepted: false, reason: 'not-a-sungate' };
  // Native portals send subtype 7 on contact. Packet coordinates alone are
  // not proof that the player is touching the source.
  if (!Number.isFinite(player?.x) || !Number.isFinite(player?.y) ||
      player.x + 20 <= x * 32 || player.x >= (x + 1) * 32 ||
      player.y + 30 <= y * 32 || player.y >= (y + 1) * 32) {
    return { accepted: false, reason: 'sungate-too-far' };
  }
  return activeObeliskCount(world, timers, nowMs) >= 7
    ? { accepted: true }
    : { accepted: false, reason: 'sungate-uncharged' };
}
