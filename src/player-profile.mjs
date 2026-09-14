import { DEFAULT_CHARACTER_PROFILE } from "./wearable-effects.mjs";

export const LOCAL_PROFILE_LEVEL_MIN = 1;
// The pinned desktop client carries the OnSpawn level as a 32-bit integer, but
// 1-125 is the game's meaningful player-level range. Keep the sandbox inside
// that visible range instead of inventing values the surrounding UI and game
// rules were not designed to present.
export const LOCAL_PROFILE_LEVEL_MAX = 125;

export const DEFAULT_LOCAL_PROFILE = Object.freeze({
  displayName: "OfflineScientist",
  level: LOCAL_PROFILE_LEVEL_MAX,
  skinColor: DEFAULT_CHARACTER_PROFILE.skinColor >>> 0,
});

export function normalizeLocalDisplayName(value) {
  if (typeof value !== "string") return null;
  const name = value.trim();
  // Protocol text is pipe/newline delimited and backticks introduce client
  // formatting. A deliberately small ASCII alphabet keeps OnSpawn,
  // OnNameChanged, chat, and dialog text safe without lossy rewriting.
  if (
    !/^(?=.{2,24}$)[A-Za-z0-9](?:[A-Za-z0-9 _.\-]*[A-Za-z0-9])?$/u.test(name)
  ) {
    return null;
  }
  return name;
}

export function normalizeLocalLevel(value) {
  const level = typeof value === "string" && /^\d{1,3}$/u.test(value.trim())
    ? Number(value.trim())
    : value;
  return Number.isInteger(level) &&
      level >= LOCAL_PROFILE_LEVEL_MIN &&
      level <= LOCAL_PROFILE_LEVEL_MAX
    ? level
    : null;
}

export function normalizeLocalSkinColor(value) {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff
      ? value >>> 0
      : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\|+$/u, "");
  if (!/^(?:0[xX][0-9a-fA-F]{1,8}|\d{1,10})$/u.test(text)) return null;
  const color = Number(text);
  return Number.isSafeInteger(color) && color >= 0 && color <= 0xffff_ffff
    ? color >>> 0
    : null;
}

export function createLocalProfile(source = {}) {
  const value = source && typeof source === "object" && !Array.isArray(source)
    ? source
    : {};
  return {
    displayName:
      normalizeLocalDisplayName(value.displayName) ??
      DEFAULT_LOCAL_PROFILE.displayName,
    level: normalizeLocalLevel(value.level) ?? DEFAULT_LOCAL_PROFILE.level,
    skinColor:
      normalizeLocalSkinColor(value.skinColor) ?? DEFAULT_LOCAL_PROFILE.skinColor,
  };
}

export function isExactLocalProfile(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === 3 &&
    Object.hasOwn(value, "displayName") &&
    Object.hasOwn(value, "level") &&
    Object.hasOwn(value, "skinColor") &&
    normalizeLocalDisplayName(value.displayName) === value.displayName &&
    normalizeLocalLevel(value.level) === value.level &&
    normalizeLocalSkinColor(value.skinColor) === value.skinColor,
  );
}

function dialogText(value, maximumCharacters = 96) {
  return String(value ?? "")
    .replace(/[^\x20-\x7e]/gu, "?")
    .replace(/[|`]/gu, " ")
    .slice(0, maximumCharacters);
}

export function buildLocalProfileDialog(source = {}, status = null) {
  const profile = createLocalProfile(source);
  const statusLine = status?.text
    ? `add_textbox|\`${status.kind === "error" ? "4" : "2"}${dialogText(status.text, 160)}\`\`|left|`
    : null;
  return [
    "set_default_color|`o",
    "add_label_with_icon|big|`wLocal Sandbox Profile``|left|32|",
    "add_smalltext|These values are stored only in this offline lab.|",
    statusLine,
    `add_text_input|profile_name|Display name|${profile.displayName}|24|`,
    `add_text_input|profile_level|Level (1-${LOCAL_PROFILE_LEVEL_MAX})|${profile.level}|3|`,
    `add_text_input|profile_skin|Skin RGBA (hex or unsigned integer)|0x${profile.skinColor.toString(16).padStart(8, "0").toUpperCase()}|10|`,
    "add_smalltext|The normal skin-color picker also saves here. Skin-changing wearables can temporarily override this base color.|",
    "add_button|profile_reset|`wReset local profile``|noflags|0|0|",
    "add_button|profile_titles|`wTitles``|noflags|0|0|",
    "add_button|profile_info|`wPlayer Info``|noflags|0|0|",
    "add_button|profile_back_controls|`wBack to sandbox controls``|noflags|0|0|",
    "end_dialog|sandbox_profile|Cancel|Save|",
  ].filter(Boolean).join("\n");
}

export function applyLocalProfileDialog(source, fields = {}) {
  if (fields.buttonClicked !== "Save" && fields.buttonClicked !== "profile_reset") {
    return { accepted: false, changed: false, reason: "not-submitted" };
  }
  if (fields.buttonClicked === "profile_reset") {
    return {
      accepted: true,
      changed:
        JSON.stringify(createLocalProfile(source)) !==
        JSON.stringify(DEFAULT_LOCAL_PROFILE),
      profile: createLocalProfile(DEFAULT_LOCAL_PROFILE),
      reset: true,
    };
  }
  const displayName = normalizeLocalDisplayName(
    String(fields.profile_name ?? "").replace(/\|+$/u, ""),
  );
  const level = normalizeLocalLevel(
    String(fields.profile_level ?? "").replace(/\|+$/u, ""),
  );
  const skinColor = normalizeLocalSkinColor(fields.profile_skin);
  if (displayName === null || level === null || skinColor === null) {
    return {
      accepted: false,
      changed: false,
      reason: "invalid-profile",
    };
  }
  const previous = createLocalProfile(source);
  const profile = { displayName, level, skinColor };
  return {
    accepted: true,
    changed: JSON.stringify(previous) !== JSON.stringify(profile),
    profile,
    reset: false,
  };
}

export function parseSetSkinAction(fields = {}) {
  if (fields?.action !== "setSkin") {
    return { accepted: false, reason: "wrong-action" };
  }
  // v5.55 sends Generic Text: action|setSkin\ncolor|<u32>.
  const color = normalizeLocalSkinColor(fields.color);
  return color === null
    ? { accepted: false, reason: "invalid-color" }
    : { accepted: true, color };
}
