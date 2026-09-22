import { isDeepStrictEqual } from 'node:util';
import { GAME_TILE_IDS, GAME_TEMPORARY_TILE_IDS, sanitizeGameTileExtra } from './game-tile-extra.mjs';

const temporary = new Map([[1618, 1620], [1622, 1624], [5992, 5994]]);

// A recovery record travels in the same atomic world save as temporary tiles.
// Match membership/scores are transient: restart cancels the interrupted match.
export function validateGameRecovery(value, world) {
  const fail = () => { throw new Error('Invalid game recovery record'); };
  if (!value || value.schema !== 1 || value.worldName !== world.name || value.width !== world.width || value.height !== world.height ||
      !Array.isArray(value.originals) || value.originals.length > world.tiles.length) fail();
  const indices = new Set();
  const originals = value.originals.map(original => {
    if (!Number.isInteger(original?.index) || original.index < 0 || original.index >= world.tiles.length || indices.has(original.index) ||
        !GAME_TILE_IDS.has(original.fg) || GAME_TEMPORARY_TILE_IDS.has(original.fg) ||
        !isDeepStrictEqual(original.extra, sanitizeGameTileExtra(original.extra))) fail();
    indices.add(original.index);
    const tile = world.tiles[original.index];
    if (![original.fg, temporary.get(original.fg)].includes(tile?.fg) || !isDeepStrictEqual(tile.extra, original.extra)) fail();
    const result = { index: original.index, fg: original.fg, extra: { ...original.extra } };
    if (!isDeepStrictEqual(original, result)) fail();
    return result;
  });
  if (world.tiles.some((tile, index) => GAME_TEMPORARY_TILE_IDS.has(tile.fg) && !indices.has(index))) fail();
  const canonical = { schema: 1, worldName: world.name, width: world.width, height: world.height, originals };
  if (!isDeepStrictEqual(value, canonical)) fail();
  return canonical;
}

export function gameRecoveryForTransition(transition) {
  if (!transition?.accepted || !transition.world || !transition.state ||
      transition.world.name !== transition.state.worldName || transition.world.width !== transition.state.width || transition.world.height !== transition.state.height ||
      !['running', 'finished'].includes(transition.state.match?.status)) throw new Error('Invalid game world transition');
  // Validate even finished matches before removing the marker.
  const record = validateGameRecovery({ schema: 1, worldName: transition.state.worldName, width: transition.state.width,
    height: transition.state.height, originals: transition.state.originals }, transition.world);
  if (transition.state.match.status === 'finished') {
    if (record.originals.some(original => transition.world.tiles[original.index].fg !== original.fg)) throw new Error('Finished game still has temporary tiles');
    return null;
  }
  return record;
}

export function recoverGameWorldJSON(value) {
  if (!Object.hasOwn(value, 'gameRecovery')) return { changed: false, world: value };
  const record = validateGameRecovery(value.gameRecovery, value), after = structuredClone(value);
  for (const original of record.originals) after.tiles[original.index].fg = original.fg;
  delete after.gameRecovery;
  return { changed: true, world: after };
}
