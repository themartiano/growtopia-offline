// Exact type-15 partition from the pinned v5.33 schema-22 catalogue, audited
// against the v5.55 desktop tile constructor. The ordinary members are bare
// eight-byte tiles. The three Data records are internal state carriers whose
// ID-specific constructor forces discriminator-42 TileExtra framing.

export const STRONG_ITEM_TYPE = 15;
export const BEDROCK_ITEM_ID = 8;

export const PLAIN_STRONG_ITEM_IDS = new Set([
  8, 6550, 6552, 6554, 6556, 6558, 6560, 6562, 6564, 6566, 6568, 6570,
  6572, 6574, 6576, 6578, 6580, 6582, 6584, 6586, 6588, 6590, 6592, 6594,
  6596, 6598, 6600, 6602, 6604, 6606, 6608, 6610, 6612, 6614, 6616, 6618,
  6620, 6622, 6624, 6626, 6628, 6630, 6632, 6634, 6636, 6638, 6640, 6642,
  6644, 6646, 6648, 6650, 6652, 6654, 6656, 6658, 6660, 6662, 6664, 6698,
  6700, 6702, 6704, 6706, 6708, 6710, 6712, 6714, 6716, 6718, 6720, 6722,
  6724, 6726, 6728, 6730, 6736, 6738, 6740, 6742, 6746, 7372, 11912, 11914,
  11916, 11918, 11920, 11922, 11924, 11926, 11928, 11930, 11932, 11934,
  11936, 11938, 11940, 11942, 11944, 11946, 11948, 11952, 11954, 11956,
  11958, 11960, 11962, 11964, 11966, 11968, 11970, 11972, 11974, 11976,
  11978, 11980, 11982, 11984, 12032, 12034, 12036, 12038, 12040, 12334,
  12336, 12338, 12340, 14908,
]);

export const DATA_BEDROCK_ITEM_IDS = new Set([
  3760, // Data Bedrock: companion for Bedrock/Monochromatic Bedrock.
  6546, // Data Starship Hull: discriminator 42 plus six special u32 values.
  14910, // Data Bedrock Candy: companion for Bedrock Candy.
]);

export function isPlainStrongItem(item) {
  return (
    item?.type === STRONG_ITEM_TYPE && PLAIN_STRONG_ITEM_IDS.has(item.id)
  );
}

/**
 * Match by ID so a malformed catalogue object cannot route one of the native
 * client's hard-coded state carriers through an unrelated ordinary family.
 */
export function isDataBedrockItem(item) {
  return DATA_BEDROCK_ITEM_IDS.has(item?.id);
}

/**
 * Creative-mode divergence: preserve only generated final-row Bedrock as the
 * structural world boundary. Bedrock placed elsewhere remains erasable.
 */
export function isPermanentBedrockBoundaryTile(world, tile) {
  if (
    tile?.fg !== BEDROCK_ITEM_ID ||
    !Array.isArray(world?.tiles) ||
    !Number.isInteger(world?.width) ||
    world.width < 1 ||
    world.tiles.length < world.width
  ) {
    return false;
  }
  const index = world.tiles.indexOf(tile);
  return index >= world.tiles.length - world.width && index < world.tiles.length;
}
