import { DEFAULT_CHARACTER_PROFILE } from "./wearable-effects.mjs";
import { DEFAULT_WEATHER_ID, WEATHER_NAMES } from "./weather.mjs";

export const DEFAULT_CREATIVE_CONTROLS = Object.freeze({
  accountTier: 0,
  cameraZoom: 10_000,
  lockCameraZoom: true,
  speed: DEFAULT_CHARACTER_PROFILE.speed,
  acceleration: DEFAULT_CHARACTER_PROFILE.acceleration,
  gravity: DEFAULT_CHARACTER_PROFILE.gravity,
  punchPower: DEFAULT_CHARACTER_PROFILE.punchPower,
  buildRange: DEFAULT_CHARACTER_PROFILE.buildRange,
  punchRange: DEFAULT_CHARACTER_PROFILE.punchRange,
  instantBreak: false,
  adminMode: false,
  feedbackSounds: true,
  developerState: false,
});

const CONTROL_LIMITS = Object.freeze({
  cameraZoom: Object.freeze([100, 10_000]),
  speed: Object.freeze([100, 3_000]),
  acceleration: Object.freeze([25, 1_500]),
  gravity: Object.freeze([100, 2_000]),
  punchPower: Object.freeze([0, 2_000]),
  buildRange: Object.freeze([0x80, 0xff]),
  punchRange: Object.freeze([0x80, 0xff]),
});

function finiteWithin(value, fallback, [minimum, maximum]) {
  const number = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(number)) return fallback;
  return Math.max(minimum, Math.min(maximum, number));
}

function bool(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

export function createCreativeControls(source = {}) {
  const value = source && typeof source === "object" ? source : {};
  return {
    accountTier: [0, 1, 2].includes(value.accountTier) ? value.accountTier : 0,
    cameraZoom: finiteWithin(
      value.cameraZoom,
      DEFAULT_CREATIVE_CONTROLS.cameraZoom,
      CONTROL_LIMITS.cameraZoom,
    ),
    lockCameraZoom: bool(
      value.lockCameraZoom,
      DEFAULT_CREATIVE_CONTROLS.lockCameraZoom,
    ),
    speed: finiteWithin(
      value.speed,
      DEFAULT_CREATIVE_CONTROLS.speed,
      CONTROL_LIMITS.speed,
    ),
    acceleration: finiteWithin(
      value.acceleration,
      DEFAULT_CREATIVE_CONTROLS.acceleration,
      CONTROL_LIMITS.acceleration,
    ),
    gravity: finiteWithin(
      value.gravity,
      DEFAULT_CREATIVE_CONTROLS.gravity,
      CONTROL_LIMITS.gravity,
    ),
    punchPower: finiteWithin(
      value.punchPower,
      DEFAULT_CREATIVE_CONTROLS.punchPower,
      CONTROL_LIMITS.punchPower,
    ),
    buildRange: Math.trunc(
      finiteWithin(
        value.buildRange,
        DEFAULT_CREATIVE_CONTROLS.buildRange,
        CONTROL_LIMITS.buildRange,
      ),
    ),
    punchRange: Math.trunc(
      finiteWithin(
        value.punchRange,
        DEFAULT_CREATIVE_CONTROLS.punchRange,
        CONTROL_LIMITS.punchRange,
      ),
    ),
    instantBreak: bool(
      value.instantBreak,
      DEFAULT_CREATIVE_CONTROLS.instantBreak,
    ),
    adminMode: bool(value.adminMode, DEFAULT_CREATIVE_CONTROLS.adminMode),
    feedbackSounds: bool(
      value.feedbackSounds,
      DEFAULT_CREATIVE_CONTROLS.feedbackSounds,
    ),
    developerState: bool(
      value.developerState,
      DEFAULT_CREATIVE_CONTROLS.developerState,
    ),
  };
}

export function characterBaseFromControls(source = {}) {
  const controls = createCreativeControls(source);
  return {
    ...DEFAULT_CHARACTER_PROFILE,
    speed: controls.speed,
    acceleration: controls.acceleration,
    gravity: controls.gravity,
    punchPower: controls.punchPower,
    buildRange: controls.adminMode ? 0xff : controls.buildRange,
    punchRange: controls.adminMode ? 0xff : controls.punchRange,
  };
}

function dialogNumber(value) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

export function buildCreativeControlsDialog(
  source = {},
  weatherID = DEFAULT_WEATHER_ID,
) {
  const controls = createCreativeControls(source);
  const input = (name, label, value, length = 6) =>
    `add_text_input|${name}|${label}|${dialogNumber(value)}|${length}|`;
  return [
    "set_default_color|`o",
    "add_label_with_icon|big|`wOffline Sandbox Controls``|left|32|",
    "add_smalltext|These values are local, persistent, and clamped to ranges accepted by this desktop client.|",
    input("control_account_tier", "Account: 0 Regular, 1 Supporter, 2 Super Supporter", controls.accountTier, 1),
    "add_smalltext|Supporters can recycle. Offline payouts are approximate. /account also changes this setting.|",
    input("control_zoom", "Camera zoom / limit", controls.cameraZoom),
    `add_checkbox|control_lock_zoom|Keep command zoom locked against trackpad changes|${controls.lockCameraZoom ? 1 : 0}|`,
    "add_smalltext|You can also use /zoom <100-10000> or /zoom reset.|",
    input("control_speed", "Run speed", controls.speed),
    input("control_acceleration", "Acceleration", controls.acceleration),
    input("control_gravity", "Gravity", controls.gravity),
    input("control_punch_power", "Punch knockback", controls.punchPower),
    input("control_build_range", "Build range byte", controls.buildRange, 3),
    input("control_punch_range", "Punch range byte", controls.punchRange, 3),
    `add_checkbox|control_instant_break|Sandbox instant break (bypass normal durability)|${controls.instantBreak ? 1 : 0}|`,
    `add_checkbox|control_admin_mode|Admin mode (maximum reach, instant breaking, unrestricted world editing)|${controls.adminMode ? 1 : 0}|`,
    "add_button|open_creative_items|`wCreative Items``|noflags|0|0|",
    "add_button|open_sandbox_profile|`wName, level, and skin color``|noflags|0|0|",
    "add_button|open_sandbox_help|`wSandbox Help``|noflags|0|0|",
    "add_button|repair_main_door|`wRepair this world's Main Door``|noflags|0|0|",
    `add_checkbox|control_feedback_sounds|Place/break feedback sounds|${controls.feedbackSounds ? 1 : 0}|`,
    "add_smalltext|Normal mode enforces gameplay reach; range items and world modifiers apply. Admin mode uses maximum reach.|",
    `add_text_input|control_weather|World weather ID|${Math.trunc(weatherID)}|3|`,
    "add_smalltext|Use /weather list for named weather presets.|",
    "add_button|controls_reset|`wReset player controls``|noflags|0|0|",
    "end_dialog|sandbox_controls|Cancel|Apply|",
  ].join("\n");
}

function numericDialogField(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const match = /^\s*(-?(?:\d+(?:\.\d*)?|\.\d+))\s*\|*$/.exec(value);
  return match ? Number(match[1]) : null;
}

function checkboxField(value) {
  if (value === "1" || value === 1 || value === true) return true;
  if (value === undefined || value === "0" || value === 0 || value === false) {
    return false;
  }
  return null;
}

export function applyCreativeControlsDialog(source, fields = {}) {
  if (fields.buttonClicked !== "Apply" && fields.buttonClicked !== "controls_reset") {
    return { accepted: false, changed: false, reason: "not-submitted" };
  }
  if (fields.buttonClicked === "controls_reset") {
    return {
      accepted: true,
      changed: JSON.stringify(createCreativeControls(source)) !==
        JSON.stringify(DEFAULT_CREATIVE_CONTROLS),
      controls: createCreativeControls(DEFAULT_CREATIVE_CONTROLS),
      weatherID: DEFAULT_WEATHER_ID,
      reset: true,
    };
  }

  const numeric = {
    cameraZoom: numericDialogField(fields.control_zoom),
    speed: numericDialogField(fields.control_speed),
    acceleration: numericDialogField(fields.control_acceleration),
    gravity: numericDialogField(fields.control_gravity),
    punchPower: numericDialogField(fields.control_punch_power),
    buildRange: numericDialogField(fields.control_build_range),
    punchRange: numericDialogField(fields.control_punch_range),
  };
  const accountTier = fields.control_account_tier === undefined ? createCreativeControls(source).accountTier : numericDialogField(fields.control_account_tier);
  const instantBreak = checkboxField(fields.control_instant_break);
  const adminMode = checkboxField(fields.control_admin_mode);
  const lockCameraZoom = checkboxField(fields.control_lock_zoom);
  const feedbackSounds = checkboxField(fields.control_feedback_sounds);
  const developerState = checkboxField(fields.control_developer_state);
  const weather = numericDialogField(fields.control_weather);
  if (
    ![0, 1, 2].includes(accountTier) ||
    Object.values(numeric).some((value) => value === null) ||
    lockCameraZoom === null ||
    instantBreak === null ||
    adminMode === null ||
    feedbackSounds === null ||
    developerState === null ||
    weather === null ||
    !Number.isInteger(weather) ||
    !WEATHER_NAMES.has(weather)
  ) {
    return { accepted: false, changed: false, reason: "invalid-controls" };
  }

  const previous = createCreativeControls(source);
  const controls = createCreativeControls({
    ...numeric,
    accountTier,
    lockCameraZoom,
    instantBreak,
    adminMode,
    feedbackSounds,
    developerState,
  });
  return {
    accepted: true,
    changed: JSON.stringify(previous) !== JSON.stringify(controls),
    controls,
    weatherID: weather,
    reset: false,
  };
}

export function parseZoomArgument(argument, current = DEFAULT_CREATIVE_CONTROLS.cameraZoom) {
  const value = String(argument ?? "").trim().toLocaleLowerCase("en-US");
  if (value === "" || value === "show") {
    return { accepted: true, changed: false, value: createCreativeControls({ cameraZoom: current }).cameraZoom };
  }
  if (value === "reset" || value === "default" || value === "max") {
    return { accepted: true, changed: current !== 10_000, value: 10_000 };
  }
  const parsed = numericDialogField(value);
  if (parsed === null || parsed < 100 || parsed > 10_000) {
    return { accepted: false, changed: false, reason: "invalid-zoom" };
  }
  return { accepted: true, changed: parsed !== current, value: parsed };
}

function dialogText(value, maximum = 80) {
  return String(value ?? "")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/[|\r\n]/g, " ")
    .slice(0, maximum);
}

export function buildCreativeItemBrowserDialog(
  items = [],
  {
    query = "",
    page = 0,
    pageSize = 10,
    inventory = null,
    status = null,
  } = {},
) {
  const safePageSize = Math.max(1, Math.min(40, Math.trunc(pageSize)));
  const totalPages = Math.max(1, Math.ceil(items.length / safePageSize));
  const safePage = Math.max(0, Math.min(totalPages - 1, Math.trunc(page)));
  const start = safePage * safePageSize;
  const visible = items.slice(start, start + safePageSize);
  const resultRange = visible.length === 0
    ? "No items"
    : `Items ${start + 1}-${start + visible.length} of ${items.length}`;
  const itemRows = visible.length === 0
    ? ["add_smalltext|No safe item matches this search.|left|"]
    : visible.flatMap((item) => {
        const held = inventory instanceof Map && Number.isInteger(inventory.get(item.id))
          ? Math.max(0, inventory.get(item.id))
          : 0;
        const maximum = Number.isInteger(item.maxAmount)
          ? Math.max(1, Math.min(200, item.maxAmount))
          : 200;
        return [
          // The exact ARM client exposes this compact, full-width clickable
          // label form. It uses a small icon and lets long names wrap instead
          // of shrinking 24 captions into a dense icon grid.
          `add_label_with_icon_button|small|\`w${dialogText(item.name, 96)}\`\`|left|${item.id}|creative_item_${item.id}|`,
          `add_smalltext|ID ${item.id} - ${held > 0 ? `Backpack: ${held}` : `Click to add ${maximum}`}|left|`,
        ];
      });
  const ordering = String(query ?? "").trim() === ""
    ? "alphabetical"
    : "ranked by fuzzy relevance";
  const statusText = dialogText(status?.text, 160);
  const statusColor = status?.kind === "error" ? "`4" : "`2";
  return [
    "set_default_color|`o",
    "add_label_with_icon|big|`wCreative Item Browser``|left|18|",
    `add_smalltext|${items.length} matching items, ${ordering}. Search by name or exact item ID.|`,
    `add_text_input|creative_item_query|Name or item ID|${dialogText(query, 40)}|40|`,
    "add_button|items_search|`wSearch``|noflags|0|0|",
    "add_button|open_sandbox_controls|`wSandbox Controls & Profile``|noflags|0|0|",
    ...(statusText
      ? [`add_textbox|${statusColor}${statusText}\`\`|left|`]
      : []),
    `add_label|small|\`wPage ${safePage + 1} of ${totalPages}\`\` (${resultRange})|left|`,
    "add_spacer|small|",
    ...(safePage > 0
      ? ["add_button|items_first|`w<< First``|noflags|0|0|", "add_button|items_previous|`w< Previous``|noflags|0|0|"]
      : []),
    ...(safePage + 1 < totalPages
      ? ["add_button|items_next|`wNext >``|noflags|0|0|", "add_button|items_last|`wLast >>``|noflags|0|0|"]
      : []),
    `add_text_input|creative_item_page|Jump to page (1-${totalPages})|${safePage + 1}|${String(totalPages).length}|`,
    "add_button|items_go_page|`wGo to page``|noflags|0|0|",
    "add_spacer|small|",
    ...itemRows,
    "add_quick_exit|",
    "end_dialog|creative_item_browser|Close||",
  ].join("\n");
}

export function parseCreativeItemPage(value, totalPages) {
  if (!Number.isInteger(totalPages) || totalPages < 1 || totalPages > 9_999) {
    return null;
  }
  if (typeof value !== "string" || !/^\d{1,4}\|*$/.test(value)) return null;
  const requested = Number.parseInt(value, 10);
  return requested >= 1 && requested <= totalPages ? requested - 1 : null;
}

export function parseSearchableItemButton(value) {
  if (typeof value !== "string") return null;
  const manual = /^creative_item_(\d{1,5})\|*$/.exec(value);
  const searchable = /^searchableItemListButton_(\d{1,5})_\d{1,4}_-?\d+\|*$/.exec(value);
  const numeric = /^(\d{1,5})\|*$/.exec(value);
  const id = Number.parseInt((manual ?? searchable ?? numeric)?.[1] ?? "", 10);
  return Number.isInteger(id) && id >= 0 && id <= 0xffff ? id : null;
}

function normalizedSearchText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function subsequencePenalty(query, candidate) {
  let cursor = 0;
  let gaps = 0;
  for (const character of query) {
    const found = candidate.indexOf(character, cursor);
    if (found === -1) return Number.POSITIVE_INFINITY;
    gaps += found - cursor;
    cursor = found + 1;
  }
  return gaps + candidate.length - query.length;
}

export function fuzzyItemSuggestions(query, items, limit = 5) {
  const needle = normalizedSearchText(query);
  if (!needle) return [];
  return [...items]
    .map((item) => {
      const name = normalizedSearchText(item?.name);
      let score = subsequencePenalty(needle, name);
      if (name === needle) score = -1000;
      else if (name.startsWith(needle)) score -= 500;
      else if (name.includes(needle)) score -= 250;
      return { item, name, score };
    })
    .filter(({ item, score }) => item && Number.isFinite(score))
    .sort((left, right) => left.score - right.score || left.name.localeCompare(right.name))
    .slice(0, Math.max(0, Math.min(items.length, Math.trunc(limit))))
    .map(({ item }) => item);
}

export function alphabeticalFuzzyItems(query, items) {
  const needle = normalizedSearchText(query);
  if (!needle) {
    return [...items].sort(
      (left, right) =>
        normalizedSearchText(left.name).localeCompare(
          normalizedSearchText(right.name),
        ) || left.id - right.id,
    );
  }
  if (/^\d{1,5}$/.test(needle)) {
    const itemID = Number.parseInt(needle, 10);
    return items.filter((item) => item.id === itemID);
  }
  return fuzzyItemSuggestions(needle, items, items.length);
}
