import { PHONE_BOOTH_ITEM_ID } from "./phone-booth-extra.mjs";
import { DISPLAY_SHELF_ITEM_IDS } from "./display-shelf-extra.mjs";
import { VENDING_ITEM_IDS } from "./vending-extra.mjs";
import { FORGE_ITEM_ID, sanitizeForgeExtra } from "./forge-extra.mjs";
import { storageTileHasProtectedContents } from "./storage-extra.mjs";
import { applyBasicTileAction, foregroundRemovalBlockReason } from "./sandbox-protocol.mjs";
import { repairLockOwnership } from "./lock-behavior.mjs";
import { BEDROCK_ITEM_ID } from "./strong-tiles.mjs";
import { MAIN_DOOR_ITEM_ID, DISPLAY_BLOCK_ITEM_ID, MANNEQUIN_ITEM_IDS, TILE_FLAG_WAS_SPLICED, TILE_FLAG_WILL_SPAWN_SEEDS_TOO } from "./tile-extra.mjs";
import { GUARDIAN_PINEAPPLE_ITEM_ID } from "./player-consumables.mjs";

// Construction undo has no player after-image. It must never restore or erase
// items/currency moved by a later gameplay transaction. Ignore cosmetic fields
// so unrelated background/label edits remain reversible when contents match.
function storedInventorySnapshot(tile) {
  let contents = null;
  if (DISPLAY_SHELF_ITEM_IDS.has(tile?.fg)) {
    const ids = tile.extra?.itemIDs ?? [];
    if (ids.some(id => id > 0)) contents = ids;
  } else if ((MANNEQUIN_ITEM_IDS.has(tile?.fg) || tile?.fg === PHONE_BOOTH_ITEM_ID)) {
    const ids = tile.extra?.clothing ?? [];
    if (ids.some(id => id > 0)) contents = ids;
  } else if (tile?.fg === DISPLAY_BLOCK_ITEM_ID) {
    if (tile.extra?.displayedItemID) contents = tile.extra.displayedItemID;
  } else if (VENDING_ITEM_IDS.has(tile?.fg)) {
    if (tile.extra?.stock || tile.extra?.worldLockCount) contents = {
      itemID: tile.extra.stock ? tile.extra.itemID : 0,
      stock: tile.extra.stock ?? 0, worldLockCount: tile.extra.worldLockCount ?? 0,
    };
  }
  return contents === null ? null : JSON.stringify({ fg: tile.fg, contents });
}

export const MAX_RECTANGLE_EDIT_TILES = 200;

function integer(value) {
  return /^\d{1,3}$/.test(String(value ?? ""))
    ? Number.parseInt(value, 10)
    : null;
}

function normalizedRectangle(world, values) {
  const coordinates = values.map(integer);
  if (coordinates.some((value) => value === null)) {
    return { accepted: false, reason: "invalid-coordinates" };
  }
  const [rawX1, rawY1, rawX2, rawY2] = coordinates;
  const x1 = Math.min(rawX1, rawX2);
  const y1 = Math.min(rawY1, rawY2);
  const x2 = Math.max(rawX1, rawX2);
  const y2 = Math.max(rawY1, rawY2);
  if (
    !world ||
    x1 < 0 ||
    y1 < 0 ||
    x2 >= world.width ||
    y2 >= world.height
  ) {
    return { accepted: false, reason: "coordinates-out-of-bounds" };
  }
  const tileCount = (x2 - x1 + 1) * (y2 - y1 + 1);
  if (tileCount > MAX_RECTANGLE_EDIT_TILES) {
    return { accepted: false, reason: "rectangle-too-large", tileCount };
  }
  return { accepted: true, x1, y1, x2, y2, tileCount };
}

export function parseFillArguments(world, source) {
  const match = /^\s*(\d{1,5})\s+(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*$/.exec(
    String(source ?? ""),
  );
  if (!match) return { accepted: false, reason: "invalid-fill-syntax" };
  const rectangle = normalizedRectangle(world, match.slice(2));
  return rectangle.accepted
    ? { ...rectangle, itemID: Number.parseInt(match[1], 10) }
    : rectangle;
}

export function parseClearArguments(world, source) {
  const match = /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*$/.exec(
    String(source ?? ""),
  );
  return match
    ? normalizedRectangle(world, match.slice(1))
    : { accepted: false, reason: "invalid-clear-syntax" };
}

function cloneTiles(tiles) {
  return JSON.parse(JSON.stringify(tiles));
}

const SEED_GROWTH_FLAGS = TILE_FLAG_WAS_SPLICED | TILE_FLAG_WILL_SPAWN_SEEDS_TOO;

function hasGrowthState(tile) {
  return tile?.fg > 0 && ["seed", "provider"].includes(tile.extra?.kind);
}

function growthState(tile) {
  return hasGrowthState(tile) ? JSON.stringify({
    fg: tile.fg, extra: tile.extra,
    seedFlags: tile.extra.kind === "seed" ? tile.flags & SEED_GROWTH_FLAGS : 0,
  }) : null;
}

function growthAfterImages(world, indices) {
  return Object.fromEntries(indices.map(index => [index, growthState(world.tiles[index])]));
}

export function createWorldEditSnapshot(world) {
  return {
    worldName: world.name,
    width: world.width,
    height: world.height,
    weatherID: world.weatherID,
    weatherSourceIndex: world.weatherSourceIndex,
    tiles: cloneTiles(world.tiles),
  };
}

export function restoreWorldEditSnapshot(world, snapshot) {
  if (
    !world ||
    !snapshot ||
    snapshot.worldName !== world.name ||
    snapshot.width !== world.width ||
    snapshot.height !== world.height ||
    !Array.isArray(snapshot.tiles) ||
    snapshot.tiles.length !== world.tiles.length
  ) {
    return { accepted: false, changedTileIndices: [], reason: "snapshot-mismatch" };
  }
  const restoreIndices = Array.isArray(snapshot.tileIndices)
    ? [...new Set(snapshot.tileIndices)].filter(
        (index) =>
          Number.isInteger(index) && index >= 0 && index < world.tiles.length,
      )
    : world.tiles.map((_, index) => index);
  // Undo may be older than a later inventory transfer. Validate the whole
  // after-image first: never erase newly deposited items or restore items
  // that have already been withdrawn into the backpack.
  const afterTiles = world.tiles.slice();
  for (const index of restoreIndices) {
    const target = snapshot.tiles[index], current = world.tiles[index];
    const sameGrowingTile = hasGrowthState(current) && hasGrowthState(target) &&
      current.fg === target.fg && current.extra.kind === target.extra.kind;
    if (sameGrowingTile) {
      // A background edit cannot rewind a harvest cooldown or an owned growth
      // spray. Keep the complete live fruit/seed metadata and growth flags.
      afterTiles[index] = { ...target, extra: cloneTiles([current.extra])[0],
        flags: target.extra.kind === "seed"
          ? (target.flags & ~SEED_GROWTH_FLAGS) | (current.flags & SEED_GROWTH_FLAGS)
          : target.flags };
      continue;
    }
    const expectedGrowth = Object.hasOwn(snapshot.growthAfter ?? {}, index)
      ? snapshot.growthAfter[index] : growthState(target);
    if (expectedGrowth !== growthState(current)) {
      // An explicit creative clear has a null after-image and remains
      // undoable. A later harvest/break/replant differs from the edit's
      // after-image and must not resurrect a reward-bearing tile.
      return { accepted: false, changedTileIndices: [], reason: "growth-state-changed" };
    }
    // Undo restores construction, never fuel already spent on smithing.
    // A surviving Forge keeps its current heat; a restored Forge starts cold.
    afterTiles[index] = target.fg === FORGE_ITEM_ID
      ? { ...target, extra: sanitizeForgeExtra(current.fg === FORGE_ITEM_ID ? current.extra : undefined) }
      : target;
  }
  const guardianCount = tiles => tiles.filter(tile => tile.fg === GUARDIAN_PINEAPPLE_ITEM_ID).length;
  if (guardianCount(afterTiles) > Math.max(1, guardianCount(world.tiles))) {
    return { accepted: false, changedTileIndices: [], reason: "guardian-pineapple-exists" };
  }
  for (const index of restoreIndices) {
    const current = world.tiles[index], target = afterTiles[index];
    if (storedInventorySnapshot(current) !== storedInventorySnapshot(target)) {
      return { accepted: false, changedTileIndices: [], reason: "stored-inventory-changed" };
    }
    const changesForeground = current.fg !== target.fg;
    const changesExtra = JSON.stringify(current.extra) !== JSON.stringify(target.extra);
    if ((changesForeground || changesExtra) &&
        (storageTileHasProtectedContents(current) || storageTileHasProtectedContents(target))) {
      return { accepted: false, changedTileIndices: [], reason: "storage-not-empty" };
    }
    if (changesForeground || current.extra?.ownerUserID !== target.extra?.ownerUserID) {
      const blockedReason = foregroundRemovalBlockReason({ ...world, tiles: afterTiles }, current);
      if (blockedReason) return { accepted: false, changedTileIndices: [], reason: blockedReason };
    }
  }
  const changedTileIndices = [];
  for (const index of restoreIndices) {
    if (JSON.stringify(world.tiles[index]) !== JSON.stringify(afterTiles[index])) {
      changedTileIndices.push(index);
      world.tiles[index] = cloneTiles([afterTiles[index]])[0];
    }
  }
  if (snapshot.restoreWeather !== false) {
    world.weatherID = snapshot.weatherID;
    world.weatherSourceIndex = snapshot.weatherSourceIndex;
  }
  return {
    accepted: true,
    changedTileIndices,
    reason: changedTileIndices.length > 0 ? "snapshot-restored" : "no-change",
  };
}

/**
 * Explicitly restore the two-tile entrance contract used by fresh local
 * worlds. This is intentionally not part of load-time repair: the player may
 * have built over these coordinates in an older save, and only /repairdoor is
 * allowed to replace that work.
 */
export function repairCanonicalMainDoor(
  world,
  mainDoorItem,
  bedrockItem,
) {
  if (
    !world?.defaultSpawn ||
    mainDoorItem?.id !== MAIN_DOOR_ITEM_ID ||
    bedrockItem?.id !== BEDROCK_ITEM_ID
  ) {
    return {
      accepted: false,
      changedTileIndices: [],
      reason: "invalid-main-door-repair",
    };
  }
  const spawn = world.defaultSpawn();
  const doorTile = world.tileAt?.(spawn.x, spawn.y);
  const footingTile = world.tileAt?.(spawn.x, spawn.y + 1);
  if (!doorTile || !footingTile) {
    return {
      accepted: false,
      changedTileIndices: [],
      reason: "invalid-main-door-position",
    };
  }

  const before = createWorldEditSnapshot(world);
  const previous = {
    door: { fg: doorTile.fg, bg: doorTile.bg },
    footing: { fg: footingTile.fg, bg: footingTile.bg },
  };
  const doorResult = applyBasicTileAction(doorTile, mainDoorItem, {
    world,
    allowProtectedEdits: true,
  });
  const footingResult = applyBasicTileAction(footingTile, bedrockItem, {
    world,
    allowProtectedEdits: true,
  });
  if (!doorResult.supported || !footingResult.supported) {
    restoreWorldEditSnapshot(world, before);
    return {
      accepted: false,
      changedTileIndices: [],
      reason: "unsupported-main-door-repair",
    };
  }

  // The door is in air while its Bedrock footing replaces the first Dirt row
  // and retains that row's Cave Background. applyBasicTileAction supplies the
  // exact forced EXIT Door extra.
  doorTile.bg = 0;
  doorTile.parent = 0;
  doorTile.flags = 0;
  footingTile.bg = 14;
  footingTile.parent = 0;
  footingTile.flags = 0;
  delete footingTile.extra;

  // Replacing an area lock (or making an owned cell ineligible) can affect
  // parent framing elsewhere. Recompute it now so the live map and the saved
  // map agree; every resulting change is included in the one-level undo.
  repairLockOwnership(world);

  const changedTileIndices = [];
  for (let index = 0; index < world.tiles.length; index += 1) {
    if (JSON.stringify(before.tiles[index]) !== JSON.stringify(world.tiles[index])) {
      changedTileIndices.push(index);
    }
  }
  const changedWeather =
    before.weatherID !== world.weatherID ||
    before.weatherSourceIndex !== world.weatherSourceIndex;
  return {
    accepted: true,
    changedTileIndices,
    reason:
      changedTileIndices.length > 0 || changedWeather
        ? "main-door-repaired"
        : "canonical-main-door-present",
    x: spawn.x,
    y: spawn.y,
    previous,
    snapshot: {
      ...before,
      tileIndices: changedTileIndices,
      growthAfter: growthAfterImages(world, changedTileIndices),
      restoreWeather: changedWeather,
    },
  };
}

export function applyRectangleEdit(
  world,
  rectangle,
  item,
  {
    clear = false,
    fistItem = null,
    nowMs = Date.now(),
    seedWillSpawnSeedFor = null,
    equippedHandItem = null,
    placementCountry = null,
    playerDisplayName = null,
    playerUserID = 1,
    allowProtectedEdits = false,
  } = {},
) {
  if (!rectangle?.accepted || !world || (!clear && !item)) {
    return {
      accepted: false,
      changedTileIndices: [],
      reason: "invalid-rectangle-edit",
    };
  }
  if (clear && fistItem?.id !== 18) {
    return {
      accepted: false,
      changedTileIndices: [],
      reason: "missing-fist-item",
    };
  }

  const before = createWorldEditSnapshot(world);
  const unsupportedReasons = new Map();
  let seedGrowthModifiedTileCount = 0;
  for (let y = rectangle.y1; y <= rectangle.y2; y += 1) {
    for (let x = rectangle.x1; x <= rectangle.x2; x += 1) {
      const tile = world.tileAt(x, y);
      const apply = (selectedItem) => {
        const seedWillSpawnSeed = selectedItem?.type === 19 &&
            typeof seedWillSpawnSeedFor === "function"
          ? seedWillSpawnSeedFor({ world, tile, item: selectedItem, x, y })
          : false;
        const result = applyBasicTileAction(tile, selectedItem, {
          world,
          nowMs,
          seedWillSpawnSeed,
          equippedHandItem,
          placementCountry,
          playerDisplayName,
          playerUserID,
          allowProtectedEdits,
        });
        if (result.changed && result.growthModifierItemID) {
          seedGrowthModifiedTileCount += 1;
        }
        if (!result.supported) {
          unsupportedReasons.set(
            result.reason,
            (unsupportedReasons.get(result.reason) ?? 0) + 1,
          );
        }
        return result;
      };
      if (!clear) {
        apply(item);
        continue;
      }
      const first = apply(fistItem);
      if (first.supported && tile.fg === 0 && tile.bg !== 0) apply(fistItem);
    }
  }

  const changedTileIndices = [];
  for (let index = 0; index < world.tiles.length; index += 1) {
    if (JSON.stringify(before.tiles[index]) !== JSON.stringify(world.tiles[index])) {
      changedTileIndices.push(index);
    }
  }
  return {
    accepted: true,
    changedTileIndices,
    unsupportedReasons,
    seedGrowthModifiedTileCount,
    attemptedTiles: rectangle.tileCount,
    reason: changedTileIndices.length > 0 ? "rectangle-edited" : "no-change",
    // Keep a complete before-image for simple validation, but restore only
    // the indices this rectangle operation actually changed. That prevents a
    // later edit elsewhere in the world from being silently rolled back.
    snapshot: {
      ...before,
      tileIndices: changedTileIndices,
      growthAfter: growthAfterImages(world, changedTileIndices),
      restoreWeather:
        before.weatherID !== world.weatherID ||
        before.weatherSourceIndex !== world.weatherSourceIndex,
    },
  };
}
