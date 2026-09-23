import { hasSeedSupport } from "./seed-support.mjs";
import { LocalWorld } from "./local-sandbox.mjs";
import { applySeedSplice } from "./seed-splicing.mjs";
import { BUNNY_EGG_ID, MAGIC_EGG_ID, MAX_PLACED_EGG_COUNT, isBunnyEggItem } from "./magic-egg-extra.mjs";
import { tileBuildPermission } from "./lock-permissions.mjs";


export function stageMagicEggSplice(world, inventory, x, y, options = {}) {
  const itemLookup = options.itemLookup ?? world?.itemLookup;
  const reject = reason => ({ handled: true, changed: false, reason });
  const owned = inventory?.get?.(MAGIC_EGG_ID);
  if (!(inventory instanceof Map) || !Number.isInteger(owned) || owned < 1 || owned > 200) return reject("egg-not-owned");
  const egg = itemLookup?.byID?.get(MAGIC_EGG_ID);
  if (egg?.type !== 19 || egg.maxAmount !== 200) return reject("splice-invalid-seed-state");
  if (!Number.isInteger(x) || !Number.isInteger(y) || !world?.tileAt?.(x, y)) return reject("splice-invalid-seed-state");
  const permission = tileBuildPermission(world, world.tileAt(x, y), { playerUserID: options.playerUserID ?? 1, operation: "place", item: egg, itemLookup });
  if (!permission.accepted) return reject(permission.reason);
  if (!hasSeedSupport(world, itemLookup, x, y)) return reject("egg-needs-support");
  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  const result = applySeedSplice(afterWorld.tileAt(x, y), egg, { ...options, itemLookup });
  if (!result.changed) return result;
  const afterInventory = new Map(inventory);
  if (owned === 1) afterInventory.delete(MAGIC_EGG_ID); else afterInventory.set(MAGIC_EGG_ID, owned - 1);
  return { ...result, world: afterWorld, inventory: afterInventory };
}

// WorldTileManager::CanPlantTreeHere and World::OnPlantSeed in pinned GTopia.
// Single placement uses a zero-based counter; bulk dropping has different rules.
export function stageMagicEggPlacement(world, inventory, x, y, { itemLookup = world?.itemLookup, playerUserID = 1 } = {}) {
  const reject = reason => ({ accepted: false, changed: false, reason });
  const egg = itemLookup?.byID?.get(MAGIC_EGG_ID);
  if (egg?.type !== 19 || egg.maxAmount !== 200 || !isBunnyEggItem(itemLookup?.byID?.get(BUNNY_EGG_ID))) return reject("egg-catalogue-mismatch");
  const owned = inventory?.get?.(MAGIC_EGG_ID);
  if (!(inventory instanceof Map) || !Number.isInteger(owned) || owned < 1 || owned > 200) return reject("egg-not-owned");
  if (!Number.isInteger(x) || !Number.isInteger(y)) return reject("invalid-egg-position");
  const tile = world?.tileAt?.(x, y);
  if (!tile) return reject("egg-needs-support");
  const permission = tileBuildPermission(world, tile, { playerUserID, operation: "place", item: egg, itemLookup });
  if (!permission.accepted) return reject(permission.reason);
  if (tile.fg !== 0 && tile.fg !== BUNNY_EGG_ID) return reject("egg-needs-empty-tile");
  if (!hasSeedSupport(world, itemLookup, x, y)) return reject("egg-needs-support");
  const growing = tile.fg === BUNNY_EGG_ID;
  if (growing && (tile.extra?.kind !== "bunny-egg" || !Number.isInteger(tile.extra.eggCount) || tile.extra.eggCount < 0 || tile.extra.eggCount > 0xffffffff)) return reject("invalid-egg-state");
  if (growing && tile.extra.eggCount >= MAX_PLACED_EGG_COUNT) return reject("egg-full");
  const eggCount = growing ? tile.extra.eggCount + 1 : 0;
  let afterWorld;
  try { afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup }); }
  catch { return reject("invalid-egg-world"); }
  Object.assign(afterWorld.tileAt(x, y), { fg: BUNNY_EGG_ID, flags: tile.flags & ~0xe000, extra: { kind: "bunny-egg", eggCount } });
  const afterInventory = new Map(inventory);
  if (owned === 1) afterInventory.delete(MAGIC_EGG_ID); else afterInventory.set(MAGIC_EGG_ID, owned - 1);
  return { accepted: true, changed: true, reason: growing ? "egg-grown" : "egg-planted", world: afterWorld, inventory: afterInventory, eggCount };
}
