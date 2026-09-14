import { LocalWorld } from "./local-sandbox.mjs";
import { lockPlacementKind } from "./lock-behavior.mjs";
import { applyBasicTileAction } from "./sandbox-protocol.mjs";

export function stageOwnedLockPlacement(world, inventory, item, x, y, { itemLookup = world?.itemLookup, tankState = 0 } = {}) {
  const reject = reason => ({ changed: false, supported: false, reason });
  if (!["world", "area"].includes(lockPlacementKind(item?.id))) return reject("unsupported-lock-placement");
  const canonical = itemLookup?.byID?.get(item.id);
  if (canonical?.type !== 3 || canonical.maxAmount !== 200) return reject("unsupported-lock-catalogue");
  const owned = inventory?.get?.(item.id);
  if (!(inventory instanceof Map) || !Number.isInteger(owned) || owned < 1 || owned > canonical.maxAmount) return reject("lock-not-owned");
  if (!Number.isInteger(x) || !Number.isInteger(y) || !world?.tileAt?.(x,y)) return reject("invalid-lock-position");
  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  const action = applyBasicTileAction(afterWorld.tileAt(x,y), canonical, { world: afterWorld, tankState });
  if (!action.changed) return action;
  const afterInventory = new Map(inventory);
  if (owned === 1) afterInventory.delete(item.id); else afterInventory.set(item.id,owned-1);
  return { ...action, world: afterWorld, inventory: afterInventory };
}
