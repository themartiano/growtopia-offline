function dialogText(value, maximum = 96) {
  return String(value ?? "")
    .replace(/[^\x20-\x7e]/gu, "?")
    .replace(/[|\r\n]/gu, " ")
    .slice(0, maximum);
}

export function parseWrenchNetID(value) {
  if (typeof value !== "string" || !/^\d{1,10}\|*$/u.test(value)) return null;
  const netID = Number.parseInt(value, 10);
  return Number.isSafeInteger(netID) && netID >= 1 && netID <= 0x7fff_ffff
    ? netID
    : null;
}

export function buildSandboxPlayerDialog({
  displayName = "OfflineScientist",
  level = 125,
  worldName = "",
  x = 0,
  y = 0,
  favoriteCount = 0,
  pendingLockName = null,
} = {}) {
  const safeLevel = Number.isInteger(level)
    ? Math.max(1, Math.min(125, level))
    : 125;
  const tileX = Number.isFinite(x) ? Math.max(0, Math.floor(x / 32)) : 0;
  const tileY = Number.isFinite(y) ? Math.max(0, Math.floor(y / 32)) : 0;
  const favorites = Number.isInteger(favoriteCount)
    ? Math.max(0, Math.min(20, favoriteCount))
    : 0;
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`w${dialogText(displayName, 24)}\`\` (Level ${safeLevel})|left|32|`,
    `add_textbox|Local world: \`w${dialogText(worldName, 24)}\`\` at tile ${tileX},${tileY}.|left|`,
    `add_smalltext|Creative backpack favorites: ${favorites}/20. This dashboard contains only offline sandbox actions.|`,
    "add_spacer|small|",
    ...(pendingLockName ? [`add_button|acceptlock|\`2Accept Access on ${dialogText(pendingLockName)}|noflags|0|0|`] : []),
    "add_button|dashboard_items|`wCreative Items``|noflags|0|0|",
    "add_button|dashboard_controls|`wSandbox Controls``|noflags|0|0|",
    "add_button|dashboard_profile|`wName, Level, and Skin``|noflags|0|0|",
    "add_button|dashboard_titles|`wTitles``|noflags|0|0|",
    "add_button|open_personlize_profile|Personalize Wrench Menu|noflags|0|0|",
    "add_button|my_worlds|`wMy Worlds``|noflags|0|0|",
    "add_button|preset_worlds|`wPreset Worlds``|noflags|0|0|",
    "add_button|dashboard_info|`wPlayer Info``|noflags|0|0|",
    "add_button|dashboard_favorites|`wFavorited Items``|noflags|0|0|",
    "add_button|dashboard_help|`wSandbox Help``|noflags|0|0|",
    "add_button|dashboard_repair_door|`wRepair Main Door``|noflags|0|0|",
    "add_button|dashboard_respawn|`wRespawn``|noflags|0|0|",
    "add_button|dashboard_exit_world|`wExit World``|noflags|0|0|",
    "add_quick_exit|",
    "end_dialog|sandbox_player_dashboard|Close||",
  ].join("\n");
}

export function buildSandboxHelpDialog() {
  return [
    "set_default_color|`o",
    "add_label_with_icon|big|`wOffline Sandbox Help``|left|32|",
    "add_textbox|Everything in this lab is local. Worlds, backpack items, appearance, controls, favorites, and supported item state persist between runs.|left|",
    "add_label_with_icon|small|`wStart here``|left|18|",
    "add_smalltext|Use Creative Items for a searchable item catalogue. Wrench your own avatar for the sandbox dashboard. The pause menu's Items button also opens the catalogue.|left|",
    "add_label_with_icon|small|`wUseful chat commands``|left|18|",
    "add_smalltext|/items [search]   /item <name or ID> [amount]   /take <name or ID>|left|",
    "add_smalltext|/world <name>   /worlds   /stats   /status   /who   /respawn   /repairdoor   /undo|left|",
    "add_smalltext|/me <action> sends a role-play action to this world.|left|",
    "add_smalltext|/msg <local handle> [message]   /r <reply>   /trade <local handle>   /pull <local handle> or Wrench another player to trade.|left|",
    "add_smalltext|/place <item> <x> <y>   /fill ...   /clear ...   /drop <item> [amount]|left|",
    "add_smalltext|/profile   /controls   /zoom <100-10000 or reset>   /weather <name, ID, list, or reset>|left|",
    "add_smalltext|/events   /event <carnival or winterfest> <start, stop, auto, schedule, or items>|left|",
    "add_smalltext|/help or /sandbox reopens this guide. /resetworld opens a backed-up confirmation before regenerating the current world.|left|",
    "add_label_with_icon|small|`wUseful native sandbox UI``|left|32|",
    "add_smalltext|Wardrobe Save/Load keeps two local outfit presets. Options has persistent local death and respawn animations. Wrench a Spotlight to target yourself, or a Transmutabooth to give one owned clothing item's appearance to another same-slot item.|left|",
    "add_label_with_icon|small|`wSafety and scope``|left|32|",
    "add_smalltext|Local players can chat, message and trade. Online accounts, live online events and the online economy are unavailable. Unsupported item behavior stays offline.|left|",
    "add_spacer|small|",
    "add_button|help_items|`wCreative Items``|noflags|0|0|",
    "add_button|help_controls|`wSandbox Controls``|noflags|0|0|",
    "add_button|help_profile|`wName, Level, and Skin``|noflags|0|0|",
    "add_button|help_dashboard|`wSandbox Dashboard``|noflags|0|0|",
    "add_quick_exit|",
    "end_dialog|sandbox_help|Close||",
  ].join("\n");
}

export function buildOfflineFeatureNotice(
  title = "Online Feature",
  message = "This feature is intentionally unavailable in the offline sandbox.",
) {
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`w${dialogText(title, 64)}\`\`|left|32|`,
    `add_textbox|${dialogText(message, 220)}|left|`,
    "add_smalltext|Nothing was sent to an online service.|",
    "add_spacer|small|",
    "add_button|offline_notice_items|`wOpen Creative Items``|noflags|0|0|",
    "add_button|offline_notice_dashboard|`wOpen Sandbox Dashboard``|noflags|0|0|",
    "add_quick_exit|",
    "end_dialog|offline_feature_notice|Close||",
  ].join("\n");
}
