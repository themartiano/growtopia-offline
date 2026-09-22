export const GAME_GENERATOR_ID = 1660;
export const GAME_TILE_IDS = new Set([1616, 1618, 1620, 1622, 1624, 1626, 1656, 1658, 5992, 5994, 5996, 5998, 6000]);
export const GAME_TEMPORARY_TILE_IDS = new Set([1620, 1624, 1626, 5994, 5996]);
export const isGameTileItem = item => GAME_TILE_IDS.has(item?.id) && item.type === 52;
export const sanitizeGameTileExtra = value => ({ kind: 'game-tile', team: Number.isInteger(value?.team) && value.team >= 0 && value.team <= 4 ? value.team : 4 });
// Native type52: extra16 followed by one team byte. Constructor default is grey4.
export const serializeGameTileExtra = value => Buffer.from([16, sanitizeGameTileExtra(value).team]);
