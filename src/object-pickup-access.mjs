import { GORILLA_ID, adventureTileFlags } from './adventure-items.mjs';
import { mayPassVIPEntrance } from './vip-entrance-extra.mjs';
import { governingLock, hasDirectLockAccess, tileEditPermission } from "./lock-permissions.mjs";

export const PROTECTED_GROUND_DISPLAY_IDS = new Set([1422, 2488]);
const ON = 0x40;
const PUBLIC = 0x80;

function tileAt(world, x, y) {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return null;
  return typeof world.tileAt === "function" ? world.tileAt(x, y) : world.tiles?.[x + y * world.width];
}

// Pickup reachability is not a movement simulator: the reference lets its
// route search cross platforms and one-way blocks, but requires a non-solid
// destination. Keep this distinct from the stricter inventory-drop placement.
export function pickupTilePassage(world, tile, itemLookup, {
  playerUserID = 1, route = false, gatewayPermissionCache = null, adventure = null, nowMs = Date.now(),
} = {}) {
  if (!tile) return { passable: false, reason: "pickup-missing-tile" };
  const id = tile.fg || tile.bg || 0;
  if (id === 0) return { passable: true };
  const item = itemLookup?.byID?.get(id);
  if (!item) return { passable: false, reason: "pickup-unknown-tile" };
  const index = id === GORILLA_ID && adventure ? world.tiles.indexOf(tile) : -1;
  const flags = index < 0 ? tile.flags : adventureTileFlags(adventure, tile, index % world.width, Math.floor(index / world.width), world.width, nowMs);
  const on = (flags & ON) !== 0;
  let passable;
  switch (item.collisionType) {
    case 0: case 5: passable = true; break;
    case 1: passable = false; break;
    case 2: case 7: passable = route; break;
    case 3:
      if (tile.flags & PUBLIC) { passable = true; break; }
      // Every gateway with this parent has the same covering-lock access.
      // Cache only within a single search, never across world/player changes.
      if (gatewayPermissionCache?.has(tile.parent ?? 0)) {
        passable = gatewayPermissionCache.get(tile.parent ?? 0);
      } else {
        passable = tileEditPermission(world, tile, { playerUserID }).accepted;
        gatewayPermissionCache?.set(tile.parent ?? 0, passable);
      }
      break;
    case 4: passable = on; break;
    case 6: passable = mayPassVIPEntrance(tile,playerUserID); break;
    case 9: passable = !on; break;
    // These three adventure gates use the on bit as their base open state.
    // Per-player reversal/key state and other special entrances are separate
    // unfinished systems; do not invent membership or quest completion.
    case 8:
      if ([4706, 4710, 4744].includes(id)) { passable = on; break; }
      return { passable: false, reason: "pickup-special-passage-unimplemented" };
    default: return { passable: false, reason: "pickup-special-passage-unimplemented" };
  }
  return { passable, ...(passable ? {} : {
    reason: item.type === 32 && !on ? "chest-closed" : "pickup-destination-blocked",
  }) };
}

/** Validate geometry and object ownership before any item or gem credit. */
export function validateWorldObjectAccess(world, object, {
  itemLookup, sessionX, sessionY, playerUserID = 1, adventure = null, nowMs = Date.now(),
} = {}) {
  const reject = reason => ({ accepted: false, reason });
  if (!Number.isInteger(world?.width) || !Number.isInteger(world?.height) ||
      world.width <= 0 || world.height <= 0 || world.width > 200 || world.height > 100 ||
      !(typeof world.tileAt === "function" || Array.isArray(world.tiles)) ||
      !Number.isInteger(playerUserID) || playerUserID <= 0 ||
      ![object?.x, object?.y, sessionX, sessionY].every(Number.isFinite)) {
    return reject("invalid-pickup-geometry");
  }
  // The original sprite origin may be negative at an edge. Never derive the
  // destination from the request's avatar position or truncate toward zero.
  const tx = Math.floor((object.x + 8) / 32), ty = Math.floor((object.y + 8) / 32);
  const sx = Math.floor(sessionX / 32), sy = Math.floor(sessionY / 32);
  const destination = tileAt(world, tx, ty), start = tileAt(world, sx, sy);
  if (!destination || !start) return reject("invalid-pickup-geometry");
  const gatewayPermissionCache = new Map();
  const passageOptions = { playerUserID, gatewayPermissionCache, adventure, nowMs };
  const passage = pickupTilePassage(world, destination, itemLookup, passageOptions);
  if (!passage.passable) return reject(passage.reason);
  if (PROTECTED_GROUND_DISPLAY_IDS.has(destination.fg)) {
    const lock = governingLock(world, destination);
    if (lock && !hasDirectLockAccess(lock, playerUserID)) return reject("display-pickup-access-required");
  }
  const goal = tx + ty * world.width, origin = sx + sy * world.width;
  if (goal === origin) return { accepted: true, reason: "pickup-reachable" };
  const visited = new Set([origin]), queue = [origin];
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const index = queue[cursor], x = index % world.width, y = Math.floor(index / world.width);
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      const candidate = tileAt(world, nx, ny);
      if (!candidate) continue;
      const next = nx + ny * world.width;
      if (visited.has(next)) continue;
      visited.add(next);
      if (!pickupTilePassage(world, candidate, itemLookup, { ...passageOptions, route: true }).passable) continue;
      if (next === goal) return { accepted: true, reason: "pickup-reachable" };
      queue.push(next);
    }
  }
  return reject("pickup-path-blocked");
}
