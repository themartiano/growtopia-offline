import { SUNGATE_ID, sungateEntry } from './sungates.mjs';
import { applyPortraitDialogReturn } from './portraits.mjs';
import { applySilkwormDialogReturn } from './silkworm-care.mjs';
import { MAX_INVENTORY_ENTRIES } from "./inventory-codec.mjs";
import { MAX_LOCK_ACCESS_PLAYERS } from "./lock-invitations.mjs";
import { worldMusicDialogLines, planWorldMusicSettings } from "./world-music.mjs";
import { phoneBoothPermission, planPhoneBoothTransfer } from "./phone-booth-inventory.mjs";
import { applyMechanicalDialogReturn, MECHANICAL_DIALOG_NAMES } from "./mechanical-interactions.mjs";
import { DISPLAY_SHELF_PICKER_ORDER, planDisplayShelfTransfer } from "./display-shelf-inventory.mjs";
import { applyVendingUpgrade } from "./vending-upgrade.mjs";
import { buildVendingBuyerDialog, confirmVendingPurchase } from "./vending-purchases.mjs";
import { planVendingOwnerAction, vendingOwnerPermission, vendingStanding, vendingStockLimit } from "./vending-inventory.mjs";
import { governingLock, ownsLock, hasDirectLockAccess, tileEditPermission } from "./lock-permissions.mjs";
import { removeOwnLockAccess } from "./lock-access.mjs";
import { displayBlockPermission, planDisplayBlockTransfer } from "./display-block-inventory.mjs";
import { mannequinAccess, planMannequinTransfer } from "./mannequin-inventory.mjs";
import { clothingAfterItemRemoval, isUntradeableInventoryItem } from "./inventory-actions.mjs";
import {
  BULLETIN_ITEM_IDS,
  clearMannequinSlot,
  DISPLAY_BLOCK_ITEM_ID,
  DOOR_ITEM_IDS,
  LOCK_ITEM_IDS,
  MAIN_DOOR_ITEM_IDS,
  MANNEQUIN_ITEM_IDS,
  PORTAL_ITEM_IDS,
  PASSWORD_DOOR_ITEM_IDS,
  normalizeDoorPassword,
  normalizeDoorDestination,
  normalizeDoorID,
  normalizeDoorLabel,
  normalizeSignText,
  sanitizeDoorExtra,
  sanitizeBulletinExtra,
  sanitizeDisplayBlockExtra,
  sanitizeMannequinExtra,
  sanitizeSignExtra,
  sanitizeWorldLockExtra,
  setMannequinSlot,
  SIGN_ITEM_IDS,
  TILE_EXTRA_DOOR_LOCKED,
  TILE_FLAG_OPEN_TO_PUBLIC,
  XENONITE_ITEM_ID,
} from "./tile-extra.mjs";
import {
  CLOTHING_ITEM_TYPE,
  CLOTHING_SLOTS,
  XENONITE_FLAGS,
  XENONITE_FLAGS_2,
  XENONITE_FLAGS_2_KNOWN_MASK,
} from "./wearable-effects.mjs";
import {
  applyAreaLockOwnership,
  isAreaLockItemID,
  LOCAL_OWNER_USER_ID,
  LOCK_SETTING_IGNORE_EMPTY,
  worldLockTile,
} from "./lock-behavior.mjs";
import {
  sanitizeVendingExtra,
  VENDING_ITEM_IDS,
} from "./vending-extra.mjs";
import {
  DISPLAY_SHELF_ITEM_IDS,
  sanitizeDisplayShelfExtra,
} from "./display-shelf-extra.mjs";
import {
  MAX_LOCAL_STORAGE_AMOUNT,
  storageStackCapacity,
  sanitizeStorageExtra,
  STORAGE_ITEM_IDS,
  UNTRADE_A_BOX_ITEM_ID,
} from "./storage-extra.mjs";
import {
  AUDIO_GEAR_ITEM_IDS,
  MAX_AUDIO_GEAR_NOTE_BYTES,
  MAX_AUDIO_GEAR_RAW_VALUE,
  normalizeAudioGearNotes,
  sanitizeAudioGearExtra,
} from "./audio-gear-extra.mjs";
import {
  MAX_PATH_MARKER_ID_BYTES,
  normalizePathMarkerID,
  PATH_MARKER_ITEM_IDS,
  sanitizePathMarkerExtra,
} from "./path-marker-extra.mjs";
import {
  DRESSUP_ITEM_IDS,
  isWorldPositionOnTile,
  PHONE_BOOTH_ITEM_ID,
  sanitizeDressupExtra,
  TRANSMUTABOOTH_ITEM_ID,
} from "./phone-booth-extra.mjs";
import {
  MAX_PINNED_PAINTING_ITEM_ID,
  PAINTING_EASEL_ITEM_ID,
  sanitizePaintingEaselExtra,
  setPaintingEaselDisplayItem,
} from "./painting-easel-extra.mjs";

function integerCoordinate(value) {
  if (typeof value === "number") return Number.isInteger(value) ? value : null;
  // This desktop client appends empty delimiter segments to embed_data values
  // when it builds dialog_return. Accept only digits plus zero or more trailing
  // delimiters; arbitrary suffixes still fail revalidation.
  if (typeof value !== "string" || !/^\d{1,3}\|*$/.test(value)) return null;
  return Number.parseInt(value, 10);
}

function dialogText(value) {
  return String(value ?? "")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/[|\r\n]/g, " ");
}

function boolField(value) {
  if (value === "1" || value === 1 || value === true) return true;
  if (value === "0" || value === 0 || value === false) return false;
  return null;
}

function optionalCheckbox(value) {
  return value === undefined ? false : boolField(value);
}

export function isDoorTile(tile) {
  return (
    tile?.fg === SUNGATE_ID ||
    DOOR_ITEM_IDS.has(tile?.fg) ||
    MAIN_DOOR_ITEM_IDS.has(tile?.fg) ||
    PORTAL_ITEM_IDS.has(tile?.fg)
  );
}

export function isWorldLockTile(tile) {
  return LOCK_ITEM_IDS.has(tile?.fg);
}

export function isXenoniteTile(tile) {
  return tile?.fg === XENONITE_ITEM_ID;
}

export function isSignTile(tile) {
  return SIGN_ITEM_IDS.has(tile?.fg);
}

export function isDisplayBlockTile(tile) {
  return tile?.fg === DISPLAY_BLOCK_ITEM_ID;
}

export function isPaintingEaselTile(tile) {
  return tile?.fg === PAINTING_EASEL_ITEM_ID;
}

export function isBulletinTile(tile) {
  return BULLETIN_ITEM_IDS.has(tile?.fg);
}

export function isMannequinTile(tile) {
  return MANNEQUIN_ITEM_IDS.has(tile?.fg);
}

/** Dress one validated Mannequin slot without consuming creative inventory. */
export function applyMannequinClothingSelection(
  tile,
  item,
  { itemLookup = null } = {},
) {
  if (!isMannequinTile(tile)) {
    return {
      handled: false,
      accepted: false,
      changed: false,
      reason: "not-mannequin",
    };
  }
  if (
    item?.type !== CLOTHING_ITEM_TYPE ||
    !Number.isInteger(item.id) ||
    !Number.isInteger(item.bodyPart)
  ) {
    return {
      handled: true,
      accepted: false,
      changed: false,
      reason: "invalid-mannequin-clothing",
    };
  }
  const result = setMannequinSlot(tile.extra, item.bodyPart, item.id, {
    itemLookup,
    foregroundID: tile.fg,
  });
  if (result.accepted && result.changed) tile.extra = result.extra;
  return { handled: true, ...result };
}

export function isVendingTile(tile) {
  return VENDING_ITEM_IDS.has(tile?.fg);
}

export function isDisplayShelfTile(tile) {
  return DISPLAY_SHELF_ITEM_IDS.has(tile?.fg);
}

export function isStorageTile(tile) {
  return STORAGE_ITEM_IDS.has(tile?.fg);
}

export function isAudioGearTile(tile) {
  return AUDIO_GEAR_ITEM_IDS.has(tile?.fg);
}

export function isPathMarkerTile(tile) {
  return PATH_MARKER_ITEM_IDS.has(tile?.fg);
}

export function isDressupTile(tile) {
  return DRESSUP_ITEM_IDS.has(tile?.fg);
}

export function isPhoneBoothTile(tile) {
  return tile?.fg === PHONE_BOOTH_ITEM_ID;
}

export function isTransmutaboothTile(tile) {
  return tile?.fg === TRANSMUTABOOTH_ITEM_ID;
}

function destinationIDForTile(tile) {
  if (isPathMarkerTile(tile)) {
    return normalizePathMarkerID(tile.extra?.id ?? "");
  }
  if (isDoorTile(tile)) return normalizeDoorID(tile.extra?.id ?? "");
  return null;
}

function buildProtectedTextTileView(tile, itemName, dialogName, text = "") {
  return ["set_default_color|`o",
    `add_label_with_icon|big|${dialogText(itemName)}|left|${tile.fg}|`,
    ...(text ? [`add_textbox|${dialogText(text)}|left|`] : []),
    "add_smalltext|You need lock access to edit this tile.|",
    `end_dialog|${dialogName}|Close||`,
  ].join("\n");
}

export function buildDoorDialog(tile, x, y, itemName = "Door", { world = null, playerUserID = LOCAL_OWNER_USER_ID } = {}) {
  if (!isDoorTile(tile) || MAIN_DOOR_ITEM_IDS.has(tile.fg)) return null;
  const door = sanitizeDoorExtra(tile.extra, { foregroundID: tile.fg });
  if (world && !tileEditPermission(world, tile, { playerUserID }).accepted) return buildProtectedTextTileView(tile, itemName, "door_view", door.label);
  const isOpen = (door.flags & TILE_EXTRA_DOOR_LOCKED) === 0;
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`wEdit ${dialogText(itemName)}\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    `add_text_input|door_name|Label|${dialogText(door.label)}|100|`,
    `add_text_input|door_target|Destination|${dialogText(door.destination)}|24|`,
    "add_smalltext|Enter a Destination as `2WORLDNAME:ID``. Use `2:ID`` for this world.|",
    `add_text_input|door_id|${PASSWORD_DOOR_ITEM_IDS.has(tile.fg) ? "Password" : "ID"}|${dialogText(door.id)}|${PASSWORD_DOOR_ITEM_IDS.has(tile.fg) ? 23 : 11}|`,
    PASSWORD_DOOR_ITEM_IDS.has(tile.fg) ? "add_smalltext|Players must enter this password to use the door.|" : "add_smalltext|Set a unique ID so another door can target this one.|",
    `add_checkbox|checkbox_locked|Is open to public|${isOpen ? 1 : 0}|`,
    "end_dialog|door_edit|Cancel|OK|",
  ].join("\n");
}

export function buildWorldLockDialog(
  tile,
  x,
  y,
  itemName = "World Lock",
  { world = null, ownerName = "OfflineScientist", playerUserID = LOCAL_OWNER_USER_ID, accessName = id => `Local player ${id}`, allowPresetClaim = false } = {},
) {
  if (!isWorldLockTile(tile)) return null;
  if (!ownsLock(tile, playerUserID)) return [
    "set_default_color|`o",
    `add_label_with_icon|big|${dialogText(itemName)}|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    "add_textbox|Only the owner can change this lock's settings.|left|",
    ...(allowPresetClaim
      ? ["add_smalltext|This imported preset can become your local world.|", "add_button|claim_preset_world|Take ownership|noflags|0|0|"]
      : []),
    ...(hasDirectLockAccess(tile, playerUserID)
      ? ["add_button|lock_remove_access|Remove my access|noflags|0|0|"] : []),
    "add_quick_exit|", "end_dialog|lock_view||Close|",
  ].join("\n");
  const isPublic = (tile.flags & TILE_FLAG_OPEN_TO_PUBLIC) !== 0;
  const areaLock = isAreaLockItemID(tile.fg);
  const protectedCount = areaLock && world?.tiles
    ? world.tiles.filter((candidate) => candidate.parent === x + y * world.width).length
    : 0;
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`wEdit ${dialogText(itemName)}\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    `add_textbox|Owner: \`w${dialogText(ownerName)}\`\` (local UID ${tile.extra?.ownerUserID ?? 1})|left|`,
    areaLock
      ? `add_smalltext|This area lock currently protects ${protectedCount} local tiles.|`
      : "add_smalltext|This lock owns the whole local world outside area-lock coverage.|",
    ...(tile.extra?.accessIDs ?? []).filter(id => id > 0).map(id =>
      `add_checkbox|checkbox_${id}|${dialogText(accessName(id))}|1|`),
    ...((tile.extra?.accessIDs ?? []).filter(id => id > 0).length < MAX_LOCK_ACCESS_PLAYERS
      ? ["add_player_picker|playerNetID|`wAdd``|"] : []),
    `add_checkbox|checkbox_public|Allow anyone to build or break|${isPublic ? 1 : 0}|`,
    ...(!areaLock ? worldMusicDialogLines(tile.extra) : []),
    ...(areaLock
      ? [`add_checkbox|checkbox_ignore|Ignore empty air|${tile.extra?.settings & LOCK_SETTING_IGNORE_EMPTY ? 1 : 0}|`,
        "add_button|lock_reapply|`wRe-apply protected area``|noflags|0|0|"]
      : []),
    ...(tile.fg === 4994 ? [
      "add_smalltext|Public access allows one action below. Unchecked means breaking only.|",
      `add_checkbox|checkbox_buildonly|Only allow building|${tile.extra?.settings & 0x40 ? 1 : 0}|`,
      "add_smalltext|Players with access can build and break unless limited below. The owner can always do both.|",
      `add_checkbox|checkbox_admins|Admins are limited|${tile.extra?.settings & 0x80 ? 1 : 0}|`,
    ] : []),
    "end_dialog|lock_edit|Cancel|OK|",
  ].join("\n");
}

export function buildSignDialog(tile, x, y, itemName = "Sign", { world = null, playerUserID = LOCAL_OWNER_USER_ID } = {}) {
  if (!isSignTile(tile)) return null;
  const sign = sanitizeSignExtra(tile.extra);
  if (world && !tileEditPermission(world, tile, { playerUserID }).accepted) return buildProtectedTextTileView(tile, itemName, "sign_view", sign.text);
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`wEdit ${dialogText(itemName)}\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    `add_text_input|sign_text|Text|${dialogText(sign.text)}|128|`,
    "end_dialog|sign_edit|Cancel|OK|",
  ].join("\n");
}

export function buildDisplayBlockDialog(
  tile,
  x,
  y,
  displayedItemName = "nothing",
  { world = null, playerUserID = 1 } = {},
) {
  if (!isDisplayBlockTile(tile)) return null;
  const display = sanitizeDisplayBlockExtra(tile.extra);
  const canTake = display.displayedItemID > 0 && (!world || !displayBlockPermission(world, tile, { playerUserID }));
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`wDisplay Block\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    `add_textbox|Currently displaying: \`w${dialogText(displayedItemName)}\`\`|left|`,
    "add_smalltext|Use an owned item on an empty, locked Display Block to store one copy.|",
    canTake ? "end_dialog|displayblock_edit|Leave it|Pick it up|" : "end_dialog|displayblock_view|Close||",
  ].join("\n");
}

export function buildPaintingEaselDialog(
  tile,
  x,
  y,
  displayedItemName = "nothing",
  { itemLookup = null } = {},
) {
  if (!isPaintingEaselTile(tile)) return null;
  const easel = sanitizePaintingEaselExtra(tile.extra, { itemLookup });
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`wPainting Easel\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    `add_textbox|Currently painting: \`w${dialogText(displayedItemName)}\`\`|left|`,
    `add_text_input|painting_item_id|Favorite item ID|${easel.displayedItemID}|5|`,
    "add_smalltext|Enter an item ID from /items, or 0 to clear the easel. This visual copy does not consume inventory.|",
    "end_dialog|painting_easel_edit|Cancel|Paint|",
  ].join("\n");
}

export function buildBulletinDialog(tile, x, y, itemName = "Bulletin Board") {
  if (!isBulletinTile(tile)) return null;
  const bulletin = sanitizeBulletinExtra(tile.extra);
  const postLines = bulletin.posts.length === 0
    ? ["add_smalltext|No local posts yet.|left|"]
    : bulletin.posts.slice(-10).map(
        (post) =>
          `add_textbox|\`w${dialogText(post.author)}:\`\` ${dialogText(post.message)}|left|`,
      );
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`w${dialogText(itemName)}\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    ...postLines,
    "add_text_input|bulletin_message|New local post||128|",
    "add_checkbox|checkbox_clear|Clear all local posts|0|",
    "end_dialog|bulletin_edit|Cancel|Update|",
  ].join("\n");
}

export function buildMannequinDialog(
  tile,
  x,
  y,
  itemName = "Mannequin",
  {
    itemLookup = null,
    world = null,
    playerUserID = LOCAL_OWNER_USER_ID,
    itemNameForID = (itemID) => `item ${itemID}`,
  } = {},
) {
  if (!isMannequinTile(tile)) return null;
  const canEdit = !world || mannequinAccess(world, tile, playerUserID);
  const mannequin = sanitizeMannequinExtra(tile.extra, {
    itemLookup,
    foregroundID: tile.fg,
  });
  const outfitLines = CLOTHING_SLOTS.flatMap((slot, bodyPart) => {
    const itemID = mannequin.clothing[bodyPart];
    const slotName = `${slot[0].toUpperCase()}${slot.slice(1)}`;
    if (itemID === 0) {
      return [`add_smalltext|${slotName}: empty|left|`];
    }
    return [
      `add_label_with_icon|small|${slotName}: \`w${dialogText(itemNameForID(itemID))}\`\`|left|${itemID}|`,
      ...(canEdit ? [`add_checkbox|mannequin_clear_${slot}|Clear ${slotName}|0|`] : []),
    ];
  });
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`w${dialogText(itemName)}\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    canEdit ? `add_text_input|mannequin_label|Label|${dialogText(mannequin.label)}|128|` : `add_textbox|${dialogText(mannequin.label)}|left|`,
    ...outfitLines,
    ...(canEdit ? ["add_checkbox|mannequin_clear_all|Clear all clothing|0|",
      "add_smalltext|Use a clothing item on this Mannequin to transfer one copy into its matching slot. Clearing returns clothing to your backpack.|",
      "end_dialog|mannequin_edit|Cancel|Update|"] : ["add_smalltext|You need access to change this mannequin.|", "end_dialog|mannequin_view||Close|"]),
  ].join("\n");
}

export function buildVendingDialog(
  tile, x, y, itemName = "Vending Machine", displayedItemName = "nothing",
  { world = null, inventory = new Map(), playerUserID = 1 } = {},
) {
  if (!isVendingTile(tile)) return null;
  const vending = sanitizeVendingExtra(tile.extra);
  const owner = !vendingOwnerPermission(world, tile, playerUserID);
  const lines = [
    "set_default_color|`o",
    `add_label_with_icon|big|${dialogText(itemName)}|left|${tile.fg}|`,
    `embed_data|tilex|${x}`, `embed_data|tiley|${y}`,
    `add_textbox|${vending.stock} ${dialogText(displayedItemName)} in the machine.|left|`,
  ];
  if (!owner) return buildVendingBuyerDialog(world, tile, x, y, { inventory });
  if (!vending.itemID && !vending.stock) lines.push("add_item_picker|stockitem|Put an item in|Choose an item from your backpack!|");
  else {
    if ((inventory.get(vending.itemID) ?? 0) > 0 && vending.stock < vendingStockLimit(tile)) lines.push("add_button|addstocks|Add backpack stock|noflags|0|0|");
    lines.push("add_button|pullstocks|Empty the machine|noflags|0|0|",
      `add_text_input|setprice|Price|${Math.abs(vending.price)}|5|`,
      `add_checkbox|chk_peritem|World Locks per Item|${vending.price >= 0 ? 1 : 0}|`,
      `add_checkbox|chk_perlock|Items per World Lock|${vending.price < 0 ? 1 : 0}|`,
      "add_smalltext|A price of 0 disables sales.|");
  }
  lines.push(`add_textbox|Earned: ${vending.worldLockCount} World Locks.|left|`);
  if (vending.worldLockCount) lines.push("add_button|withdraw|Withdraw World Locks|noflags|0|0|");
  if (tile.fg === 2978) lines.push("add_button|upgradedigital|Upgrade to DigiVend (4000 gems)|noflags|0|0|");
  return [...lines, `end_dialog|vending_edit|Close|${vending.itemID ? "Update" : ""}|`].join("\n");
}

export function buildDisplayShelfDialog(
  tile, x, y, itemName = "Display Shelf", displayedNames = [],
  { world = null, playerUserID = 1 } = {},
) {
  if (!isDisplayShelfTile(tile)) return null;
  const shelf = sanitizeDisplayShelfExtra(tile.extra);
  const access = tileEditPermission(world, tile, { playerUserID }).accepted;
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|${dialogText(itemName)}|left|${tile.fg}|`,
    `embed_data|tilex|${x}`, `embed_data|tiley|${y}`,
    ...DISPLAY_SHELF_PICKER_ORDER.map((slot, index) => access
      ? `add_item_picker|replace${slot + 1}|Item ${index + 1}: ${dialogText(displayedNames[slot] ?? "empty")}|Select an item from your backpack|`
      : `add_label_with_icon|small|Item ${index + 1}: ${dialogText(displayedNames[slot] ?? "empty")}|left|${shelf.itemIDs[slot]}|`),
    ...(access && shelf.itemIDs.some(id => id > 0) ? ["add_button|remove|Take All Items|noflags|0|0|"] : []),
    `end_dialog|${access ? "display_shelf_edit" : "display_shelf_view"}|Okay||`,
  ].join("\n");
}

export function buildStorageDialog(
  tile,
  x,
  y,
  itemName = "Storage Box",
  itemNameForID = () => "unknown item",
) {
  if (!isStorageTile(tile)) return null;
  const storage = sanitizeStorageExtra(tile.extra);
  const lines = storage.contents.length === 0
    ? ["add_smalltext|This local storage box is empty.|left|"]
    : storage.contents.map(
        ({ itemID, amount }, index) =>
          `add_button_with_icon|storage_stack_${index}|${dialogText(itemNameForID(itemID))}|frame|${itemID}|${amount}|`,
      );
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`w${dialogText(itemName)}\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    ...lines,
    ...(storage.contents.length ? ["add_button_with_icon||END_LIST|noflags|0||"] : []),
    `add_smalltext|${storage.contents.length}/${storageStackCapacity(tile.fg)} stacks used.|`,
    "add_item_picker|storage_pick|Deposit item|Choose an item to store|",
    "add_smalltext|Live fish cannot be deposited here.|",
    "add_smalltext|Depositing the last copy of a worn item also unequips it.|",
    "add_smalltext|Only the World Lock owner can use this storage.|",
    tile.fg === UNTRADE_A_BOX_ITEM_ID
      ? "add_smalltext|Only untradeable items can be stored here. Remove every Untrade-a-Box before removing the World Lock.|"
      : "add_smalltext|Untradeable items cannot be deposited here.|",
    "end_dialog|storage_edit|Close||",
  ].join("\n");
}

export function buildAudioGearDialog(
  tile,
  x,
  y,
  itemName = "Audio Gear",
) {
  if (!isAudioGearTile(tile)) return null;
  const audio = sanitizeAudioGearExtra(tile.extra);
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`w${dialogText(itemName)}\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    `add_text_input|audio_notes|Notes|${dialogText(audio.notes)}|${MAX_AUDIO_GEAR_NOTE_BYTES}|`,
    "add_smalltext|Up to five 3-character notes: instrument B/D/E/F/G/P/S/T/V/L, note A-G or a-g, then #, b, or -.|",
    `add_text_input|audio_volume_raw|Raw volume / attenuation|${audio.volumeRaw}|3|`,
    `add_smalltext|The exact record stores an unsigned value from 0-${MAX_AUDIO_GEAR_RAW_VALUE}; zero is the client constructor default.|`,
    "end_dialog|audio_gear_edit|Cancel|Update|",
  ].join("\n");
}

export function buildPathMarkerDialog(
  tile,
  x,
  y,
  itemName = "Path Marker",
  { world = null, playerUserID = LOCAL_OWNER_USER_ID } = {},
) {
  if (!isPathMarkerTile(tile)) return null;
  if (world && !tileEditPermission(world, tile, { playerUserID }).accepted) return buildProtectedTextTileView(tile, itemName, "path_marker_view");
  const marker = sanitizePathMarkerExtra(tile.extra);
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`wEdit ${dialogText(itemName)}\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    `add_text_input|marker_id|ID|${dialogText(marker.id)}|${MAX_PATH_MARKER_ID_BYTES}|`,
    "add_smalltext|Enter an ID. You can use this as a destination for Doors; this marker cannot be activated as an outbound Door.|",
    "end_dialog|path_marker_edit|Cancel|Update|",
  ].join("\n");
}

function phoneBoothOutfitLines(clothing, itemNameForID) {
  const populated = clothing
    .map((itemID) => itemID === 0 ? null : itemNameForID(itemID))
    .filter(Boolean);
  return populated.length === 0
    ? []
    : [
        "add_smalltext|This Phone Booth contains a neatly folded outfit:|left|",
        ...populated.map(
          (name) => `add_smalltext| - ${dialogText(name)}|left|`,
        ),
      ];
}

export function buildPhoneBoothDialog(
  tile,
  x,
  y,
  itemName = "Phone Booth",
  itemNameForID = () => "unknown clothing",
  { world = null, playerUserID = 1 } = {},
) {
  if (!isPhoneBoothTile(tile)) return null;
  const booth = sanitizeDressupExtra(tile.extra, {
    foregroundID: PHONE_BOOTH_ITEM_ID,
  });
  const outfitLines = phoneBoothOutfitLines(
    booth.clothing,
    itemNameForID,
  );
  const empty = outfitLines.length === 0;
  const owner = !phoneBoothPermission(world, tile, playerUserID);
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`w${dialogText(itemName)}\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    ...(empty
      ? ["add_smalltext|This Phone Booth is empty. Stand on it and punch it to store your current outfit.|left|"]
      : outfitLines),
    ...(!empty && owner
      ? ["add_button|phone_booth_clear|`wTake All Items``|noflags|0|0|"]
      : []),
    ...(!owner ? ["add_smalltext|Only the world owner can use this Phone Booth.|left|"] : []),
    `end_dialog|${owner ? "phone_booth_edit" : "phone_booth_view"}|Close||`,
  ].join("\n");
}

export function buildPhoneBoothSwapDialog(
  tile,
  x,
  y,
  itemName = "Phone Booth",
  itemNameForID = () => "unknown clothing",
) {
  if (!isPhoneBoothTile(tile)) return null;
  const booth = sanitizeDressupExtra(tile.extra, {
    foregroundID: PHONE_BOOTH_ITEM_ID,
  });
  const outfitNames = booth.clothing
    .filter((itemID) => itemID !== 0)
    .map((itemID) => dialogText(itemNameForID(itemID)));
  const prompt = outfitNames.length === 0
    ? "Take off your current outfit and leave it inside this Phone Booth?"
    : `Take off your current outfit and put on: ${outfitNames.join(", ")}?`;
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`w${dialogText(itemName)}\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    `add_textbox|${dialogText(prompt)}|left|`,
    "add_button|phone_booth_confirm_swap|`2Yes``|noflags|0|0|",
    "end_dialog|phone_booth_swap|No||",
  ].join("\n");
}

export function canEditXenonite(world, tile, { playerUserID = LOCAL_OWNER_USER_ID } = {}) {
  if (!world || !isXenoniteTile(tile) || !Number.isInteger(playerUserID) || playerUserID < 1) return false;
  const lock = governingLock(world, tile);
  // GTopia PlayerHasAccessOnTile uses lock owner/listed access for this dialog;
  // public building alone does not grant world-power administration.
  return !lock || hasDirectLockAccess(lock, playerUserID);
}

export function buildXenoniteDialog(tile, x, y, itemName = "Xenonite Crystal", { world = null, playerUserID = LOCAL_OWNER_USER_ID } = {}) {
  if (!isXenoniteTile(tile)) return null;
  const flags = tile.extra?.flags ?? 0;
  const flags2 = tile.extra?.flags2 ?? 0;
  const editable = !world || canEditXenonite(world, tile, { playerUserID });
  const checkbox = (name, label, checked) =>
    editable ? `add_checkbox|${name}|${label}|${checked ? 1 : 0}|`
      : `add_smalltext|${label}: ${checked ? "Yes" : "No"}|left|`;
  return [
    "set_default_color|`o",
    `add_label_with_icon|big|\`w${dialogText(itemName)}\`\`|left|${tile.fg}|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    "add_smalltext|Grant or block powers for the whole local world. Unchecked powers follow equipped items.|",
    checkbox("checkbox_force_dbl", "Force Double Jump", flags & XENONITE_FLAGS.FORCE_DOUBLE_JUMP),
    checkbox("checkbox_block_dbl", "Block Double Jump", flags & XENONITE_FLAGS.BLOCK_DOUBLE_JUMP),
    checkbox("checkbox_force_hig", "Force High Jump", flags & XENONITE_FLAGS.FORCE_HIGH_JUMP),
    checkbox("checkbox_block_hig", "Block High Jump", flags & XENONITE_FLAGS.BLOCK_HIGH_JUMP),
    checkbox("checkbox_force_asb", "Force Heat Resist", flags2 & XENONITE_FLAGS_2.FORCE_HEAT_RESISTANCE),
    checkbox("checkbox_block_asb", "Block Heat Resist", flags2 & XENONITE_FLAGS_2.BLOCK_HEAT_RESISTANCE),
    checkbox("checkbox_force_pun", "Force Strong Punch", flags & XENONITE_FLAGS.FORCE_STRONG_PUNCH),
    checkbox("checkbox_block_pun", "Block Strong Punch", flags & XENONITE_FLAGS.BLOCK_STRONG_PUNCH),
    checkbox("checkbox_force_lng", "Force Long Punch", flags2 & XENONITE_FLAGS_2.FORCE_LONG_PUNCH),
    checkbox("checkbox_block_lng", "Block Long Punch", flags2 & XENONITE_FLAGS_2.BLOCK_LONG_PUNCH),
    checkbox("checkbox_force_spd", "Force Speedy", flags & XENONITE_FLAGS.FORCE_SPEED),
    checkbox("checkbox_block_spd", "Block Speedy", flags & XENONITE_FLAGS.BLOCK_SPEED),
    checkbox("checkbox_force_lngb", "Force Long Build", flags2 & XENONITE_FLAGS_2.FORCE_LONG_BUILD),
    checkbox("checkbox_block_lngb", "Block Long Build", flags2 & XENONITE_FLAGS_2.BLOCK_LONG_BUILD),
    checkbox("checkbox_block_pwr", "Block Use of Powerups", flags2 & XENONITE_FLAGS_2.BLOCK_TEMPORARY_POWERUPS),
    editable ? "end_dialog|xenonite_edit|Cancel|Update|" : "end_dialog|xenonite_edit||Close|",
  ].join("\n");
}

function dialogTile(world, fields) {
  const x = integerCoordinate(fields?.tilex);
  const y = integerCoordinate(fields?.tiley);
  if (x === null || y === null) return { tile: null, x, y };
  return { tile: world?.tileAt?.(x, y) ?? null, x, y };
}

function uint32DialogField(value, maximum = 0xffff_ffff) {
  if (typeof value === "number") {
    return Number.isInteger(value) && value >= 0 && value <= maximum
      ? value
      : null;
  }
  if (typeof value !== "string" || !/^\d{1,10}\|*$/.test(value)) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed <= maximum ? parsed : null;
}

function dialogButton(value) {
  return typeof value === "string" ? value.replace(/\|+$/u, "") : "";
}

export function applyDoorDialogReturn(world, fields, options = {}) {
  const { tile, x, y } = dialogTile(world, fields);
  if (
    !tile ||
    (tile.fg !== SUNGATE_ID && !DOOR_ITEM_IDS.has(tile.fg) && !PORTAL_ITEM_IDS.has(tile.fg))
  ) {
    return { changed: false, accepted: false, reason: "door-gone", x, y };
  }

  if (["Cancel", "Close"].includes(dialogButton(fields?.buttonClicked))) return { accepted: true, changed: false, reason: "tile-edit-cancelled", x, y };
  const permission = tileEditPermission(world, tile, options);
  if (!permission.accepted) return { ...permission, changed: false, x, y };
  const destination = normalizeDoorDestination(fields?.door_target ?? "");
  const passwordDoor = PASSWORD_DOOR_ITEM_IDS.has(tile.fg);
  const id = (passwordDoor ? normalizeDoorPassword : normalizeDoorID)(fields?.door_id ?? "");
  const open = boolField(fields?.checkbox_locked);
  if (destination === null || id === null || open === null) {
    return { changed: false, accepted: false, reason: "invalid-door-fields", x, y };
  }

  if (
    !passwordDoor && id !== "" &&
    world.tiles.some(
      (candidate) =>
        candidate !== tile &&
        destinationIDForTile(candidate) === id,
    )
  ) {
    return { changed: false, accepted: false, reason: "duplicate-door-id", x, y };
  }

  const previous = sanitizeDoorExtra(tile.extra, { foregroundID: tile.fg });
  const next = sanitizeDoorExtra({
    label: normalizeDoorLabel(fields?.door_name ?? ""),
    destination,
    id,
    flags: open
      ? previous.flags & ~TILE_EXTRA_DOOR_LOCKED
      : previous.flags | TILE_EXTRA_DOOR_LOCKED,
  }, { foregroundID: tile.fg });
  const changed = JSON.stringify(previous) !== JSON.stringify(next);
  tile.extra = next;
  return { changed, accepted: true, reason: "door-updated", x, y };
}

export function applyWorldLockDialogReturn(world, fields, { playerUserID = LOCAL_OWNER_USER_ID } = {}) {
  const { tile, x, y } = dialogTile(world, fields);
  if (!isWorldLockTile(tile)) {
    return { changed: false, accepted: false, reason: "lock-gone", x, y };
  }
  if (!ownsLock(tile, playerUserID)) return { changed: false, accepted: false, reason: "lock-owner-required", x, y };
  if (["Cancel", "Close"].includes(fields?.buttonClicked)) return { changed: false, accepted: false, reason: "lock-edit-cancelled", x, y };
  const areaLock = isAreaLockItemID(tile.fg);
  const reapply = fields?.buttonClicked === "lock_reapply";
  if (reapply && !areaLock) return { changed: false, accepted: false, reason: "not-area-lock", x, y };
  const isPublic = Object.hasOwn(fields, "checkbox_public") ? boolField(fields.checkbox_public) : reapply ? Boolean(tile.flags & TILE_FLAG_OPEN_TO_PUBLIC) : null;
  const ignoreEmpty = Object.hasOwn(fields, "checkbox_ignore") ? boolField(fields.checkbox_ignore) : Boolean(tile.extra?.settings & LOCK_SETTING_IGNORE_EMPTY);
  const builderSettings = tile.fg === 4994 ? [["checkbox_buildonly", 0x40], ["checkbox_admins", 0x80]].map(([field, bit]) => [bit, Object.hasOwn(fields, field) ? boolField(fields[field]) : Boolean(tile.extra?.settings & bit)]) : [];
  if (isPublic === null || (areaLock && ignoreEmpty === null) || builderSettings.some(([, value]) => value === null)) return { changed: false, accepted: false, reason: "invalid-lock-fields", x, y };
  const previousFlags = tile.flags & 0xffff;
  const previousSettings = tile.extra?.settings ?? 0;
  const music = areaLock ? null : planWorldMusicSettings(tile.extra, fields);
  if (!areaLock && !music) return { changed: false, accepted: false, reason: "invalid-music-settings", x, y };
  tile.flags = isPublic ? previousFlags | TILE_FLAG_OPEN_TO_PUBLIC : previousFlags & ~TILE_FLAG_OPEN_TO_PUBLIC;
  tile.extra = music?.extra ?? sanitizeWorldLockExtra(tile.extra);
  if (areaLock) tile.extra.settings = ignoreEmpty ? tile.extra.settings | LOCK_SETTING_IGNORE_EMPTY : tile.extra.settings & ~LOCK_SETTING_IGNORE_EMPTY;
  for (const [bit, value] of builderSettings) tile.extra.settings = value ? tile.extra.settings | bit : tile.extra.settings & ~bit;
  const settingsChanged = tile.flags !== previousFlags || tile.extra.settings !== previousSettings || music?.changed === true;
  if (reapply) {
    const applied = applyAreaLockOwnership(world, x, y);
    return {
      changed: settingsChanged || applied.changedTileIndices.length > 0,
      accepted: applied.accepted,
      reason: applied.reason,
      x,
      y,
      affectedTileIndices: applied.changedTileIndices,
      lockedTileIndices: applied.lockedTileIndices,
    };
  }
  return {
    changed: settingsChanged,
    accepted: true,
    reason: "lock-updated",
    x,
    y,
    affectedTileIndices: [],
  };
}

export function applyLockAccessDialogReturn(world, fields, { playerUserID = LOCAL_OWNER_USER_ID } = {}) {
  const { tile, x, y } = dialogTile(world, fields);
  if (fields?.buttonClicked !== "lock_remove_access") {
    return { accepted: false, changed: false, reason: "lock-access-cancelled", x, y };
  }
  return { ...removeOwnLockAccess(tile, playerUserID), x, y };
}

export function applySignDialogReturn(world, fields, options = {}) {
  const { tile, x, y } = dialogTile(world, fields);
  if (!isSignTile(tile)) {
    return { changed: false, accepted: false, reason: "sign-gone", x, y };
  }
  if (["Cancel", "Close"].includes(dialogButton(fields?.buttonClicked))) return { accepted: true, changed: false, reason: "tile-edit-cancelled", x, y };
  const permission = tileEditPermission(world, tile, options);
  if (!permission.accepted) return { ...permission, changed: false, x, y };
  const previous = sanitizeSignExtra(tile.extra);
  const next = sanitizeSignExtra({ text: normalizeSignText(fields?.sign_text ?? "") });
  tile.extra = next;
  return {
    changed: previous.text !== next.text,
    accepted: true,
    reason: "sign-updated",
    x,
    y,
  };
}

export function applyDisplayBlockDialogReturn(world, fields, options = {}) {
  const { tile, x, y } = dialogTile(world, fields);
  const reject = reason => ({ accepted: false, changed: false, reason, x, y });
  if (!isDisplayBlockTile(tile)) return reject("display-block-gone");
  const depositing = fields.dialog_name === "displayblock_put";
  if (!depositing && fields.buttonClicked !== "Pick it up") return { accepted: true, changed: false, reason: "display-closed", x, y };
  const result = planDisplayBlockTransfer(world, tile, options.inventory, {
    ...options, putItemID: depositing ? Number(fields.put) : null,
  });
  if (!result.accepted) return { ...result, x, y };
  if (result.changed) {
    tile.extra = result.extra;
    options.inventory.clear();
    for (const [id, count] of result.inventory) options.inventory.set(id, count);
  }
  return { ...result, x, y };
}

export function applyPaintingEaselDialogReturn(
  world,
  fields,
  { itemLookup = null } = {},
) {
  const { tile, x, y } = dialogTile(world, fields);
  if (!isPaintingEaselTile(tile)) {
    return {
      changed: false,
      accepted: false,
      reason: "painting-easel-gone",
      x,
      y,
    };
  }
  const displayedItemID = uint32DialogField(
    fields?.painting_item_id,
    MAX_PINNED_PAINTING_ITEM_ID,
  );
  if (displayedItemID === null) {
    return {
      changed: false,
      accepted: false,
      reason: "invalid-painting-easel-fields",
      x,
      y,
    };
  }
  if (
    displayedItemID !== 0 &&
    !itemLookup?.byID?.get?.(displayedItemID)
  ) {
    return {
      changed: false,
      accepted: false,
      reason: "invalid-painting-item",
      x,
      y,
    };
  }
  return {
    ...setPaintingEaselDisplayItem(tile, displayedItemID, { itemLookup }),
    x,
    y,
  };
}

export function applyBulletinDialogReturn(world, fields, { playerDisplayName = "OfflineScientist" } = {}) {
  const { tile, x, y } = dialogTile(world, fields);
  if (!isBulletinTile(tile)) {
    return {
      changed: false,
      accepted: false,
      reason: "bulletin-gone",
      x,
      y,
    };
  }
  const clear = optionalCheckbox(fields?.checkbox_clear);
  if (clear === null) {
    return {
      changed: false,
      accepted: false,
      reason: "invalid-bulletin-fields",
      x,
      y,
    };
  }
  const previous = sanitizeBulletinExtra(tile.extra);
  const message = normalizeSignText(fields?.bulletin_message ?? "");
  const posts = clear ? [] : [...previous.posts];
  if (message !== "") {
    posts.push({ author: playerDisplayName || "OfflineScientist", message });
  }
  tile.extra = sanitizeBulletinExtra({ posts });
  return {
    changed: JSON.stringify(previous) !== JSON.stringify(tile.extra),
    accepted: true,
    reason: "bulletin-updated",
    x,
    y,
  };
}

export function applyMannequinDialogReturn(
  world,
  fields,
  options = {},
) {
  const { itemLookup = world?.itemLookup ?? null, inventory } = options;
  const { tile, x, y } = dialogTile(world, fields);
  if (!isMannequinTile(tile)) {
    return {
      changed: false,
      accepted: false,
      reason: "mannequin-gone",
      x,
      y,
    };
  }
  if (!mannequinAccess(world, tile, options.playerUserID)) return { accepted: false, changed: false, reason: "mannequin-access-required", x, y };
  if (["Cancel", "Close", "No"].includes(fields.buttonClicked)) return { accepted: false, changed: false, reason: "mannequin-cancelled", x, y };
  if (fields.dialog_name === "mannequin_put") {
    if (fields.buttonClicked !== "Yes") return { accepted: false, changed: false, reason: "mannequin-cancelled", x, y };
    const result = planMannequinTransfer(world, tile, inventory, { ...options, putItemID: Number(fields.put) });
    if (!result.accepted) return { ...result, x, y };
    tile.extra = result.extra;
    inventory.clear(); for (const [id, count] of result.inventory) inventory.set(id, count);
    return { ...result, x, y };
  }
  const context = { itemLookup, foregroundID: tile.fg };
  const previous = sanitizeMannequinExtra(tile.extra, context);
  const clearAll = optionalCheckbox(fields?.mannequin_clear_all);
  const clearSlots = CLOTHING_SLOTS.map((slot) =>
    optionalCheckbox(fields?.[`mannequin_clear_${slot}`]));
  if (clearAll === null || clearSlots.some((clear) => clear === null)) {
    return {
      changed: false,
      accepted: false,
      reason: "invalid-mannequin-fields",
      x,
      y,
    };
  }
  let next = previous;
  const returns = [];
  for (let bodyPart = 0; bodyPart < CLOTHING_SLOTS.length; bodyPart += 1) {
    if (!clearAll && !clearSlots[bodyPart]) continue;
    if (previous.clothing[bodyPart]) returns.push(bodyPart);
    next = clearMannequinSlot(next, bodyPart, context).extra;
  }
  if (returns.length) {
    const result = planMannequinTransfer(world, tile, inventory, { ...options, clearSlots: returns });
    if (!result.accepted) return { ...result, x, y };
    next = result.extra;
    inventory.clear(); for (const [id, count] of result.inventory) inventory.set(id, count);
  }
  tile.extra = sanitizeMannequinExtra({
    ...next,
    label: normalizeSignText(fields?.mannequin_label ?? ""),
  }, context);
  return {
    changed: JSON.stringify(previous) !== JSON.stringify(tile.extra),
    accepted: true,
    reason: "mannequin-updated",
    inventoryChanged: returns.length > 0,
    x,
    y,
  };
}

export function applyVendingDialogReturn(world, fields, options = {}) {
  const { tile, x, y } = dialogTile(world, fields);
  if (!isVendingTile(tile)) return { accepted: false, changed: false, reason: "vending-gone", x, y };
  if (!["Cancel", "Close"].includes(String(fields.buttonClicked ?? "").replace(/\|+$/, "")) &&
      options.requireStanding && !vendingStanding(x, y, options.playerX, options.playerY)) {
    return { accepted: false, changed: false, reason: "vending-too-far", x, y };
  }
  const result = planVendingOwnerAction(world, tile, fields, options.inventory, options);
  if (result.accepted && result.changed) {
    tile.extra = result.extra;
    if (result.inventoryChanged) {
      options.inventory.clear();
      for (const [id, count] of result.inventory) options.inventory.set(id, count);
    }
  }
  return { ...result, x, y };
}

export function applyDisplayShelfDialogReturn(world, fields, options = {}) {
  const { tile, x, y } = dialogTile(world, fields);
  const result = planDisplayShelfTransfer(world, tile, fields, options.inventory, options);
  if (result.accepted && result.changed) {
    tile.extra = result.extra;
    options.inventory.clear();
    for (const [id, count] of result.inventory) options.inventory.set(id, count);
  }
  return { ...result, x, y };
}

export function applyStorageDialogReturn(
  world,
  fields,
  {
    inventory = null,
    itemLookup = null,
    isInventorySafeItem = () => false,
    maximumInventoryEntries = MAX_INVENTORY_ENTRIES,
    protectedItemIDs = new Set([18, 32]),
    playerUserID = LOCAL_OWNER_USER_ID,
    playerClothing = null,
  } = {},
) {
  const { tile, x, y } = dialogTile(world, fields);
  if (!isStorageTile(tile)) {
    return { changed: false, accepted: false, reason: "storage-gone", x, y };
  }
  if (!(inventory instanceof Map) || !itemLookup?.byID?.get) {
    return {
      changed: false,
      accepted: false,
      reason: "storage-missing-context",
      x,
      y,
    };
  }
  const action = dialogButton(fields?.buttonClicked);
  if (action !== "storage_deposit" && action !== "storage_withdraw") {
    return {
      changed: false,
      accepted: true,
      inventoryChanged: false,
      reason: "storage-closed",
      x,
      y,
    };
  }
  if (worldLockTile(world)?.tile.extra?.ownerUserID !== playerUserID || !playerUserID) {
    return { changed: false, accepted: false, reason: "storage-owner-only", x, y };
  }
  const itemID = uint32DialogField(fields?.storage_item_id, 0xffff);
  const amount = uint32DialogField(
    fields?.storage_amount,
    MAX_LOCAL_STORAGE_AMOUNT,
  );
  if (itemID === null || itemID === 0 || amount === null || amount === 0) {
    return {
      changed: false,
      accepted: false,
      reason: "invalid-storage-fields",
      x,
      y,
    };
  }
  const item = itemLookup.byID.get(itemID);
  if (!item || !isInventorySafeItem(item)) {
    return {
      changed: false,
      accepted: false,
      reason: "storage-item-unsafe",
      x,
      y,
    };
  }
  const protectedIDs = protectedItemIDs instanceof Set
    ? protectedItemIDs
    : new Set(protectedItemIDs ?? []);
  if (action === "storage_deposit" && protectedIDs.has(itemID)) {
    return {
      changed: false,
      accepted: false,
      reason: "storage-protected-item",
      x,
      y,
    };
  }

  if (action === "storage_deposit" && tile.fg !== UNTRADE_A_BOX_ITEM_ID && isUntradeableInventoryItem(item)) {
    return { changed: false, accepted: false, reason: "storage-untradeable-item", x, y };
  }

  if (action === "storage_deposit" && tile.fg === UNTRADE_A_BOX_ITEM_ID && !isUntradeableInventoryItem(item)) {
    return { changed: false, accepted: false, reason: "storage-tradeable-item", x, y };
  }
  if (action === "storage_deposit" && item.type === 64) {
    return { changed: false, accepted: false, reason: "storage-live-fish", x, y };
  }

  const storage = sanitizeStorageExtra(tile.extra);
  let entryIndex = storage.contents.findIndex(
    (entry) => entry.itemID === itemID && (action === "storage_deposit"
      ? entry.amount + amount <= MAX_LOCAL_STORAGE_AMOUNT
      : entry.amount >= amount),
  );
  if (action === "storage_withdraw" && fields?.storage_stack_index !== undefined) {
    entryIndex = uint32DialogField(fields.storage_stack_index, 89) ?? -1;
    if (storage.contents[entryIndex]?.itemID !== itemID) entryIndex = -1;
  }
  if (action === "storage_deposit") {
    const inventoryAmount = inventory.get(itemID) ?? 0;
    if (inventoryAmount < amount) {
      return {
        changed: false,
        accepted: false,
        reason: "storage-inventory-short",
        x,
        y,
      };
    }
    if (
      entryIndex === -1 &&
      storage.contents.length >= storageStackCapacity(tile.fg)
    ) {
      return {
        changed: false,
        accepted: false,
        reason: "storage-slots-full",
        x,
        y,
      };
    }
    if (entryIndex === -1) storage.contents.push({ itemID, amount });
    else storage.contents[entryIndex].amount += amount;
    if (inventoryAmount === amount) inventory.delete(itemID);
    else inventory.set(itemID, inventoryAmount - amount);
  } else {
    if (entryIndex === -1 || storage.contents[entryIndex].amount < amount) {
      return {
        changed: false,
        accepted: false,
        reason: "storage-missing-item",
        x,
        y,
      };
    }
    // Older local saves may contain fish even though new deposits reject
    // them. Recover one complete weight without splitting or merging fish.
    if (item.type === 64 && amount !== storage.contents[entryIndex].amount) {
      return { changed: false, accepted: false, reason: "storage-whole-fish-required", x, y };
    }
    if (item.type === 64 && inventory.has(itemID)) {
      return { changed: false, accepted: false, reason: "storage-fish-already-held", x, y };
    }
    const inventoryAmount = inventory.get(itemID) ?? 0;
    const legalInventoryStack = itemID === 18 || itemID === 32
      ? 1
      : Math.max(1, Math.min(MAX_LOCAL_STORAGE_AMOUNT, item.maxAmount));
    if (inventoryAmount + amount > legalInventoryStack) {
      return {
        changed: false,
        accepted: false,
        reason: "storage-inventory-stack-full",
        x,
        y,
      };
    }
    if (!inventory.has(itemID) && inventory.size >= maximumInventoryEntries) {
      return {
        changed: false,
        accepted: false,
        reason: "storage-inventory-full",
        x,
        y,
      };
    }
    inventory.set(itemID, inventoryAmount + amount);
    storage.contents[entryIndex].amount -= amount;
    if (storage.contents[entryIndex].amount === 0) {
      storage.contents.splice(entryIndex, 1);
    }
  }
  const equipment = action === "storage_deposit" && playerClothing !== null
    ? clothingAfterItemRemoval(playerClothing, itemID, inventory.get(itemID) ?? 0)
    : null;
  tile.extra = sanitizeStorageExtra(storage);
  return {
    changed: true,
    accepted: true,
    inventoryChanged: true,
    ...(equipment ? { playerClothing: equipment.clothing, clothingChanged: equipment.clothingChanged } : {}),
    reason: action === "storage_deposit"
      ? "storage-deposited"
      : "storage-withdrawn",
    x,
    y,
  };
}

export function applyAudioGearDialogReturn(world, fields) {
  const { tile, x, y } = dialogTile(world, fields);
  if (!isAudioGearTile(tile)) {
    return {
      changed: false,
      accepted: false,
      reason: "audio-gear-gone",
      x,
      y,
    };
  }
  const notes = normalizeAudioGearNotes(
    String(fields?.audio_notes ?? "").replace(/\|+$/u, ""),
  );
  const volumeRaw = uint32DialogField(
    fields?.audio_volume_raw,
    MAX_AUDIO_GEAR_RAW_VALUE,
  );
  if (notes === null || volumeRaw === null) {
    return {
      changed: false,
      accepted: false,
      reason: "invalid-audio-gear-fields",
      x,
      y,
    };
  }
  const previous = sanitizeAudioGearExtra(tile.extra);
  tile.extra = sanitizeAudioGearExtra({ notes, volumeRaw });
  return {
    changed: JSON.stringify(previous) !== JSON.stringify(tile.extra),
    accepted: true,
    reason: "audio-gear-updated",
    x,
    y,
  };
}

export function applyPathMarkerDialogReturn(world, fields, options = {}) {
  const { tile, x, y } = dialogTile(world, fields);
  if (!isPathMarkerTile(tile)) {
    return {
      changed: false,
      accepted: false,
      reason: "path-marker-gone",
      x,
      y,
    };
  }
  if (["Cancel", "Close"].includes(dialogButton(fields?.buttonClicked))) return { accepted: true, changed: false, reason: "tile-edit-cancelled", x, y };
  const permission = tileEditPermission(world, tile, options);
  if (!permission.accepted) return { ...permission, changed: false, x, y };
  const id = normalizePathMarkerID(
    String(fields?.marker_id ?? "").replace(/\|+$/u, ""),
  );
  if (id === null) {
    return {
      changed: false,
      accepted: false,
      reason: "invalid-path-marker-id",
      x,
      y,
    };
  }
  if (
    id !== "" &&
    world.tiles.some(
      (candidate) => candidate !== tile && destinationIDForTile(candidate) === id,
    )
  ) {
    return {
      changed: false,
      accepted: false,
      reason: "duplicate-destination-id",
      x,
      y,
    };
  }
  const previous = sanitizePathMarkerExtra(tile.extra);
  tile.extra = sanitizePathMarkerExtra({ id });
  return {
    changed: previous.id !== tile.extra.id,
    accepted: true,
    reason: "path-marker-updated",
    x,
    y,
  };
}

export function applyPhoneBoothDialogReturn(world, fields, options = {}) {
  const { tile, x, y } = dialogTile(world, fields);
  if (!isPhoneBoothTile(tile)) return { accepted: false, changed: false, reason: "phone-booth-gone", x, y };
  const action = dialogButton(fields?.buttonClicked);
  const takeAll = fields.dialog_name === "phone_booth_edit" && action === "phone_booth_clear";
  const swap = fields.dialog_name === "phone_booth_swap" && action === "phone_booth_confirm_swap";
  if (!takeAll && !swap) return { accepted: true, changed: false, reason: "phone-booth-cancelled", x, y };
  if (swap && options.requireStanding && !isWorldPositionOnTile(options.playerX, options.playerY, x, y))
    return { accepted: false, changed: false, reason: "phone-booth-not-standing", x, y };
  const result = planPhoneBoothTransfer(world, tile, options.inventory, { ...options, takeAll });
  if (result.accepted && result.changed) {
    tile.extra = result.extra;
    options.inventory.clear();
    for (const [id, count] of result.inventory) options.inventory.set(id, count);
  }
  return { ...result, x, y };
}

export function applyXenoniteDialogReturn(world, fields, options = {}) {
  const { tile, x, y } = dialogTile(world, fields);
  if (!isXenoniteTile(tile)) {
    return { changed: false, accepted: false, reason: "xenonite-gone", x, y };
  }
  if (!canEditXenonite(world, tile, options)) return { changed: false, accepted: false, reason: "xenonite-access-required", x, y };
  if (!/^Update\|*$/u.test(fields.buttonClicked ?? "")) return { changed: false, accepted: false, reason: "not-submitted", x, y };

  const pairs = [
    ["checkbox_force_dbl", "checkbox_block_dbl", XENONITE_FLAGS.FORCE_DOUBLE_JUMP, XENONITE_FLAGS.BLOCK_DOUBLE_JUMP, 1],
    ["checkbox_force_hig", "checkbox_block_hig", XENONITE_FLAGS.FORCE_HIGH_JUMP, XENONITE_FLAGS.BLOCK_HIGH_JUMP, 1],
    ["checkbox_force_pun", "checkbox_block_pun", XENONITE_FLAGS.FORCE_STRONG_PUNCH, XENONITE_FLAGS.BLOCK_STRONG_PUNCH, 1],
    ["checkbox_force_spd", "checkbox_block_spd", XENONITE_FLAGS.FORCE_SPEED, XENONITE_FLAGS.BLOCK_SPEED, 1],
    ["checkbox_force_asb", "checkbox_block_asb", XENONITE_FLAGS_2.FORCE_HEAT_RESISTANCE, XENONITE_FLAGS_2.BLOCK_HEAT_RESISTANCE, 2],
    ["checkbox_force_lng", "checkbox_block_lng", XENONITE_FLAGS_2.FORCE_LONG_PUNCH, XENONITE_FLAGS_2.BLOCK_LONG_PUNCH, 2],
    ["checkbox_force_lngb", "checkbox_block_lngb", XENONITE_FLAGS_2.FORCE_LONG_BUILD, XENONITE_FLAGS_2.BLOCK_LONG_BUILD, 2],
  ];
  let flags = 0;
  let flags2 = 0;
  for (const [forceName, blockName, forceBit, blockBit, byteIndex] of pairs) {
    const force = optionalCheckbox(fields?.[forceName]);
    const block = optionalCheckbox(fields?.[blockName]);
    if (force === null || block === null) {
      return { changed: false, accepted: false, reason: "invalid-xenonite-fields", x, y };
    }
    const selected = force ? forceBit : block ? blockBit : 0;
    if (byteIndex === 1) flags |= selected;
    else flags2 |= selected;
  }
  const blockPowerups = optionalCheckbox(fields?.checkbox_block_pwr);
  if (blockPowerups === null) {
    return { changed: false, accepted: false, reason: "invalid-xenonite-fields", x, y };
  }
  if (blockPowerups) flags2 |= XENONITE_FLAGS_2.BLOCK_TEMPORARY_POWERUPS;

  const previous = { flags: tile.extra?.flags ?? 0, flags2: tile.extra?.flags2 ?? 0 };
  tile.extra = {
    flags: flags & 0xff,
    flags2: (
      (previous.flags2 & ~XENONITE_FLAGS_2_KNOWN_MASK) |
      flags2
    ) >>> 0,
  };
  return {
    changed:
      previous.flags !== tile.extra.flags || previous.flags2 !== tile.extra.flags2,
    accepted: true,
    reason: "xenonite-updated",
    x,
    y,
  };
}

export function applyInteractiveDialogReturn(world, fields, options = {}) {
  if (['portrait_edit', 'portrait_expression'].includes(fields?.dialog_name)) return applyPortraitDialogReturn(world, fields, options);
  if (fields?.dialog_name === 'silkworm_edit') return applySilkwormDialogReturn(world, fields, options);
  if (MECHANICAL_DIALOG_NAMES.has(fields?.dialog_name)) return applyMechanicalDialogReturn(world, fields, options);
  if (fields?.dialog_name === "door_edit") {
    return applyDoorDialogReturn(world, fields, options);
  }
  if (fields?.dialog_name === "lock_edit") {
    return applyWorldLockDialogReturn(world, fields, options);
  }
  if (fields?.dialog_name === "lock_view") {
    return applyLockAccessDialogReturn(world, fields, options);
  }
  if (fields?.dialog_name === "sign_edit") {
    return applySignDialogReturn(world, fields, options);
  }
  if (["displayblock_edit", "displayblock_put"].includes(fields?.dialog_name)) {
    return applyDisplayBlockDialogReturn(world, fields, options);
  }
  if (fields?.dialog_name === "painting_easel_edit") {
    return applyPaintingEaselDialogReturn(world, fields, options);
  }
  if (fields?.dialog_name === "bulletin_edit") {
    return applyBulletinDialogReturn(world, fields, options);
  }
  if (["mannequin_edit", "mannequin_put"].includes(fields?.dialog_name)) {
    return applyMannequinDialogReturn(world, fields, options);
  }
  if (fields?.dialog_name === "vending_upgrade") return applyVendingUpgrade(world, fields, options.vendingUpgradeContext, options);
  if (fields?.dialog_name === "vending_purchase") {
    const result = confirmVendingPurchase(world, fields, options.vendingQuote, options);
    if (result.accepted && result.changed) {
      world.tileAt(result.x, result.y).extra = result.extra;
      options.inventory.clear();
      for (const [id, count] of result.inventory) options.inventory.set(id, count);
    }
    return result;
  }
  if (fields?.dialog_name === "vending_edit") {
    return applyVendingDialogReturn(world, fields, options);
  }
  if (fields?.dialog_name === "display_shelf_edit") {
    return applyDisplayShelfDialogReturn(world, fields, options);
  }
  if (fields?.dialog_name === "storage_edit") {
    return applyStorageDialogReturn(world, fields, options);
  }
  if (fields?.dialog_name === "audio_gear_edit") {
    return applyAudioGearDialogReturn(world, fields);
  }
  if (fields?.dialog_name === "path_marker_edit") {
    return applyPathMarkerDialogReturn(world, fields, options);
  }
  if (
    fields?.dialog_name === "phone_booth_edit" ||
    fields?.dialog_name === "phone_booth_swap"
  ) {
    return applyPhoneBoothDialogReturn(world, fields, options);
  }
  if (fields?.dialog_name === "xenonite_edit") {
    return applyXenoniteDialogReturn(world, fields, options);
  }
  return { changed: false, accepted: false, reason: "unknown-dialog" };
}

export function parseDoorDestination(destination, currentWorldName) {
  const normalized = normalizeDoorDestination(destination);
  if (normalized === null) return null;
  const colon = normalized.indexOf(":");
  const worldName = colon === -1 ? normalized : normalized.slice(0, colon);
  const targetID = colon === -1 ? "" : normalized.slice(colon + 1);
  return {
    worldName: worldName || currentWorldName,
    targetID,
    exitsWorld: worldName === "EXIT",
  };
}

export function findDoorArrival(world, targetID = "") {
  if (targetID) {
    for (let index = 0; index < world.tiles.length; index += 1) {
      const tile = world.tiles[index];
      const marker = isPathMarkerTile(tile);
      const unlockedDoor =
        isDoorTile(tile) &&
        (tile.extra?.flags & TILE_EXTRA_DOOR_LOCKED) === 0;
      if ((!marker && !unlockedDoor) || destinationIDForTile(tile) !== targetID) {
        continue;
      }
      return {
        x: index % world.width,
        y: Math.floor(index / world.width),
        source: marker ? "path-marker" : "id",
      };
    }
  }
  const mainDoorIndex = world.tiles.findIndex(
    (candidate) => MAIN_DOOR_ITEM_IDS.has(candidate.fg),
  );
  if (mainDoorIndex !== -1) {
    return {
      x: mainDoorIndex % world.width,
      y: Math.floor(mainDoorIndex / world.width),
      source: "main-door",
    };
  }
  return {
    ...(typeof world.defaultSpawn === "function"
      ? world.defaultSpawn()
      : {
          x: Math.min(2, world.width - 1),
          y: Math.max(0, Math.floor(world.height / 2) - 2),
        }),
    source: "fallback",
  };
}

export function resolveDoorActivation(world, x, y, loadWorld, { playerUserID = LOCAL_OWNER_USER_ID, password = null, obeliskTimers, player, nowMs = Date.now() } = {}) {
  const tile = world?.tileAt?.(x, y);
  if (!isDoorTile(tile)) return { kind: "ignored", reason: "not-a-door" };
  if (MAIN_DOOR_ITEM_IDS.has(tile.fg)) return { kind: "exit" };
  if (tile.fg === SUNGATE_ID) {
    const entry = sungateEntry(world, obeliskTimers, x, y, player, nowMs);
    if (!entry.accepted) return { kind: "ignored", reason: entry.reason };
  }

  // Check the source before interpreting EXIT, loading another world, or
  // applying an empty portal's Main Door fallback.
  const lock = governingLock(world, tile);
  if ((tile.extra?.flags & TILE_EXTRA_DOOR_LOCKED) && lock &&
      !hasDirectLockAccess(lock, playerUserID) && !(lock.flags & TILE_FLAG_OPEN_TO_PUBLIC)) {
    return { kind: "ignored", reason: "door-locked" };
  }

  if (PASSWORD_DOOR_ITEM_IDS.has(tile.fg)) {
    const saved = sanitizeDoorExtra(tile.extra, { foregroundID: tile.fg }).id;
    if (!saved) return { kind: "ignored", reason: "password-not-set" };
    if (password === null) return { kind: "password", x, y };
    const entered = typeof password === "string" ? password.replace(/\|+$/u, "") : "";
    if (!/^[A-Za-z0-9]{1,24}$/u.test(entered) || entered.toUpperCase() !== saved) return { kind: "ignored", reason: "wrong-password" };
    if (!(tile.extra?.destination ?? "").trim()) return { kind: "ignored", reason: "password-empty-destination" };
  }

  if ((tile.extra?.destination ?? "").trim() === "") {
    if (tile.fg !== SUNGATE_ID && !PORTAL_ITEM_IDS.has(tile.fg)) {
      return { kind: "ignored", reason: "empty-destination" };
    }
    return {
      kind: "teleport",
      world,
      worldName: world.name,
      sameWorld: true,
      targetID: "",
      ...findDoorArrival(world),
    };
  }

  const destination = parseDoorDestination(tile.extra?.destination ?? "", world.name);
  if (!destination) return { kind: "ignored", reason: "invalid-destination" };
  if (destination.exitsWorld) return { kind: "exit" };

  const targetWorld =
    destination.worldName === world.name
      ? world
      : loadWorld?.(destination.worldName) ?? null;
  if (!targetWorld) return { kind: "ignored", reason: "world-unavailable" };
  const arrival = findDoorArrival(targetWorld, destination.targetID);
  return {
    kind: "teleport",
    world: targetWorld,
    worldName: targetWorld.name,
    sameWorld: targetWorld === world,
    targetID: destination.targetID,
    ...arrival,
  };
}

export function doorActivationFailureMessage(reason) {
  switch (reason) {
    case "sungate-too-far":
      return "Touch the Sungate to enter it.";
    case "sungate-uncharged":
      return "Activate seven Obelisks at once to power this Sungate.";
    case "door-locked":
      return "The door is locked.";
    case "password-not-set":
      return "No password has been set yet!";
    case "wrong-password":
      return "Wrong password!";
    case "password-empty-destination":
      return "The door opens! But nothing is behind it.";
    case "password-too-far":
      return "The door cannot hear the password from this distance.";
    case "password-prompt-expired":
      return "That password prompt expired. Use the door again.";
    case "empty-destination":
      return "Wrench this Door to set its local destination.";
    case "invalid-destination":
      return "This Door destination is invalid. Wrench it and use WORLD:ID or :ID.";
    case "world-unavailable":
      return "That Door's destination world is unavailable locally.";
    case "not-a-door":
      return "That entrance is no longer available.";
    default:
      return "That Door could not be activated locally.";
  }
}
