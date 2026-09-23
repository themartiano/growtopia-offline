import { isChemicalCombinerItem, ART_WALL_ID } from './chemical-combiner-items.mjs';
import { STEAM_CRANK_ID, isSteamConductorItem } from './steam-system.mjs';
import { isAdventureItem } from './adventure-items.mjs';
import { isGuardianPineapple } from "./player-consumables.mjs";
import { governingLock, tileBuildPermission, tileEditPermission } from "./lock-permissions.mjs";
import { isPunchToggleDeadlyItem, isSignalJammerItem, isAudiovisualActionItem, isGatewayItem, isRandomBlockItem, isSwitcherooItem, isToggleableAnimatedItem,
  TILE_FLAG_IS_ON, TILE_FLAG_OPEN_TO_PUBLIC, TILE_FLAG_SILENCED } from "./mechanical-tiles.mjs";
import { applyLocalBreakHit, localPunchBlockDamage } from "./sandbox-protocol.mjs";

export const MECHANICAL_DIALOG_NAMES = new Set(["switcheroo_edit", "boombox_edit"]);
export const isPunchToggleItem = item => isChemicalCombinerItem(item) || (item?.id === STEAM_CRANK_ID && isSteamConductorItem(item)) || isPunchToggleDeadlyItem(item) || isSignalJammerItem(item) || (isSwitcherooItem(item) && !isAdventureItem(item)) || isToggleableAnimatedItem(item) || isAudiovisualActionItem(item);
const isAudio = item => isGuardianPineapple(item) || isToggleableAnimatedItem(item) || isAudiovisualActionItem(item);
export const mechanicalDialogName = item => !isSignalJammerItem(item) && item?.flags & 2 && (isPunchToggleItem(item) || isGatewayItem(item) || isRandomBlockItem(item) || isGuardianPineapple(item))
  ? isAudio(item) ? "boombox_edit" : "switcheroo_edit" : null;
export const mechanicalSnapshot = tile => JSON.stringify({ fg: tile?.fg, parent: tile?.parent, flags: tile?.flags });

// Public use changes the switch, never the covering lock's break permission.
// Builder restrictions still govern damage even when a listed player can edit.
export function planMechanicalPunch(world, tile, item, previous, profile, {
  playerUserID = 1, instantBreak = false, adminMode = false, nowMs = Date.now(), itemLookup = world?.itemLookup,
} = {}) {
  if (!world || !tile || tile.fg !== item?.id || !isPunchToggleItem(item)) return { accepted: false, reason: "not-punch-toggle" };
  const canBreak = tileBuildPermission(world, tile, { playerUserID, operation: "break", itemLookup, adminMode }).accepted;
  const canUse = (isChemicalCombinerItem(item) && tile.bg === ART_WALL_ID) || canBreak || tileEditPermission(world, tile, { playerUserID, adminMode }).accepted || Boolean(tile.flags & TILE_FLAG_OPEN_TO_PUBLIC);
  if (!canUse) return { accepted: false, reason: "mechanical-access-required" };
  const damage = canBreak ? localPunchBlockDamage(profile, item) : 0;
  const hit = canBreak ? applyLocalBreakHit(previous, item, profile, { nowMs }) : { breaks: false, progress: null };
  return { accepted: true, breaks: damage > 0 && (instantBreak || hit.breaks), damage,
    progress: hit.progress, flags: tile.flags ^ TILE_FLAG_IS_ON };
}

export function buildMechanicalDialog(world, tile, item, x, y, { playerUserID = 1 } = {}) {
  const name = mechanicalDialogName(item);
  if (!name || tile?.fg !== item.id) return null;
  const text = String(item.name).replace(/[|\r\n]/g, " ");
  const lines = ["set_default_color|`o", `add_label_with_icon|big|Edit ${text}|left|${item.id}|`];
  if (!tileEditPermission(world, tile, { playerUserID }).accepted) {
    return [...lines, "add_textbox|You need lock access to edit this object.|left|", "end_dialog|mechanical_view||OK|"].join("\n");
  }
  if (!governingLock(world, tile)) lines.push("add_textbox|This object has additional properties to edit if in a locked area.|left|");
  else {
    lines.push(`add_checkbox|checkbox_public|${isGatewayItem(item) ? "Is open to public" : "Usable by public"}|${tile.flags & TILE_FLAG_OPEN_TO_PUBLIC ? 1 : 0}|`);
    if (isAudio(item)) lines.push(`add_checkbox|checkbox_silence|Silenced|${tile.flags & TILE_FLAG_SILENCED ? 1 : 0}|`);
  }
  return [...lines, `embed_data|tilex|${x}`, `embed_data|tiley|${y}`, `end_dialog|${name}|Cancel|OK|`].join("\n");
}

export function applyMechanicalDialogReturn(world, fields, { itemLookup = world?.itemLookup, playerUserID = 1 } = {}) {
  const coordinate = value => /^\d{1,3}\|*$/.test(value ?? "") ? Number.parseInt(value, 10) : null;
  const x = coordinate(fields.tilex), y = coordinate(fields.tiley);
  const tile = x !== null && y !== null ? world?.tileAt(x, y) : null;
  const item = itemLookup?.byID?.get(tile?.fg);
  const deny = reason => ({ accepted: false, changed: false, reason, x, y });
  if (!MECHANICAL_DIALOG_NAMES.has(fields.dialog_name) || !tile || mechanicalDialogName(item) !== fields.dialog_name) return deny("wrong-mechanical-tile");
  // Native end_dialog submissions can omit buttonClicked; the checkbox
  // fields carry the saved values. Explicit cancellation never changes them.
  if (!["", "OK"].includes((fields.buttonClicked ?? "").replace(/\|+$/, ""))) return deny("mechanical-edit-cancelled");
  const permission = tileEditPermission(world, tile, { playerUserID });
  if (!permission.accepted) return deny(permission.reason);
  if (!governingLock(world, tile)) return { accepted: true, changed: false, reason: "mechanical-unlocked", x, y };
  const checkbox = value => /^[01]\|*$/.test(value ?? "") ? Number.parseInt(value, 10) : null;
  const publicValue = checkbox(fields.checkbox_public), silence = isAudio(item) ? checkbox(fields.checkbox_silence) : 0;
  if (publicValue === null || silence === null || (!isAudio(item) && Object.hasOwn(fields, "checkbox_silence"))) return deny("invalid-mechanical-setting");
  const mask = TILE_FLAG_OPEN_TO_PUBLIC | (isAudio(item) ? TILE_FLAG_SILENCED : 0);
  const flags = (tile.flags & ~mask) | (publicValue ? TILE_FLAG_OPEN_TO_PUBLIC : 0) | (silence ? TILE_FLAG_SILENCED : 0);
  const changed = tile.flags !== flags;
  tile.flags = flags;
  return { accepted: true, changed, reason: "mechanical-settings-saved", x, y };
}
