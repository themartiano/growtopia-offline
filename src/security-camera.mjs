import { worldLockTile } from './lock-behavior.mjs';
import { governingLock, hasDirectLockAccess, ownsLock } from './lock-permissions.mjs';
import { SECURITY_CAMERA_IDS, CAMERA_SETTING_KEYS, MAX_CAMERA_LOG_ENTRIES, sanitizeCameraExtra, cameraText } from './security-camera-extra.mjs';

export function mayReadCamera(world, tile, userID) {
  if (!world || !SECURITY_CAMERA_IDS.has(tile?.fg) || !Number.isSafeInteger(userID) || userID <= 0) return false;
  const lock = governingLock(world, tile);
  return !lock || hasDirectLockAccess(lock, userID);
}

// Mutate only an already-staged world so activity and the item transaction share
// one durable commit. Failed requests never reach this function.
export function recordCameraEvent(world, event, { userID, displayName }, details = {}, nowMs = Date.now()) {
  const lock = worldLockTile(world)?.tile;
  const role = ownsLock(lock, userID) ? 'owner' : hasDirectLockAccess(lock, userID) ? 'admin' : 'visitor';
  const row = { ...details, event, userID, name: displayName, atMs: nowMs, role };
  const validated = sanitizeCameraExtra({ entries: [row] }).entries[0];
  if (!validated) return 0;
  let changed = 0;
  for (const tile of world.tiles) {
    if (!SECURITY_CAMERA_IDS.has(tile.fg)) continue;
    const extra = sanitizeCameraExtra(tile.extra), settings = extra.settings;
    if (!settings[event] || settings[{ owner: 'hideOwner', admin: 'hideAdmins', visitor: 'hideVisitors' }[role]]) continue;
    extra.entries.push(validated);
    extra.entries = extra.entries.slice(-MAX_CAMERA_LOG_ENTRIES);
    tile.extra = extra;
    changed++;
  }
  return changed;
}

const labels = { enter: 'Show people entering', exit: 'Show people exiting', pickup: 'Show item taking', drop: 'Show item dropping', purchase: 'Show vending purchases',
  hideOwner: "Don't show owner", hideAdmins: "Don't show admins", hideVisitors: "Don't show people without access" };
const icons = { enter: 13804, exit: 13806, pickup: 13808, drop: 13810, purchase: 13812 };
export const CAMERA_PAGE_SIZE = 20;

export function buildCameraDialog(world, x, y, { playerUserID = 1, itemLookup = world.itemLookup, page = 0 } = {}) {
  const tile = world.tileAt(x, y);
  if (!SECURITY_CAMERA_IDS.has(tile?.fg)) return null;
  const lines = ['set_default_color|`o', `add_label_with_icon|big|${cameraText(itemLookup.byID.get(tile.fg)?.name)}|left|${tile.fg}|`, `embed_data|tilex|${x}`, `embed_data|tiley|${y}`];
  if (!mayReadCamera(world, tile, playerUserID)) return [...lines, 'add_textbox|You need lock access to read this camera.|left|', 'end_dialog|camera_view||OK|'].join('\n');
  const extra = sanitizeCameraExtra(tile.extra), pages = Math.max(1, Math.ceil(extra.entries.length / CAMERA_PAGE_SIZE));
  page = Math.min(pages - 1, Math.max(0, Number.isInteger(page) ? page : 0));
  for (const key of CAMERA_SETTING_KEYS) lines.push(`add_checkbox|camera_${key}|${labels[key]}|${extra.settings[key] ? 1 : 0}|`);
  lines.push(`add_smalltext|Activity: page ${page + 1}/${pages}, newest first. Times are UTC.|left|`);
  const entries = [...extra.entries].reverse().slice(page * CAMERA_PAGE_SIZE, (page + 1) * CAMERA_PAGE_SIZE);
  if (!entries.length) lines.push('add_smalltext|No recorded activity.|left|');
  for (const row of entries) {
    const when = new Date(row.atMs).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
    const item = cameraText(itemLookup.byID.get(row.itemID)?.name ?? `Item ${row.itemID}`);
    const description = row.event === 'enter' ? 'entered' : row.event === 'exit' ? 'left' : row.event === 'drop' ? `dropped ${row.count} ${item}` : row.event === 'pickup' ? `took ${row.count} ${item}` : `bought ${row.count} ${item} for ${row.cost} World Locks`;
    lines.push(`add_label_with_icon|small|${when}: ${cameraText(row.name)} ${description}|left|${icons[row.event]}|`);
  }
  if (page > 0) lines.push('add_button|camera_newer|Newer|noflags|0|0|');
  if (page + 1 < pages) lines.push('add_button|camera_older|Older|noflags|0|0|');
  lines.push('add_button|camera_refresh|Refresh log|noflags|0|0|', 'add_checkbox|camera_clear|Clear recorded activity|0|', 'end_dialog|camera_edit|Cancel|Save|');
  return lines.join('\n');
}

export function applyCameraSettings(world, x, y, fields, { playerUserID = 1 } = {}) {
  const tile = world.tileAt(x, y), deny = reason => ({ accepted: false, changed: false, reason });
  if (!mayReadCamera(world, tile, playerUserID)) return deny('camera-access-required');
  const button = String(fields.buttonClicked ?? '').replace(/\|+$/, '');
  if (['Cancel', 'Close'].includes(button)) return { accepted: true, changed: false, reason: 'camera-cancelled' };
  if (!['Save', ''].includes(button)) return deny('invalid-camera-action');
  const read = value => /^[01]\|*$/.test(value ?? '') ? Number.parseInt(value, 10) === 1 : null;
  if ([...CAMERA_SETTING_KEYS.map(key => fields[`camera_${key}`]), fields.camera_clear].some(value => read(value) === null)) return deny('invalid-camera-settings');
  const extra = sanitizeCameraExtra(tile.extra);
  extra.settings = Object.fromEntries(CAMERA_SETTING_KEYS.map(key => [key, read(fields[`camera_${key}`])]));
  if (read(fields.camera_clear)) extra.entries = [];
  const changed = JSON.stringify(extra) !== JSON.stringify(tile.extra);
  tile.extra = extra;
  return { accepted: true, changed, reason: 'camera-settings-saved' };
}
