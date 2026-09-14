import {
  CLOTHING_ITEM_TYPE,
  CLOTHING_SLOTS,
  createClothingSlots,
} from "./wearable-effects.mjs";

// Exact Mac v5.55 ARM64 evidence:
// - item type 55 selects TileExtra discriminator 19 at 0x100aa3be4;
// - discriminator 19 writes a fixed 0x12-byte clothing array at
//   0x100aa103c..0x100aa106c and reads the same 0x12 bytes at
//   0x100aa16d4..0x100aa16f4.
export const DRESSUP_ITEM_TYPE = 55;
export const TILE_EXTRA_TYPE_DRESSUP = 19;
export const PHONE_BOOTH_ITEM_ID = 2208;
export const TRANSMUTABOOTH_ITEM_ID = 9170;
export const DRESSUP_ITEM_IDS = new Set([
  PHONE_BOOTH_ITEM_ID,
  TRANSMUTABOOTH_ITEM_ID,
]);

function emptyClothing() {
  return Array(CLOTHING_SLOTS.length).fill(0);
}

function rawClothing(value) {
  const source = value && typeof value === "object" ? value : {};
  if (Array.isArray(source.clothing)) return source.clothing;
  const clothing = source.clothing && typeof source.clothing === "object"
    ? source.clothing
    : source.outfit && typeof source.outfit === "object"
      ? source.outfit
      : source;
  return CLOTHING_SLOTS.map((slot) => clothing?.[slot]);
}

function validatedItemID(value, bodyPart, itemLookup) {
  if (!Number.isInteger(value) || value <= 0 || value > 0xffff) return 0;
  if (!itemLookup?.byID?.get) return value;
  const item = itemLookup.byID.get(value);
  return item?.type === CLOTHING_ITEM_TYPE && item.bodyPart === bodyPart
    ? value
    : 0;
}

export function isDressupItem(item) {
  return Boolean(
    item &&
      item.type === DRESSUP_ITEM_TYPE &&
      DRESSUP_ITEM_IDS.has(item.id),
  );
}

export function isPhoneBoothItem(item) {
  return Boolean(item?.id === PHONE_BOOTH_ITEM_ID && isDressupItem(item));
}

export function sanitizeDressupExtra(
  value = {},
  { foregroundID = PHONE_BOOTH_ITEM_ID, itemLookup = null } = {},
) {
  // Transmutabooth shares the mandatory discriminator-19 frame, but its real
  // transmutation state lives outside this record. Keep its map-safe record
  // empty instead of pretending that it is an outfit-swapping Phone Booth.
  if (foregroundID === TRANSMUTABOOTH_ITEM_ID) {
    return { clothing: emptyClothing() };
  }
  const clothing = rawClothing(value);
  return {
    clothing: CLOTHING_SLOTS.map((_, bodyPart) =>
      validatedItemID(clothing[bodyPart], bodyPart, itemLookup)),
  };
}

export function createDressupExtra(options = {}, context = {}) {
  return sanitizeDressupExtra(options, context);
}

export function serializeDressupExtra(value = {}, options = {}) {
  const dressup = sanitizeDressupExtra(value, options);
  const data = Buffer.alloc(1 + CLOTHING_SLOTS.length * 2);
  data.writeUInt8(TILE_EXTRA_TYPE_DRESSUP, 0);
  for (let index = 0; index < CLOTHING_SLOTS.length; index += 1) {
    data.writeUInt16LE(dressup.clothing[index], 1 + index * 2);
  }
  return data;
}

export function dressupClothingObject(value = {}, options = {}) {
  const { clothing } = sanitizeDressupExtra(value, options);
  return Object.fromEntries(
    CLOTHING_SLOTS.map((slot, index) => [slot, clothing[index]]),
  );
}

function checkedOutfit(
  itemIDs,
  { inventory, itemLookup, isInventorySafeItem },
) {
  if (!(inventory instanceof Map) || !itemLookup?.byID?.get) return null;
  const checked = [];
  for (let bodyPart = 0; bodyPart < CLOTHING_SLOTS.length; bodyPart += 1) {
    const itemID = itemIDs[bodyPart];
    if (!Number.isInteger(itemID) || itemID < 0 || itemID > 0xffff) return null;
    if (itemID === 0) {
      checked.push(0);
      continue;
    }
    const item = itemLookup.byID.get(itemID);
    if (
      item?.type !== CLOTHING_ITEM_TYPE ||
      item.bodyPart !== bodyPart ||
      !isInventorySafeItem?.(item) ||
      !Number.isInteger(inventory.get(itemID)) ||
      inventory.get(itemID) <= 0
    ) {
      return null;
    }
    checked.push(itemID);
  }
  return checked;
}

/**
 * Atomically exchange a Phone Booth's nine-item outfit with local player
 * clothing. Creative inventory stacks are deliberately not modified, but
 * every item that will be equipped or put on the wire must already be a
 * client-safe stack in that inventory.
 */
export function swapPhoneBoothOutfit(
  tile,
  playerClothing,
  { inventory = null, itemLookup = null, isInventorySafeItem = null } = {},
) {
  if (tile?.fg !== PHONE_BOOTH_ITEM_ID) {
    return {
      accepted: false,
      changed: false,
      clothingChanged: false,
      reason: "phone-booth-gone",
    };
  }
  const boothRaw = rawClothing(tile.extra);
  const playerSlots = createClothingSlots(playerClothing);
  const playerRaw = CLOTHING_SLOTS.map((slot) => playerSlots[slot]);
  const context = { inventory, itemLookup, isInventorySafeItem };
  const boothOutfit = checkedOutfit(boothRaw, context);
  const playerOutfit = checkedOutfit(playerRaw, context);
  if (!boothOutfit || !playerOutfit) {
    return {
      accepted: false,
      changed: false,
      clothingChanged: false,
      reason: "unsafe-or-missing-phone-booth-outfit",
    };
  }

  const nextPlayerClothing = Object.fromEntries(
    CLOTHING_SLOTS.map((slot, index) => [slot, boothOutfit[index]]),
  );
  const changed = playerOutfit.some(
    (itemID, index) => itemID !== boothOutfit[index],
  );
  tile.extra = { clothing: playerOutfit };
  return {
    accepted: true,
    changed,
    clothingChanged: changed,
    reason: changed ? "phone-booth-swapped" : "phone-booth-unchanged",
    playerClothing: nextPlayerClothing,
  };
}

export function clearPhoneBoothOutfit(tile) {
  if (tile?.fg !== PHONE_BOOTH_ITEM_ID) {
    return { accepted: false, changed: false, reason: "phone-booth-gone" };
  }
  const previous = rawClothing(tile.extra);
  const changed = previous.some((itemID) => itemID !== 0);
  tile.extra = { clothing: emptyClothing() };
  return {
    accepted: true,
    changed,
    reason: changed ? "phone-booth-cleared" : "phone-booth-empty",
  };
}

export function isWorldPositionOnTile(xPos, yPos, tileX, tileY) {
  return Boolean(
    Number.isFinite(xPos) &&
      Number.isFinite(yPos) &&
      Number.isInteger(tileX) &&
      Number.isInteger(tileY) &&
      xPos > 0 &&
      yPos > 0 &&
      Math.floor(xPos / 32) === tileX &&
      Math.floor(yPos / 32) === tileY,
  );
}
