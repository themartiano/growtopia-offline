import { activateCheckpointTile, isCheckpointItem } from './mechanical-tiles.mjs';
import { LocalWorld } from './local-sandbox.mjs';

// Type 7 is the client's checkpoint contact request. Match the reference's
// generic tile-activation reach bound; this is not a full movement validator.
export function planCheckpointActivation(world, x, y, { playerX, playerY, itemLookup = world?.itemLookup } = {}) {
  const tile = world?.tileAt?.(x, y);
  if (!tile || !isCheckpointItem(itemLookup?.byID?.get(tile.fg))) return { accepted: false, reason: 'not-checkpoint' };
  if (![playerX, playerY].every(Number.isFinite) || playerX < 0 || playerY < 0 ||
      playerX >= world.width * 32 || playerY >= world.height * 32 ||
      Math.trunc(Math.hypot(Math.floor(playerX / 32) - x, Math.floor(playerY / 32) - y)) > 5) {
    return { accepted: false, reason: 'checkpoint-too-far' };
  }
  let afterWorld;
  try { afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup }); }
  catch { return { accepted: false, reason: 'invalid-checkpoint-world' }; }
  const activation = activateCheckpointTile(afterWorld, x, y, itemLookup);
  return { ...activation, world: afterWorld, respawn: { worldName: world.name, x, y } };
}

export function removesSavedCheckpoint(world, x, y, savedRespawn, itemLookup = world?.itemLookup) {
  return Boolean(savedRespawn?.worldName === world?.name && savedRespawn.x === x && savedRespawn.y === y &&
    isCheckpointItem(itemLookup?.byID?.get(world?.tileAt?.(x, y)?.fg)));
}
