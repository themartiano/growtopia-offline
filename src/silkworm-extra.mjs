// Native codec and timer evidence: docs/silkworm-evidence.md.
export const SILKWORM_ITEM_ID = 3316;
export const TILE_EXTRA_TYPE_SILKWORM = 31;
export const SILKWORM_DAY_SECONDS = 86_400;
export const SILKWORM_INITIAL_SUPPLY_SECONDS = 21_600;
export const SILKWORM_DEAD_FLAG = 1;
export const isSilkwormItem = item => item?.id === SILKWORM_ITEM_ID && item.type === 72;

const u32 = (value, fallback = 0) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff ? value : fallback;
const byte = value => Number.isInteger(value) && value >= 0 && value <= 0xff ? value : 0;
const timestamp = value => Number.isSafeInteger(value) && value >= 0;
const addSeconds = (value, elapsed) => Math.min(0xffffffff, value + elapsed);

export function sanitizeSilkwormExtra(value, { nowMs = Date.now() } = {}) {
  const source = value && typeof value === 'object' ? value : {};
  // Bound UTF-8 bytes, remove dialog controls, and retain whole code points.
  let name = '';
  for (const char of String(source.name ?? 'Silkworm').replace(/[|`\x00-\x1f\x7f]/g, '')) {
    if (Buffer.byteLength(name + char) > 64) break;
    name += char;
  }
  return {
    kind: 'silkworm', supercharged: source.supercharged === true, name: name.trim() || 'Silkworm', flags: byte(source.flags),
    ageSeconds: u32(source.ageSeconds), silkSeconds: u32(source.silkSeconds),
    activitySeconds: u32(source.activitySeconds), activity: byte(source.activity),
    foodSeconds: u32(source.foodSeconds, SILKWORM_INITIAL_SUPPLY_SECONDS),
    waterSeconds: u32(source.waterSeconds, SILKWORM_INITIAL_SUPPLY_SECONDS),
    // Packed native color, not a CSS integer. Default thread color is grey.
    color: u32(source.color, 0x808080ff), sickSeconds: u32(source.sickSeconds),
    updatedAtMs: timestamp(source.updatedAtMs) ? source.updatedAtMs : timestamp(nowMs) ? nowMs : 0,
  };
}

// Project the original client's whole-second timer, without mutating a save.
// This models native presentation. Server harvest eligibility must also enforce
// the documented 48-hour maturity rule; the client projection alone is not a
// sufficient authority for granting items (see the neglected-young-worm case).
export function projectSilkwormExtra(value, { nowMs = Date.now() } = {}) {
  const extra = sanitizeSilkwormExtra(value, { nowMs });
  const elapsed = timestamp(nowMs) ? Math.max(0, Math.floor((nowMs - extra.updatedAtMs) / 1000)) : 0;
  if (!elapsed) return extra;
  const wasDead = Boolean(extra.flags & SILKWORM_DEAD_FLAG);
  const previousAge = extra.ageSeconds;
  const deprived = Math.max(0, elapsed - Math.min(extra.foodSeconds, extra.waterSeconds));
  extra.foodSeconds = Math.max(0, extra.foodSeconds - elapsed);
  extra.waterSeconds = Math.max(0, extra.waterSeconds - elapsed);
  if (extra.sickSeconds) extra.sickSeconds = addSeconds(extra.sickSeconds, elapsed);
  else if (deprived) {
    extra.sickSeconds = Math.min(0xffffffff, deprived);
    // The native timer credits the healthy portion of this interval here,
    // even for young worms; later reward logic must not mistake it for maturity.
    extra.silkSeconds = addSeconds(extra.silkSeconds, elapsed - deprived);
  }
  if (extra.sickSeconds > SILKWORM_DAY_SECONDS) extra.flags |= SILKWORM_DEAD_FLAG;
  extra.activitySeconds = Math.max(0, extra.activitySeconds - elapsed);
  if (!extra.activitySeconds || wasDead) extra.activity = 0;
  if (!wasDead) {
    extra.ageSeconds = addSeconds(extra.ageSeconds, elapsed);
    if (extra.ageSeconds > 20 * SILKWORM_DAY_SECONDS) extra.flags |= SILKWORM_DEAD_FLAG;
    if (!extra.sickSeconds && extra.ageSeconds >= SILKWORM_DAY_SECONDS) {
      const productive = previousAge >= SILKWORM_DAY_SECONDS ? elapsed : extra.ageSeconds - SILKWORM_DAY_SECONDS;
      extra.silkSeconds = Math.min(SILKWORM_DAY_SECONDS, extra.silkSeconds + productive);
    }
  }
  // Keep subsecond time so frequent serialization cannot slow down aging.
  extra.updatedAtMs += elapsed * 1000;
  return extra;
}

export function serializeSilkwormExtra(value, options = {}) {
  const extra = projectSilkwormExtra(value, options);
  const name = Buffer.from(extra.name, 'utf8');
  const data = Buffer.alloc(33 + name.length);
  data[0] = TILE_EXTRA_TYPE_SILKWORM;
  data[1] = extra.flags;
  data.writeUInt16LE(name.length, 2);
  name.copy(data, 4);
  let offset = 4 + name.length;
  for (const field of ['ageSeconds', 'silkSeconds', 'activitySeconds']) {
    data.writeUInt32LE(extra[field], offset); offset += 4;
  }
  data[offset++] = extra.activity;
  for (const field of ['foodSeconds', 'waterSeconds', 'color', 'sickSeconds']) {
    data.writeUInt32LE(extra[field], offset); offset += 4;
  }
  return data;
}

export function silkwormHarvestReady(value, options = {}) {
  const extra = projectSilkwormExtra(value, options);
  return !(extra.flags & SILKWORM_DEAD_FLAG) && extra.sickSeconds === 0 &&
    extra.ageSeconds >= 2 * SILKWORM_DAY_SECONDS && extra.silkSeconds >= SILKWORM_DAY_SECONDS;
}
