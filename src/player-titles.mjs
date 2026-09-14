import { createLocalProfile } from "./player-profile.mjs";
import { activeTemporaryPowers, TEMPORARY_POWER } from "./temporary-effects.mjs";
import { LOCAL_OWNER_USER_ID, worldLockTile } from "./lock-behavior.mjs";
import { ownsLock, hasDirectLockAccess } from "./lock-permissions.mjs";

// v5.55 arm64: OnCountryState -> 0x1009ad868 -> 0x1009c0568.
// Country tokens set flags at avatar+0x344a..0x344f. Grow4Good's token
// is "donor", NOT its resulting "g4g" flag texture name. The name suffix
// " of Legend``" is recognized at 0x1009c09cc and selects the "lg" icon.
export const PLAYER_TITLES = Object.freeze([
  { key: "legendary", label: "of Legend", token: null },
  { key: "maxLevel", label: "Level 125", token: "maxLevel" },
  { key: "doctor", label: "Dr.", token: "doctor" },
  { key: "mentor", label: "Mentor", token: "master" },
  { key: "grow4good", label: "Grow4Good", token: "donor" },
  { key: "contentCreator", label: "Content Creator Badge", token: "ccBadge" },
  { key: "tiktokCreator", label: "TikTok Creator Badge", token: "ttBadge" },
].map(Object.freeze));

export function createTitlePreferences(source = {}) {
  return Object.fromEntries(PLAYER_TITLES.map(({ key }) => [key, source?.[key] === true]));
}

export function isExactTitlePreferences(source) {
  return Boolean(source && typeof source === "object" && !Array.isArray(source) &&
    Object.keys(source).length === PLAYER_TITLES.length &&
    PLAYER_TITLES.every(({ key }) => Object.hasOwn(source, key) && typeof source[key] === "boolean"));
}

export function effectiveTitlePreferences(source, effects, options = {}) {
  const titles = createTitlePreferences(source);
  if (activeTemporaryPowers(effects, options).includes(TEMPORARY_POWER.DOCTOR_REPULSION)) {
    titles.legendary = false;
    titles.doctor = false;
  }
  return titles;
}

export function titledPlayerName(profile, source = {}, { world = null, playerUserID = LOCAL_OWNER_USER_ID } = {}) {
  const { displayName } = createLocalProfile(profile);
  const titles = createTitlePreferences(source);
  const lock = worldLockTile(world)?.tile;
  const color = ownsLock(lock, playerUserID) ? "`2" : hasDirectLockAccess(lock, playerUserID) ? "`^" : "`w";
  return `${titles.doctor ? "`4Dr. " : color}${displayName}${titles.legendary ? " of Legend" : ""}\`\``;
}

export function titledCountryState(country, source = {}) {
  if (typeof country !== "string" || !/^[a-z]{2}$/.test(country)) {
    throw new Error("Invalid avatar country code");
  }
  const titles = createTitlePreferences(source);
  return [country, ...PLAYER_TITLES.filter(({ key, token }) => token && titles[key]).map(({ token }) => token)].join("|");
}

export function buildPlayerTitlesDialog(source = {}, { suppressed = false } = {}) {
  const titles = createTitlePreferences(source);
  return [
    "set_default_color|`o",
    "add_label_with_icon|big|`wTitles``|left|32|",
    "add_textbox|Choose which titles to display. These titles are available in this offline sandbox.|left|",
    ...(suppressed ? ["add_textbox|Doctor Repulsion is temporarily hiding Dr. and Legendary titles. Your selections will return when the effect expires.|left|"] : []),
    ...PLAYER_TITLES.map(({ key, label }) => `add_checkbox|title_${key}|${label}|${titles[key] ? 1 : 0}|`),
    "add_button|titles_clear|Hide all titles|noflags|0|0|",
    "add_button|titles_profile|Back to profile|noflags|0|0|",
    "end_dialog|sandbox_titles|Cancel|Save|",
  ].join("\n");
}

export function applyPlayerTitlesDialog(source, fields = {}) {
  if (fields.buttonClicked === "titles_clear") return { accepted: true, titles: createTitlePreferences() };
  if (fields.buttonClicked !== "Save") return { accepted: false, reason: "not-submitted" };
  const titles = {};
  for (const { key } of PLAYER_TITLES) {
    // Require every checkbox so truncated or foreign dialogs cannot silently
    // clear an existing title. The native dialog serializes unchecked as 0.
    const value = fields[`title_${key}`];
    if (typeof value !== "string" || !/^[01]\|*$/.test(value)) {
      return { accepted: false, reason: "invalid-title-selection" };
    }
    titles[key] = value.startsWith("1");
  }
  return { accepted: true, titles };
}
