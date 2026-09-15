import { MAX_INVENTORY_ENTRIES } from "./inventory-codec.mjs";
import {
  LOCK_ITEM_IDS,
  MAIN_DOOR_ITEM_IDS,
  WORLD_LOCK_STYLE_ITEM_IDS,
} from "./tile-extra.mjs";

export const LOCAL_OWNER_USER_ID = 1;
export const LOCK_SETTING_IGNORE_EMPTY = 0x01;

// Exact capacities used by the ordinary Growtopia flood-fill locks. Other
// type-3 objects are currency or special themed locks whose area semantics
// are not assumed here.
export const AREA_LOCK_CAPACITY = new Map([
  [202, 10],
  [204, 48],
  [206, 200],
  [4994, 200],
]);

export function isAreaLockItemID(itemID) {
  return AREA_LOCK_CAPACITY.has(itemID);
}

export function isWorldLockItemID(itemID) {
  return WORLD_LOCK_STYLE_ITEM_IDS.has(itemID);
}

export function lockPlacementKind(itemID) {
  if (isWorldLockItemID(itemID)) return "world";
  if (isAreaLockItemID(itemID)) return "area";
  if (LOCK_ITEM_IDS.has(itemID)) return "currency-or-special";
  return null;
}

function tileIndex(world, x, y) {
  return Number.isInteger(x) && Number.isInteger(y) &&
      x >= 0 && y >= 0 && x < world.width && y < world.height
    ? x + y * world.width
    : -1;
}

function mayBeAreaLocked(tile, lockIndex) {
  if (!tile) return false;
  if (tile.parent !== 0 && tile.parent !== lockIndex) return false;
  if (tile.fg === 8 || MAIN_DOOR_ITEM_IDS.has(tile.fg)) return false;
  if (LOCK_ITEM_IDS.has(tile.fg)) return false;
  return true;
}

export function calculateAreaLockIndices(world, lockX, lockY, capacity) {
  if (!world || !Number.isInteger(capacity) || capacity <= 0) return [];
  const lockIndex = tileIndex(world, lockX, lockY);
  if (lockIndex <= 0) return [];
  const ignoreEmpty = Boolean(world.tiles[lockIndex].extra?.settings & LOCK_SETTING_IGNORE_EMPTY);
  const queue = [
    [lockX + 1, lockY],
    [lockX, lockY + 1],
    [lockX - 1, lockY],
    [lockX, lockY - 1],
  ];
  const visited = new Set([lockIndex]);
  const result = [];
  while (queue.length > 0 && result.length < capacity) {
    const [x, y] = queue.shift();
    const index = tileIndex(world, x, y);
    if (index < 0 || visited.has(index)) continue;
    visited.add(index);
    const tile = world.tiles[index];
    if (!mayBeAreaLocked(tile, lockIndex)) continue;
    if (ignoreEmpty && tile.fg === 0 && tile.bg === 0) continue;
    result.push(index);
    queue.push(
      [x + 1, y],
      [x, y + 1],
      [x - 1, y],
      [x, y - 1],
    );
  }
  return result;
}

export function releaseAreaLockOwnership(world, lockIndex) {
  if (!world || !Number.isInteger(lockIndex) || lockIndex <= 0) return [];
  const changed = [];
  for (let index = 0; index < world.tiles.length; index += 1) {
    if (world.tiles[index].parent !== lockIndex) continue;
    world.tiles[index].parent = 0;
    changed.push(index);
  }
  return changed;
}

export function applyAreaLockOwnership(world, lockX, lockY) {
  const index = tileIndex(world, lockX, lockY);
  const lock = index >= 0 ? world.tiles[index] : null;
  const capacity = AREA_LOCK_CAPACITY.get(lock?.fg);
  if (!lock || !capacity || index === 0) {
    return {
      accepted: false,
      changedTileIndices: [],
      lockedTileIndices: [],
      reason: index === 0 ? "lock-index-zero" : "unsupported-area-lock",
    };
  }
  const changed = new Set(releaseAreaLockOwnership(world, index));
  const lockedTileIndices = calculateAreaLockIndices(
    world,
    lockX,
    lockY,
    capacity,
  );
  for (const childIndex of lockedTileIndices) {
    if (world.tiles[childIndex].parent !== index) {
      world.tiles[childIndex].parent = index;
      changed.add(childIndex);
    }
  }
  return {
    accepted: true,
    changedTileIndices: [...changed].sort((left, right) => left - right),
    lockedTileIndices,
    reason: "area-locked",
  };
}

export function repairLockOwnership(world) {
  if (!world?.tiles) return { changedTileIndices: [], areaLocks: [] };
  const before = world.tiles.map((tile) => tile.parent);
  for (const tile of world.tiles) tile.parent = 0;
  const areaLocks = [];
  for (let index = 1; index < world.tiles.length; index += 1) {
    const tile = world.tiles[index];
    if (!isAreaLockItemID(tile.fg)) continue;
    const result = applyAreaLockOwnership(
      world,
      index % world.width,
      Math.floor(index / world.width),
    );
    if (result.accepted) {
      areaLocks.push({ index, lockedTileIndices: result.lockedTileIndices });
    }
  }
  const changedTileIndices = [];
  for (let index = 0; index < world.tiles.length; index += 1) {
    if (before[index] !== world.tiles[index].parent) changedTileIndices.push(index);
  }
  return { changedTileIndices, areaLocks };
}

// Saved coverage is state, not a fresh flood fill. Broken bridges and newly
// placed blocks must not move boundaries merely because the world was loaded.
export function validateAreaLockParents(world) {
  const changedTileIndices = [];
  const counts = new Map();
  for (const [index, tile] of (world?.tiles ?? []).entries()) {
    if (tile.parent === 0) continue;
    const parent = tile.parent;
    const capacity = Number.isInteger(parent) && parent > 0
      ? AREA_LOCK_CAPACITY.get(world.tiles[parent]?.fg) : null;
    const count = counts.get(parent) ?? 0;
    if (!capacity || index === parent || !mayBeAreaLocked(tile, parent) || count >= capacity) {
      tile.parent = 0;
      changedTileIndices.push(index);
    } else counts.set(parent, count + 1);
  }
  return { changedTileIndices };
}

export function worldLockTile(world) {
  if (!world?.tiles) return null;
  const index = world.tiles.findIndex((tile) => isWorldLockItemID(tile?.fg));
  return index === -1
    ? null
    : {
        index,
        x: index % world.width,
        y: Math.floor(index / world.width),
        tile: world.tiles[index],
      };
}

export function ownerForTile(world, tile) {
  if (!world || !tile) return null;
  if (LOCK_ITEM_IDS.has(tile.fg)) return tile.extra?.ownerUserID ?? null;
  if (tile.parent > 0 && tile.parent < world.tiles.length) {
    const parent = world.tiles[tile.parent];
    if (isAreaLockItemID(parent?.fg)) return parent.extra?.ownerUserID ?? null;
  }
  return worldLockTile(world)?.tile.extra?.ownerUserID ?? null;
}

function inventoryAmount(inventory, itemID) {
  return Number.isInteger(inventory?.get?.(itemID)) ? inventory.get(itemID) : 0;
}

function canReceive(
  inventory,
  itemID,
  amount,
  maximumEntries,
  { sourceSlotWillBeFreed = false } = {},
) {
  const current = inventoryAmount(inventory, itemID);
  if (current + amount > 200) return false;
  return current > 0 || inventory.size < maximumEntries || sourceSlotWillBeFreed;
}

function transformInventory(
  inventory,
  sourceID,
  sourceAmount,
  targetID,
  targetAmount,
  maximumEntries,
) {
  if (inventoryAmount(inventory, sourceID) < sourceAmount) {
    return { handled: true, changed: false, reason: "not-enough-locks" };
  }
  const sourceCurrent = inventoryAmount(inventory, sourceID);
  if (
    !canReceive(inventory, targetID, targetAmount, maximumEntries, {
      sourceSlotWillBeFreed:
        sourceID !== targetID && sourceCurrent === sourceAmount,
    })
  ) {
    return { handled: true, changed: false, reason: "target-stack-full" };
  }
  const sourceRemaining = sourceCurrent - sourceAmount;
  if (sourceRemaining > 0) inventory.set(sourceID, sourceRemaining);
  else inventory.delete(sourceID);
  inventory.set(targetID, inventoryAmount(inventory, targetID) + targetAmount);
  return {
    handled: true,
    changed: true,
    sourceID,
    sourceAmount,
    targetID,
    targetAmount,
    reason: "lock-currency-converted",
  };
}

export function activateLockCurrency(
  inventory,
  itemID,
  { maximumEntries = MAX_INVENTORY_ENTRIES } = {},
) {
  if (!(inventory instanceof Map)) {
    return { handled: false, changed: false, reason: "invalid-inventory" };
  }
  if (itemID === 242) {
    return transformInventory(inventory, 242, 100, 1796, 1, maximumEntries);
  }
  if (itemID === 1796) {
    if (inventoryAmount(inventory, 1796) >= 100) {
      return transformInventory(inventory, 1796, 100, 7188, 1, maximumEntries);
    }
    return transformInventory(inventory, 1796, 1, 242, 100, maximumEntries);
  }
  if (itemID === 7188) {
    return transformInventory(inventory, 7188, 1, 1796, 100, maximumEntries);
  }
  return { handled: false, changed: false, reason: "not-lock-currency" };
}

export const LOCK_CURRENCY_ACTION = Object.freeze({
  COMPRESS_WORLD_LOCKS: "compress_world_locks",
  SHATTER_DIAMOND_LOCK: "shatter_diamond_lock",
  COMPRESS_DIAMOND_LOCKS: "compress_diamond_locks",
  SHATTER_BLUE_GEM_LOCK: "shatter_blue_gem_lock",
});

/**
 * Apply one explicitly confirmed currency conversion. Keeping Diamond Lock's
 * two meanings behind separate actions prevents a duplicate subtype-10 packet
 * from choosing the wrong conversion or spending a second stack.
 */
export function convertLockCurrency(
  inventory,
  action,
  { maximumEntries = MAX_INVENTORY_ENTRIES } = {},
) {
  if (!(inventory instanceof Map)) {
    return { handled: false, changed: false, reason: "invalid-inventory" };
  }
  if (action === LOCK_CURRENCY_ACTION.COMPRESS_WORLD_LOCKS) {
    return transformInventory(inventory, 242, 100, 1796, 1, maximumEntries);
  }
  if (action === LOCK_CURRENCY_ACTION.SHATTER_DIAMOND_LOCK) {
    return transformInventory(inventory, 1796, 1, 242, 100, maximumEntries);
  }
  if (action === LOCK_CURRENCY_ACTION.COMPRESS_DIAMOND_LOCKS) {
    return transformInventory(inventory, 1796, 100, 7188, 1, maximumEntries);
  }
  if (action === LOCK_CURRENCY_ACTION.SHATTER_BLUE_GEM_LOCK) {
    return transformInventory(inventory, 7188, 1, 1796, 100, maximumEntries);
  }
  return { handled: false, changed: false, reason: "unknown-lock-conversion" };
}

export function buildDiamondLockConversionDialog(diamondLockCount = 0) {
  const count = Number.isInteger(diamondLockCount)
    ? Math.max(0, Math.min(200, diamondLockCount))
    : 0;
  return [
    "set_default_color|`o",
    "add_label_with_icon|big|`wDiamond Lock``|left|1796|",
    `add_smalltext|You have ${count} Diamond Lock${count === 1 ? "" : "s"}. Choose one local sandbox conversion.|`,
    "add_button|compress_diamond_locks|`wCompress 100 DL into 1 Blue Gem Lock``|noflags|0|0|",
    "add_button|shatter_diamond_lock|`wShatter 1 DL into 100 World Locks``|noflags|0|0|",
    "end_dialog|lock_currency|Cancel||",
  ].join("\n");
}

export function stageLockCurrency(inventory, action, options = {}) {
  if (!(inventory instanceof Map)) return { handled: false, changed: false, reason: "invalid-inventory" };
  const after = new Map(inventory);
  const result = convertLockCurrency(after, action, options);
  return result.changed ? { ...result, inventory: after } : result;
}

export function lockConversionMessage(result) {
  if (!result?.handled) return null;
  if (!result.changed) {
    return result.reason === "target-stack-full"
      ? "Whoops, the destination lock stack or inventory is full."
      : "You need a full stack for that lock conversion.";
  }
  if (result.sourceID === 242) {
    return "You compressed 100 World Locks into a Diamond Lock!";
  }
  if (result.sourceID === 1796 && result.sourceAmount === 100) {
    return "You compressed 100 Diamond Locks into a Blue Gem Lock!";
  }
  if (result.sourceID === 1796) {
    return "You shattered a Diamond Lock into 100 World Locks!";
  }
  return "You shattered a Blue Gem Lock into 100 Diamond Locks!";
}
