export const VIP_ENTRANCE_ID = 3798;
export const MAX_VIP_ACCESS_PLAYERS = 26;
export const isVIPEntranceItem = item => item?.id === VIP_ENTRANCE_ID && item.type === 84;
export const validVIPUserID = id => Number.isSafeInteger(id) && id > 0 && id <= 0x7fffffff;

export function sanitizeVIPEntranceExtra(value = {}) {
  const ownerUserID = validVIPUserID(value?.ownerUserID) ? value.ownerUserID : 0;
  const accessIDs = [...new Set((Array.isArray(value?.accessIDs) ? value.accessIDs : [])
    .filter(id => validVIPUserID(id) && id !== ownerUserID))].slice(0, MAX_VIP_ACCESS_PLAYERS);
  return {kind: 'vip-entrance', ownerUserID, accessIDs};
}

// Native extra44: reserved byte, owner u32, count u32, then count user IDs.
export function serializeVIPEntranceExtra(value) {
  const {ownerUserID, accessIDs} = sanitizeVIPEntranceExtra(value);
  const data = Buffer.alloc(10 + accessIDs.length * 4);
  data[0] = 44;
  data.writeUInt32LE(ownerUserID, 2);
  data.writeUInt32LE(accessIDs.length, 6);
  accessIDs.forEach((id,index) => data.writeUInt32LE(id,10+index*4));
  return data;
}

// Native collision6 calls the extra's owner/list/public check, not a covering
// lock access check. World admins/public builders are not VIP members.
export function mayPassVIPEntrance(tile, playerUserID) {
  if (tile?.fg !== VIP_ENTRANCE_ID || !validVIPUserID(playerUserID)) return false;
  const extra = sanitizeVIPEntranceExtra(tile.extra);
  return Boolean(tile.flags & 0x80) || extra.ownerUserID === playerUserID || extra.accessIDs.includes(playerUserID);
}

export const vipEntranceSnapshot = tile => tile?.fg === VIP_ENTRANCE_ID
  ? JSON.stringify({fg: tile.fg, parent: tile.parent, flags: tile.flags, extra: tile.extra}) : null;
