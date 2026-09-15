import { governingLock } from "./lock-permissions.mjs";
import { worldLockTile } from "./lock-behavior.mjs";
import { MAIN_DOOR_ITEM_IDS } from "./tile-extra.mjs";

// Community Chat/Lock guides specify the target's area and reserve White
// Door/Bedrock control for world locks. This resolves coverage only; callers
// must independently check actor access and target protections at submission.
export function playerControlLock(world, targetX, targetY) {
  if (![targetX, targetY].every(value => typeof value === "number" && Number.isFinite(value)) ||
      targetX < 0 || targetY < 0 || targetX >= world?.width * 32 || targetY >= world?.height * 32) return null;
  const tile = world?.tileAt?.(Math.floor(targetX / 32), Math.floor(targetY / 32));
  if (!tile) return null;
  if (tile.fg === 8 || MAIN_DOOR_ITEM_IDS.has(tile.fg)) return worldLockTile(world)?.tile ?? null;
  return governingLock(world, tile);
}
