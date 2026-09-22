import { localAccountAge } from "./profile-sharing.mjs";
import { playerXPText } from "./player-xp.mjs";
import { activityHours } from "./player-activity.mjs";
import { isGemBalance } from "./gems.mjs";
import { FIRES_PER_BOX, isFireCount } from "./firefighting-progress.mjs";
import { createLocalProfile } from "./player-profile.mjs";
import { createTitlePreferences, effectiveTitlePreferences, PLAYER_TITLES } from "./player-titles.mjs";
import { pruneTemporaryEffects } from "./temporary-effects.mjs";
import { CLOTHING_SLOTS, createClothingSlots } from "./wearable-effects.mjs";

export const EFFECT_LABELS = Object.freeze({
  blueSkin: "Blue skin",
  highJump: "High jump",
  speedy: "Speed",
  punchDamage: "Punch damage",
  spikeJuiceImmunity: "Heat and Death Spike immunity",
  doctorRepulsion: "Doctor Repulsion",
  lucky: "Lucky!",
  doubleBlockGems: "10% chance of double block gems",
});

function text(value, limit = 120) {
  return String(value ?? "").replace(/[^\x20-\x7e]/g, "?").replace(/[|`]/g, " ").slice(0, limit);
}

export function remainingEffectTime(expiresAt, nowMs) {
  let seconds = Math.max(0, Math.ceil((expiresAt - nowMs) / 1000));
  if (!Number.isSafeInteger(seconds)) return "Unknown";
  const hours = Math.floor(seconds / 3600);
  seconds %= 3600;
  const minutes = Math.floor(seconds / 60);
  seconds %= 60;
  return [hours ? `${hours}h` : "", minutes ? `${minutes}m` : "", `${seconds}s`].filter(Boolean).join(" ");
}

export function buildPlayerInfoDialog({
  profile: sourceProfile = {}, inventory = new Map(), clothing: sourceClothing = {},
  titles: sourceTitles = {}, temporaryEffects = new Map(), gems = 0,
  firesExtinguished = 0, worldName = "", itemLookup = null,
  effectiveTemporaryPowers = null, activity = null, accountCreatedAt = null,
  progression = null,
} = {}, { nowMs = Date.now() } = {}) {
  const profile = createLocalProfile(sourceProfile);
  const clothing = createClothingSlots(sourceClothing);
  const titles = createTitlePreferences(sourceTitles);
  const effectiveTitles = effectiveTitlePreferences(titles, temporaryEffects, { nowMs });
  const effects = [...pruneTemporaryEffects(temporaryEffects, { nowMs }).effects.values()]
    .sort((left, right) => left.expiresAt - right.expiresAt || left.itemID - right.itemID);
  const selected = PLAYER_TITLES.filter(({ key }) => titles[key]);
  const hidden = selected.filter(({ key }) => !effectiveTitles[key]);
  const equipped = CLOTHING_SLOTS.filter((slot) => clothing[slot] > 0);
  const itemName = (id) => text(itemLookup?.byID?.get(id)?.name ?? `Item ${id}`, 80);
  const nextBox = isFireCount(firesExtinguished) ? FIRES_PER_BOX - firesExtinguished % FIRES_PER_BOX : null;
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`w${profile.displayName} - Player Info\`\`|left|32|`,
    `add_smalltext|Level: ${profile.level} - World: ${text(worldName, 24)}|left|`,
    `add_smalltext|${playerXPText(progression)}|left|`,
    ...(activity ? [`add_smalltext|Tracked playtime: ${activityHours(activity.totalMs)} hours|left|`,
      `add_smalltext|Tracking since: ${new Date(activity.trackingSince).toISOString().slice(0,10)} (UTC)|left|`] : []),
    `add_smalltext|Local account age: ${localAccountAge(accountCreatedAt, nowMs)}|left|`,
    `add_smalltext|Gems: ${isGemBalance(gems) ? gems : "Unavailable"}|left|`,
    `add_smalltext|Backpack: ${inventory instanceof Map ? inventory.size : 0} item types|left|`,
    `add_smalltext|Base skin RGBA: 0x${profile.skinColor.toString(16).padStart(8, "0").toUpperCase()}|left|`,
    `add_smalltext|Fires extinguished: ${isFireCount(firesExtinguished) ? firesExtinguished : "Unavailable"}${nextBox === null ? "" : ` - ${nextBox} until the next Highly Combustible Box`}|left|`,
    "add_spacer|small|",
    "add_label|small|`wSelected titles``|left|",
    `add_textbox|${selected.length ? selected.map(({ label }) => label).join(", ") : "None"}|left|`,
    ...(hidden.length ? [`add_smalltext|Temporarily hidden: ${hidden.map(({ label }) => label).join(", ")} (Doctor Repulsion)|left|`] : []),
    "add_label|small|`wEquipped items``|left|",
    ...(equipped.length ? equipped.map((slot) => `add_label_with_icon|small|${slot[0].toUpperCase() + slot.slice(1)}: ${itemName(clothing[slot])}|left|${clothing[slot]}|`) : ["add_smalltext|None|left|"]),
    "add_label|small|`wActive timed effects``|left|",
    ...(effects.length ? effects.map((effect) => {
      const blocked = effect.power !== "doctorRepulsion" && Array.isArray(effectiveTemporaryPowers) && !effectiveTemporaryPowers.includes(effect.power);
      return `add_label_with_icon|small|${text(EFFECT_LABELS[effect.power] ?? effect.power)} - ${itemName(effect.itemID)} - ${remainingEffectTime(effect.expiresAt, nowMs)} remaining${blocked ? " (blocked in this world)" : ""}|left|${effect.itemID}|`;
    }) : ["add_smalltext|None|left|"]),
    "add_smalltext|Remaining times update when you open or refresh this page.|left|",
    "add_button|info_refresh|Refresh|noflags|0|0|",
    "add_button|info_profile|Edit profile|noflags|0|0|",
    "add_button|info_titles|Titles|noflags|0|0|",
    "add_button|info_dashboard|Back|noflags|0|0|",
    "add_quick_exit|",
    "end_dialog|sandbox_player_info|Close||",
  ].join("\n");
}
