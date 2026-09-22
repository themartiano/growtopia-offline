import { randomUUID } from 'node:crypto';

export const SECURITY_CAMERA_IDS = new Set([1436, 8246, 10258]);
export const SECURITY_CAMERA_WORLD_LIMIT = 8;
// Local retention limit; the live service's retention policy is not documented.
export const MAX_CAMERA_LOG_ENTRIES = 1000;
export const CAMERA_EVENT_TYPES = ['enter', 'exit', 'pickup', 'drop', 'purchase'];
export const CAMERA_SETTING_KEYS = [...CAMERA_EVENT_TYPES, 'hideOwner', 'hideAdmins', 'hideVisitors'];
export const isSecurityCameraItem = item => SECURITY_CAMERA_IDS.has(item?.id) && item.type === 50;
const positive = value => Number.isSafeInteger(value) && value > 0;
export const cameraText = (value, limit = 96) => String(value ?? '').replace(/[\x00-\x1f|`]/g, ' ').slice(0, limit);

export function sanitizeCameraExtra(value = {}) {
  const settings = Object.fromEntries(CAMERA_SETTING_KEYS.map(key => [key,
    typeof value?.settings?.[key] === 'boolean' ? value.settings[key] : CAMERA_EVENT_TYPES.includes(key)]));
  const entries = (Array.isArray(value?.entries) ? value.entries : []).slice(-MAX_CAMERA_LOG_ENTRIES)
    .filter(row => CAMERA_EVENT_TYPES.includes(row?.event) && positive(row.userID) && row.userID <= 0x7fffffff &&
      Number.isSafeInteger(row.atMs) && row.atMs >= 0 && row.atMs <= 8640000000000000 &&
      ['owner', 'admin', 'visitor'].includes(row.role) &&
      (['enter', 'exit'].includes(row.event) || (positive(row.itemID) && row.itemID <= 0xffff && positive(row.count))) &&
      (row.event !== 'purchase' || positive(row.cost)))
    .map(row => ({ event: row.event, userID: row.userID, name: cameraText(row.name, 32), atMs: row.atMs, role: row.role,
      ...(!['enter', 'exit'].includes(row.event) ? { itemID: row.itemID, count: row.count } : {}),
      ...(row.event === 'purchase' ? { cost: row.cost } : {}) }));
  return { kind: 'security-camera', instanceID: /^[a-f0-9-]{36}$/.test(value?.instanceID ?? '') ? value.instanceID : '', settings, entries };
}

export const createCameraExtra = () => sanitizeCameraExtra({ instanceID: randomUUID() });

// Native type50 constructs extra7 with subtype byte8: three u16-length strings
// followed by that byte. Private logs/settings stay in the server-built dialog.
export const serializeCameraExtra = () => Buffer.from([7, 0, 0, 0, 0, 0, 0, 8]);

// Activity arriving while the editor is open must not invalidate its settings.
export function cameraSettingsSnapshot(tile) {
  if (!SECURITY_CAMERA_IDS.has(tile?.fg)) return null;
  const { instanceID, settings } = sanitizeCameraExtra(tile.extra);
  return JSON.stringify({ fg: tile.fg, parent: tile.parent, flags: tile.flags, instanceID, settings });
}
