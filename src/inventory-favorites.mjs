export const MAX_FAVORITE_ITEMS = 20;

export function normalizeFavoriteItemIDs(
  source = [],
  { maximum = MAX_FAVORITE_ITEMS } = {},
) {
  const values = source instanceof Set
    ? [...source]
    : Array.isArray(source)
      ? source
      : [];
  const limit = Number.isInteger(maximum)
    ? Math.max(0, Math.min(MAX_FAVORITE_ITEMS, maximum))
    : MAX_FAVORITE_ITEMS;
  if (limit === 0) return [];
  const seen = new Set();
  const itemIDs = [];
  for (const itemID of values) {
    if (
      !Number.isInteger(itemID) ||
      itemID < 1 ||
      itemID > 0xffff ||
      seen.has(itemID)
    ) {
      continue;
    }
    seen.add(itemID);
    itemIDs.push(itemID);
    if (itemIDs.length >= limit) break;
  }
  return itemIDs;
}

export function toggleFavoriteItem(
  source,
  itemID,
  { availableItemIDs = null } = {},
) {
  const itemIDs = normalizeFavoriteItemIDs(source);
  if (!Number.isInteger(itemID) || itemID < 1 || itemID > 0xffff) {
    return {
      accepted: false,
      changed: false,
      favorite: false,
      itemIDs,
      reason: "invalid-favorite-item",
    };
  }
  if (availableItemIDs instanceof Set && !availableItemIDs.has(itemID)) {
    return {
      accepted: false,
      changed: false,
      favorite: false,
      itemIDs,
      reason: "favorite-item-unavailable",
    };
  }
  const index = itemIDs.indexOf(itemID);
  if (index !== -1) {
    itemIDs.splice(index, 1);
    return {
      accepted: true,
      changed: true,
      favorite: false,
      itemIDs,
      reason: "favorite-removed",
    };
  }
  if (itemIDs.length >= MAX_FAVORITE_ITEMS) {
    return {
      accepted: false,
      changed: false,
      favorite: false,
      itemIDs,
      reason: "favorite-limit",
    };
  }
  itemIDs.push(itemID);
  return {
    accepted: true,
    changed: true,
    favorite: true,
    itemIDs,
    reason: "favorite-added",
  };
}

function dialogText(value, maximum = 96) {
  return String(value ?? "")
    .replace(/[^\x20-\x7e]/gu, "?")
    .replace(/[|\r\n]/gu, " ")
    .slice(0, maximum);
}

export function buildFavoriteItemsDialog(
  source,
  itemNameForID = (itemID) => `item ${itemID}`,
) {
  const itemIDs = normalizeFavoriteItemIDs(source);
  const rows = itemIDs.length === 0
    ? ["add_textbox|No items are favorited yet.|left|"]
    : itemIDs.flatMap((itemID) => [
        `add_label_with_icon|small|\`w${dialogText(itemNameForID(itemID))}\`\`|left|${itemID}|`,
        `add_smalltext|ID ${itemID}|left|`,
      ]);
  return [
    "set_default_color|`o",
    "add_label_with_icon|big|`wFavorited Items``|left|13814|",
    `add_smalltext|${itemIDs.length}/${MAX_FAVORITE_ITEMS} local favorites. Select an item in the backpack and use FAV or UNFAV to change this list.|`,
    "add_spacer|small|",
    ...rows,
    "add_quick_exit|",
    "end_dialog|local_inventory_favorites|Close||",
  ].join("\n");
}
