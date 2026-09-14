// Exact Mac v5.55 ARM64 evidence (slice SHA-256
// 8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21):
// - item type 59 enters the constructor at 0x100aa3f5c, selects TileExtra
//   discriminator 22, and clears its runtime-only target NetID;
// - discriminator 22 enters the network codec at 0x100aa0cd0. Write mode
//   returns immediately, while read mode only clears that runtime target.
// The complete v27 network payload is therefore the discriminator byte alone.
export const SPOTLIGHT_ITEM_ID = 2646;
export const SPOTLIGHT_ITEM_TYPE = 59;
export const TILE_EXTRA_TYPE_SPOTLIGHT = 22;
export const SPOTLIGHT_DIALOG_NAME = "spotlight";
export const SPOTLIGHT_CHARACTER_STATE_BIT = 1 << 20;

export function isSpotlightItem(item) {
  return Boolean(
    item?.id === SPOTLIGHT_ITEM_ID && item?.type === SPOTLIGHT_ITEM_TYPE,
  );
}

export function isSpotlightTile(tile) {
  return tile?.fg === SPOTLIGHT_ITEM_ID;
}

/**
 * Spotlight target NetIDs are intentionally absent. The exact client keeps
 * that value in runtime memory and neither sends nor persists it.
 */
export function sanitizeSpotlightExtra() {
  return { kind: "spotlight" };
}

export function createSpotlightExtra() {
  return sanitizeSpotlightExtra();
}

export function serializeSpotlightExtra() {
  return Buffer.from([TILE_EXTRA_TYPE_SPOTLIGHT]);
}

/** Layer the transient visual bit without modifying the resolved base profile. */
export function layerSpotlightCharacterState(profile = {}, active = false) {
  if (!active) return profile;
  const charState = Number.isInteger(profile?.charState)
    ? profile.charState >>> 0
    : 0;
  return {
    ...profile,
    charState: (charState | SPOTLIGHT_CHARACTER_STATE_BIT) >>> 0,
  };
}

function safeDialogText(value, maximumLength = 64) {
  return String(value ?? "")
    .replace(/[^\x20-\x7e]/gu, "?")
    .replace(/[|\r\n]/gu, " ")
    .slice(0, maximumLength);
}

function cleanDialogField(value) {
  return typeof value === "string" ? value.replace(/\|+$/u, "") : value;
}

function dialogNetID(value) {
  const cleaned = cleanDialogField(value);
  if (Number.isInteger(cleaned) && cleaned > 0) return cleaned;
  if (typeof cleaned !== "string" || !/^\d{1,10}$/u.test(cleaned)) return null;
  const parsed = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Build the stock player-picker grammar used by Spotlight's wrench UI. */
export function buildSpotlightDialog(
  tile,
  x,
  y,
  { active = false, playerName = "OfflineScientist" } = {},
) {
  if (
    !isSpotlightTile(tile) ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    x < 0 ||
    y < 0
  ) {
    return null;
  }
  const name = safeDialogText(playerName, 24) || "OfflineScientist";
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`wShine the Spotlight!\`\`|left|${SPOTLIGHT_ITEM_ID}|`,
    "add_spacer|small|",
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    active
      ? `add_textbox|The light is shining on ${name}.|left|`
      : "add_textbox|The light is currently off.|left|",
    "add_spacer|small|",
    `add_player_picker|playerNetID|\`w${active ? "Choose a new star" : "Choose a superstar"}\`\`|`,
    ...(active
      ? ["add_button|off|Turn it off|NOFLAGS|0|0|"]
      : []),
    `end_dialog|${SPOTLIGHT_DIALOG_NAME}|Nevermind||`,
  ].join("\n");
}

/**
 * Validate a native Spotlight dialog return for this one-player laboratory.
 * Coordinates/world identity are guarded by the server's dialog context.
 */
export function applySpotlightDialogReturn(
  tile,
  fields = {},
  { active = false, localNetID = 1 } = {},
) {
  if (!isSpotlightTile(tile)) {
    return {
      accepted: false,
      changed: false,
      active,
      reason: "spotlight-gone",
    };
  }
  if (cleanDialogField(fields.dialog_name) !== SPOTLIGHT_DIALOG_NAME) {
    return {
      accepted: false,
      changed: false,
      active,
      reason: "wrong-spotlight-dialog",
    };
  }

  const button = cleanDialogField(fields.buttonClicked ?? "");
  if (button === "off") {
    return {
      accepted: true,
      changed: active,
      active: false,
      reason: active ? "spotlight-off" : "spotlight-already-off",
    };
  }

  const target = dialogNetID(fields.playerNetID);
  if (target === null) {
    if (button === "" || button === "Nevermind") {
      return {
        accepted: true,
        changed: false,
        active,
        reason: "spotlight-cancelled",
      };
    }
    return {
      accepted: false,
      changed: false,
      active,
      reason: "invalid-spotlight-action",
    };
  }
  if (!Number.isInteger(localNetID) || target !== localNetID) {
    return {
      accepted: false,
      changed: false,
      active,
      reason: "nonlocal-spotlight-target",
    };
  }
  return {
    accepted: true,
    changed: !active,
    active: true,
    reason: active ? "spotlight-already-on" : "spotlight-on",
    targetNetID: target,
  };
}
