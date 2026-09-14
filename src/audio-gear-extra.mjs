export const AUDIO_GEAR_ITEM_IDS = new Set([4630, 4632]);
export const AUDIO_GEAR_ITEM_TYPE = 99;
export const TILE_EXTRA_TYPE_AUDIO_GEAR = 56;
export const MAX_AUDIO_GEAR_NOTES = 5;
export const MAX_AUDIO_GEAR_NOTE_BYTES = MAX_AUDIO_GEAR_NOTES * 3;
export const MAX_AUDIO_GEAR_RAW_VALUE = 100;

const AUDIO_NOTE_PATTERN = /^(?:[BDEFGPSTVL][A-Ga-g][#b-]){0,5}$/;

export function isAudioGearItem(item) {
  return Boolean(
    item &&
      item.type === AUDIO_GEAR_ITEM_TYPE &&
      AUDIO_GEAR_ITEM_IDS.has(item.id),
  );
}

export function normalizeAudioGearNotes(value) {
  if (typeof value !== "string") return null;
  if (
    Buffer.byteLength(value, "utf8") > MAX_AUDIO_GEAR_NOTE_BYTES ||
    !AUDIO_NOTE_PATTERN.test(value)
  ) {
    return null;
  }
  return value;
}

export function sanitizeAudioGearExtra(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  const notes = normalizeAudioGearNotes(source.notes);
  const volumeRaw = Number.isInteger(source.volumeRaw)
    ? Math.max(0, Math.min(MAX_AUDIO_GEAR_RAW_VALUE, source.volumeRaw))
    : 0;
  return { notes: notes ?? "", volumeRaw };
}

export function createAudioGearExtra(options = {}) {
  return sanitizeAudioGearExtra(options);
}

export function serializeAudioGearExtra(value = {}) {
  const gear = sanitizeAudioGearExtra(value);
  const notes = Buffer.from(gear.notes, "ascii");
  const data = Buffer.alloc(1 + 2 + notes.length + 4);
  data.writeUInt8(TILE_EXTRA_TYPE_AUDIO_GEAR, 0);
  data.writeUInt16LE(notes.length, 1);
  notes.copy(data, 3);
  data.writeUInt32LE(gear.volumeRaw, 3 + notes.length);
  return data;
}
