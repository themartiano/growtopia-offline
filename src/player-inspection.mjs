import { localAccountAge } from "./profile-sharing.mjs";
import { CLOTHING_SLOTS, createClothingSlots } from "./wearable-effects.mjs";

function text(value) {
  return String(value ?? "").replace(/[^\x20-\x7e]/gu, "?").replace(/[|`]/gu, " ").slice(0, 96);
}

// Only the server's title formatter supplies formattedName; user text still
// passes through text() before entering native dialog markup.
export function buildOtherPlayerDialog(target, { formattedName = `\`w${text(target.displayName)}\`\``, sharing = target.profileSharing?.load(), home = target.homeWorld?.load().world, nowMs = Date.now(), canPull = false, canKick = false, canBan = false } = {}) {
  return [
    "set_default_color|`o",
    `embed_data|netID|${target.avatarNetID}`,
    "add_popup_name|WrenchMenu|",
    `add_label_with_icon|big|${formattedName} (\`2${target.profile.level}\`\`)|left|18|`,
    "add_spacer|small|",
    ...(sharing?.showAge ? [`add_smalltext|Local account age: ${localAccountAge(target.accountCreatedAt, nowMs)}|left|`] : []),
    ...(sharing?.showHome && home ? [`add_smalltext|Home world: ${text(home)}|left|`, "add_button|visit_home_world|Visit home world|noflags|0|0|"] : []),
    "add_button|friend_add|`wAdd as friend``|noflags|0|0|",
    "add_button|trade|`wTrade``|noflags|0|0|",
    ...(canPull ? ["add_button|Pull|`5Pull``|noflags|0|0|"] : []),
    ...(canKick ? ["add_button|Kick|`4Kick``|noflags|0|0|"] : []),
    ...(canBan ? ["add_button|Ban|`4Ban``|noflags|0|0|"] : []),
    "add_button|sendpm|`wSend Message``|noflags|0|0|",
    "add_button|show_clothes|`wView worn clothes``|noflags|0|0|",
    "add_quick_exit|",
    "end_dialog|popup||Continue|",
  ].join("\n");
}

export function buildWornClothesDialog(target, itemLookup, { formattedName = `\`w${text(target.displayName)}\`\`` } = {}) {
  const clothing = createClothingSlots(target.clothing);
  const equipped = CLOTHING_SLOTS.filter(slot => clothing[slot] > 0);
  return [
    "set_default_color|`o",
    `embed_data|netID|${target.avatarNetID}`,
    `add_label_with_icon|big|${formattedName} - Worn clothes|left|18|`,
    "add_spacer|small|",
    ...equipped.map(slot => `add_label_with_icon|small|${text(itemLookup?.byID?.get(clothing[slot])?.name ?? `Item ${clothing[slot]}`)}|left|${clothing[slot]}|`),
    ...(!equipped.length ? ["add_textbox|No clothes equipped.|left|"] : []),
    "add_button|back|Back|noflags|0|0|",
    "add_quick_exit|",
    "end_dialog|worn_clothes|Close||",
  ].join("\n");
}

export function resolvePlayerInspection(actor, candidates, context) {
  if (!actor.inWorld || !context || context.worldName !== actor.worldName) return null;
  return [...candidates].find(target => target !== actor && target.inWorld &&
    target.worldName === actor.worldName && target.avatarNetID === context.avatarNetID &&
    target.connectionID === context.connectionID) ?? null;
}
