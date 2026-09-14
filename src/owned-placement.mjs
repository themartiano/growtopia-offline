import { LocalWorld } from "./local-sandbox.mjs";
import { applyBasicTileAction } from "./sandbox-protocol.mjs";

export function stageOwnedPlacement(world, inventory, item, x, y, {
  itemLookup = world?.itemLookup,
  applyPlacement = (tile, afterWorld, canonical) => applyBasicTileAction(tile, canonical, { world: afterWorld }),
} = {}) {
  const reject = reason => ({ changed: false, supported: false, reason });
  const canonical = itemLookup?.byID?.get(item?.id);
  if (!canonical || [18,32].includes(canonical.id)) return reject("unsupported-owned-placement");
  const owned = inventory?.get?.(canonical.id);
  if (!(inventory instanceof Map) || !Number.isInteger(owned) || owned < 1 || owned > canonical.maxAmount) return reject("item-not-owned");
  if (!Number.isInteger(x) || !Number.isInteger(y) || !world?.tileAt?.(x,y)) return reject("invalid-placement-position");
  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  const action = applyPlacement(afterWorld.tileAt(x,y), afterWorld, canonical);
  if (!action.changed) return action;
  const afterInventory = new Map(inventory);
  if (owned === 1) afterInventory.delete(canonical.id); else afterInventory.set(canonical.id,owned-1);
  return { ...action, world: afterWorld, inventory: afterInventory };
}
