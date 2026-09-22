export const HEART_MONITOR_ID = 1240;
export const HEART_MONITOR_WORLD_LIMIT = 32;
export const isHeartMonitorItem = item => item?.id === HEART_MONITOR_ID && item.type === 46;

export function sanitizeHeartMonitorExtra(value = {}) {
  const ownerUserID = Number.isInteger(value?.ownerUserID) && value.ownerUserID > 0 && value.ownerUserID <= 0x7fffffff ? value.ownerUserID : 0;
  const displayName = typeof value?.displayName === 'string'
    ? value.displayName.replace(/[\x00-\x1f|]/g, ' ').slice(0, 64) : '';
  return { kind: 'heart-monitor', ownerUserID, displayName: displayName || (ownerUserID ? `Local player ${ownerUserID}` : 'Unlinked') };
}

// Native extra 11: u32 user ID followed by a u16-length UTF-8 display name.
export function serializeHeartMonitorExtra(value) {
  const extra = sanitizeHeartMonitorExtra(value), name = Buffer.from(extra.displayName);
  const data = Buffer.alloc(7 + name.length);
  data[0] = 11;
  data.writeUInt32LE(extra.ownerUserID, 1);
  data.writeUInt16LE(name.length, 5);
  name.copy(data, 7);
  return data;
}

// Presence belongs to connected accounts, never saved tiles. With no live
// presence source (including on restart), serialize the offline state.
export function projectHeartMonitorTile(tile, presence) {
  if (tile?.fg !== HEART_MONITOR_ID) return tile;
  const extra = sanitizeHeartMonitorExtra(tile.extra), player = presence?.get(extra.ownerUserID);
  return { ...tile, flags: (tile.flags & ~0x40) | (player?.online ? 0x40 : 0),
    extra: sanitizeHeartMonitorExtra({ ...extra, displayName: player?.displayName ?? extra.displayName }) };
}
