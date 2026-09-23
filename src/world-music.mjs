import { sanitizeWorldLockExtra } from "./tile-extra.mjs";

// Native discriminator-3 flags and signed access-list tempo; see docs/world-music.md.
export const MUSIC_DISABLED = 0x10;
export const MUSIC_HIDDEN = 0x20;
export const DEFAULT_MUSIC_BPM = 100;
export const MIN_MUSIC_BPM = 20;
export const MAX_MUSIC_BPM = 200;

export function worldMusicSettings(extra) {
  const lock = sanitizeWorldLockExtra(extra);
  return {
    bpm: -(lock.accessIDs.find(id => id < 0) ?? -DEFAULT_MUSIC_BPM),
    disabled: Boolean(lock.settings & MUSIC_DISABLED),
    hidden: Boolean(lock.settings & MUSIC_HIDDEN),
  };
}

export function worldMusicDialogLines(extra) {
  const music = worldMusicSettings(extra);
  return [
    `add_text_input|tempo|Music BPM (20-200)|${music.bpm}|3|`,
    `add_checkbox|checkbox_disable_music|Disable Custom Music Blocks|${Number(music.disabled)}|`,
    `add_checkbox|checkbox_disable_music_render|Make Custom Music Blocks invisible|${Number(music.hidden)}|`,
  ];
}

// Validate every supplied field before changing any state. Omitted fields keep
// their current values, including legacy clients submitting access-only edits.
export function planWorldMusicSettings(extra, fields) {
  const next = sanitizeWorldLockExtra(extra);
  const previous = JSON.stringify(next);
  if (Object.hasOwn(fields, "tempo")) {
    const raw = String(fields.tempo);
    if (!/^\d{1,3}\|*$/.test(raw)) return null;
    const bpm = Number.parseInt(raw, 10);
    if (bpm < MIN_MUSIC_BPM || bpm > MAX_MUSIC_BPM) return null;
    if (bpm !== worldMusicSettings(next).bpm) {
      next.accessIDs = [...next.accessIDs.filter(id => id > 0), -bpm];
    }
  }
  for (const [field, bit] of [["checkbox_disable_music", MUSIC_DISABLED], ["checkbox_disable_music_render", MUSIC_HIDDEN]]) {
    if (!Object.hasOwn(fields, field)) continue;
    if (!/^[01]\|*$/.test(String(fields[field]))) return null;
    next.settings = String(fields[field])[0] === "1" ? next.settings | bit : next.settings & ~bit;
  }
  return { extra: next, changed: JSON.stringify(next) !== previous };
}
