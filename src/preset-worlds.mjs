import { LocalWorld } from "./local-sandbox.mjs";
import { worldLockTile } from "./lock-behavior.mjs";
import { LOCK_ITEM_IDS, TILE_FLAG_OPEN_TO_PUBLIC } from "./tile-extra.mjs";
import { MAX_LOCAL_USER_ID } from "./local-identities.mjs";

export const PRESET_IMPORT_OWNER_USER_ID = 0x7fffffff;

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
  return isPresetWorldName(world?.name) || typeof world?.presetClaimed === "boolean"
    ? worldLockTile(world) : null;
}

export function mayClaimPresetWorld(world) {
  const located = presetWorldLock(world);
  return Boolean(world?.presetClaimed === false &&
    located?.tile.extra?.ownerUserID === PRESET_IMPORT_OWNER_USER_ID);
}

// Old planner imports gave every source lock UID 1, which also belongs to a
// real local profile. Upgrade only known presets without ownership metadata;
// a different World Lock owner records a prior explicit claim and is kept.
export function migrateLegacyPresetOwnership(world) {
  if (!isPresetWorldName(world?.name) || world.presetClaimed !== null) return false;
  const main = worldLockTile(world)?.tile;
  const claimed = main && main.extra?.ownerUserID !== 1;
  world.presetClaimed = Boolean(claimed);
  if (!claimed) {
    for (const tile of world.tiles) {
      if (LOCK_ITEM_IDS.has(tile.fg) && tile.extra?.ownerUserID === 1) {
        tile.extra.ownerUserID = PRESET_IMPORT_OWNER_USER_ID;
      }
    }
  }
  return true;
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
  if (!world || !Number.isInteger(playerUserID) || playerUserID <= 0 || playerUserID > MAX_LOCAL_USER_ID) {
    return deny("invalid-claim-context");
  }
  const located = presetWorldLock(world);
  if (!located) return deny("not-preset-world");
  if (located.x !== x || located.y !== y) return deny("not-preset-world-lock");
  if (snapshot !== null && snapshot !== presetLockSnapshot(located.tile)) {
    return deny("preset-lock-changed");
  }
  if (!mayClaimPresetWorld(world)) return deny("preset-already-claimed");

  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), {
    itemLookup: world.itemLookup,
  });
  const after = afterWorld.tiles[located.index];
  for (const tile of afterWorld.tiles) {
    if (LOCK_ITEM_IDS.has(tile.fg) && tile.extra?.ownerUserID === PRESET_IMPORT_OWNER_USER_ID) tile.extra.ownerUserID = playerUserID;
  }
  afterWorld.presetClaimed = true;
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
