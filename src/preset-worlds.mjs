import { LocalWorld } from "./local-sandbox.mjs";
import { worldLockTile } from "./lock-behavior.mjs";
import { TILE_FLAG_OPEN_TO_PUBLIC } from "./tile-extra.mjs";

// These names are pinned by planner-presets.json and installed as read-only
// source recreations. A name-based marker also covers collections imported
// before local world saves gained any provenance metadata.
export const PRESET_WORLD_NAMES = new Set([
  "EMPTYWORLDNOGRID",
  "EMPTYWORLD",
  "DIRTWORLD",
  "UGLYCOMP",
  "PARKOUR",
  "BRETZRAEI",
  "MONEYCHANGER",
  "BLARNEY1",
  "BLARNEY2",
  "BLARNEY3",
  "BLARNEY4",
  "BLARNEY5",
  "BLARNEY6",
  "BLARNEY7",
  "BLARNEY8",
  "START",
]);

export function isPresetWorldName(name) {
  return typeof name === "string" && PRESET_WORLD_NAMES.has(name.toUpperCase());
}

export function presetWorldLock(world) {
  return isPresetWorldName(world?.name) ? worldLockTile(world) : null;
}

export function presetLockSnapshot(tile) {
  return JSON.stringify({
    fg: tile?.fg ?? 0,
    flags: tile?.flags ?? 0,
    ownerUserID: tile?.extra?.ownerUserID ?? 0,
    accessIDs: tile?.extra?.accessIDs ?? [],
  });
}

export function stagePresetWorldClaim(
  world,
  x,
  y,
  playerUserID,
  { snapshot = null } = {},
) {
  const deny = (reason) => ({ accepted: false, changed: false, reason });
  if (!world || !Number.isInteger(playerUserID) || playerUserID <= 0) {
    return deny("invalid-claim-context");
  }
  const located = presetWorldLock(world);
  if (!located) return deny("not-preset-world");
  if (located.x !== x || located.y !== y) return deny("not-preset-world-lock");
  if (snapshot !== null && snapshot !== presetLockSnapshot(located.tile)) {
    return deny("preset-lock-changed");
  }
  if (located.tile.extra?.ownerUserID === playerUserID) {
    return deny("already-preset-owner");
  }

  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), {
    itemLookup: world.itemLookup,
  });
  const after = afterWorld.tiles[located.index];
  after.extra.ownerUserID = playerUserID;
  // Negative entries encode world tempo, not player access.
  after.extra.accessIDs = after.extra.accessIDs.filter(id => id < 0);
  after.flags &= ~TILE_FLAG_OPEN_TO_PUBLIC;
  return {
    accepted: true,
    changed: true,
    reason: "preset-world-claimed",
    world: afterWorld,
    x,
    y,
    tileIndex: located.index,
  };
}
