import {
  CLOTHING_ITEM_TYPE,
  CLOTHING_SLOTS,
} from "./wearable-effects.mjs";

// Exact Growtopia 5.55 ARM64 evidence:
// - 0x1000716a0 associates 0x40000 with
//   ITEM_INFO_CLOTHES_TRANSMUTABLE;
// - OnTransmutateLinkDataModified is registered at 0x1009aa97c and handled at
//   0x1009ae5f4;
// - its parser at 0x1009fec04 reads permanent `source:appearance` pairs before
//   the semicolon and temporary pairs after it.
export const TRANSMUTABLE_CLOTHING_FLAG_2 = 0x0004_0000;
export const MAX_PERMANENT_TRANSMUTATIONS = 64;
export const TRANSMUTATION_LINK_EVENT = "OnTransmutateLinkDataModified";
export const TRANSMUTABOOTH_DIALOG_NAME = "transmutabooth_edit";

function validItemID(value) {
  return Number.isInteger(value) && value >= 1 && value <= 0xffff;
}

export function isTransmutableClothingItem(item) {
  return Boolean(
    item &&
      validItemID(item.id) &&
      item.type === CLOTHING_ITEM_TYPE &&
      Number.isInteger(item.bodyPart) &&
      item.bodyPart >= 0 &&
      item.bodyPart < CLOTHING_SLOTS.length &&
      ((item.flags2 ?? 0) & TRANSMUTABLE_CLOTHING_FLAG_2) !== 0,
  );
}

function sourceEntries(source) {
  if (source instanceof Map) return [...source];
  return Array.isArray(source) ? source : [];
}

/**
 * Return canonical, unique permanent links sorted by functional/source ID.
 * Invalid persisted links are omitted here so strict loaders can compare the
 * canonical result with the original JSON and reject non-canonical files.
 */
export function normalizePermanentTransmutationLinks(
  source = [],
  {
    itemLookup = null,
    maximum = MAX_PERMANENT_TRANSMUTATIONS,
  } = {},
) {
  const limit = Number.isInteger(maximum)
    ? Math.max(0, Math.min(MAX_PERMANENT_TRANSMUTATIONS, maximum))
    : MAX_PERMANENT_TRANSMUTATIONS;
  if (limit === 0) return [];
  const seen = new Set();
  const links = [];
  for (const entry of sourceEntries(source)) {
    if (!Array.isArray(entry) || entry.length !== 2) continue;
    const [sourceID, appearanceID] = entry;
    if (
      !validItemID(sourceID) ||
      !validItemID(appearanceID) ||
      sourceID === appearanceID ||
      seen.has(sourceID)
    ) {
      continue;
    }
    if (itemLookup?.byID?.get) {
      const functional = itemLookup.byID.get(sourceID);
      const appearance = itemLookup.byID.get(appearanceID);
      if (
        !isTransmutableClothingItem(functional) ||
        !isTransmutableClothingItem(appearance) ||
        functional.bodyPart !== appearance.bodyPart
      ) {
        continue;
      }
    }
    seen.add(sourceID);
    links.push([sourceID, appearanceID]);
    if (links.length >= limit) break;
  }
  return links.sort((left, right) => left[0] - right[0]);
}

export function createPermanentTransmutationMap(source = [], options = {}) {
  return new Map(normalizePermanentTransmutationLinks(source, options));
}

export function validatePermanentTransmutation(
  sourceID,
  appearanceID,
  {
    inventory = null,
    itemLookup = null,
    isInventorySafeItem = null,
  } = {},
) {
  if (!validItemID(sourceID) || !validItemID(appearanceID)) {
    return { accepted: false, reason: "invalid-item-id" };
  }
  if (sourceID === appearanceID) {
    return { accepted: false, reason: "same-item" };
  }
  const functional = itemLookup?.byID?.get?.(sourceID);
  const appearance = itemLookup?.byID?.get?.(appearanceID);
  if (!functional || !appearance) {
    return { accepted: false, reason: "unknown-item" };
  }
  if (
    functional.type !== CLOTHING_ITEM_TYPE ||
    appearance.type !== CLOTHING_ITEM_TYPE
  ) {
    return { accepted: false, reason: "not-clothing" };
  }
  if (functional.bodyPart !== appearance.bodyPart) {
    return { accepted: false, reason: "slot-mismatch" };
  }
  if (
    !isTransmutableClothingItem(functional) ||
    !isTransmutableClothingItem(appearance)
  ) {
    return { accepted: false, reason: "not-transmutable" };
  }
  if (
    typeof isInventorySafeItem === "function" &&
    (!isInventorySafeItem(functional) || !isInventorySafeItem(appearance))
  ) {
    return { accepted: false, reason: "client-unsafe" };
  }
  if (
    inventory instanceof Map &&
    (![sourceID, appearanceID].every(
      (itemID) => Number.isInteger(inventory.get(itemID)) && inventory.get(itemID) > 0,
    ))
  ) {
    return { accepted: false, reason: "item-not-in-backpack" };
  }
  return { accepted: true, reason: "valid", functional, appearance };
}

export function setPermanentTransmutation(
  source,
  sourceID,
  appearanceID,
  options = {},
) {
  const links = createPermanentTransmutationMap(source, options);
  const validation = validatePermanentTransmutation(
    sourceID,
    appearanceID,
    options,
  );
  if (!validation.accepted) {
    return { ...validation, changed: false, links };
  }
  if (
    !links.has(sourceID) &&
    links.size >= MAX_PERMANENT_TRANSMUTATIONS
  ) {
    return {
      accepted: false,
      changed: false,
      reason: "transmutation-limit",
      links,
    };
  }
  const previous = links.get(sourceID);
  links.set(sourceID, appearanceID);
  return {
    accepted: true,
    changed: previous !== appearanceID,
    reason: previous === appearanceID
      ? "transmutation-unchanged"
      : previous === undefined
        ? "transmutation-added"
        : "transmutation-replaced",
    links: createPermanentTransmutationMap(links, options),
    functional: validation.functional,
    appearance: validation.appearance,
  };
}

export function removePermanentTransmutation(source, sourceID, options = {}) {
  const links = createPermanentTransmutationMap(source, options);
  if (!validItemID(sourceID)) {
    return {
      accepted: false,
      changed: false,
      reason: "invalid-item-id",
      links,
    };
  }
  const changed = links.delete(sourceID);
  return {
    accepted: true,
    changed,
    reason: changed ? "transmutation-removed" : "transmutation-not-found",
    links,
  };
}

export function clearPermanentTransmutations(source, options = {}) {
  const previous = createPermanentTransmutationMap(source, options);
  return {
    accepted: true,
    changed: previous.size > 0,
    reason: previous.size > 0
      ? "transmutations-cleared"
      : "transmutations-already-empty",
    links: new Map(),
  };
}

/**
 * The exact client concatenates five strings, then parses:
 *   permanent-pairs ; temporary-pairs | integer
 * Permanent-only local state therefore ends in `;|0`. The client's getline
 * implementation at 0x100593bfc accepts both leading empty fields, so `;|0`
 * is also the exact safe clear payload.
 */
export function serializePermanentTransmutationPayload(source, options = {}) {
  const pairs = normalizePermanentTransmutationLinks(source, options)
    .map(([sourceID, appearanceID]) => `${sourceID}:${appearanceID}`)
    .join(",");
  return `${pairs};|0`;
}

export function permanentTransmutationEventStrings(source, options = {}) {
  return [serializePermanentTransmutationPayload(source, options), "", "", "", ""];
}

export function parseTransmutationRemoveButton(value) {
  if (typeof value !== "string") return null;
  const match = /^transmutation_remove_(\d{1,5})\|*$/u.exec(value);
  const itemID = Number.parseInt(match?.[1] ?? "", 10);
  return validItemID(itemID) ? itemID : null;
}

function dialogText(value, maximum = 96) {
  return String(value ?? "")
    .replace(/[^\x20-\x7e]/gu, "?")
    .replace(/[|\r\n]/gu, " ")
    .slice(0, maximum);
}

export function buildTransmutaboothDialog(
  source,
  x,
  y,
  {
    itemLookup = null,
    itemNameForID = (itemID) => `item ${itemID}`,
    status = null,
  } = {},
) {
  const links = normalizePermanentTransmutationLinks(source, { itemLookup });
  const visible = links.slice(0, 20);
  const rows = visible.length === 0
    ? ["add_smalltext|No permanent local transmutations yet.|left|"]
    : visible.flatMap(([sourceID, appearanceID]) => [
        `add_label_with_icon|small|\`w${dialogText(itemNameForID(sourceID))}\`\`|left|${sourceID}|`,
        `add_smalltext|Keeps this item's powers; looks like ${dialogText(itemNameForID(appearanceID))} (ID ${appearanceID}).|left|`,
        `add_button|transmutation_remove_${sourceID}|\`4Remove this transmutation\`\`|noflags|0|0|`,
      ]);
  const statusText = dialogText(status?.text, 180);
  const statusColor = status?.kind === "error" ? "`4" : "`2";
  return [
    "set_default_color|`o",
    "add_label_with_icon|big|`wPermanent Transmutabooth``|left|9170|",
    "add_textbox|The functional item keeps its local powers; only its native client appearance changes. Creative items are not consumed.|left|",
    "add_smalltext|Both items must be transmutable clothing for the same slot and present in your backpack. Enter an exact name, unique prefix, or item ID.|left|",
    `add_smalltext|${links.length}/${MAX_PERMANENT_TRANSMUTATIONS} permanent local links.|left|`,
    ...(statusText
      ? [`add_textbox|${statusColor}${statusText}\`\`|left|`]
      : []),
    "add_spacer|small|",
    "add_text_input|transmutation_source|Functional item (keeps powers)||96|",
    "add_text_input|transmutation_appearance|Appearance item (visual only)||96|",
    "add_button|transmutation_apply|`2Apply permanent local transmutation``|noflags|0|0|",
    ...(links.length > 0
      ? ["add_button|transmutation_clear|`4Clear every local transmutation``|noflags|0|0|"]
      : []),
    "add_spacer|small|",
    ...rows,
    ...(links.length > visible.length
      ? [`add_smalltext|${links.length - visible.length} more links are hidden to keep this dialog responsive.|left|`]
      : []),
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    "add_quick_exit|",
    `end_dialog|${TRANSMUTABOOTH_DIALOG_NAME}|Close||`,
  ].join("\n");
}
