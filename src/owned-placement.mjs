import { tileBuildPermission } from "./lock-permissions.mjs";
import { hasSeedSupport } from "./seed-support.mjs";
import { LocalWorld } from "./local-sandbox.mjs";
import { applyBasicTileAction, isPlainBackgroundItem } from "./sandbox-protocol.mjs";

export function stageOwnedPlacement(world, inventory, item, x, y, {
  itemLookup = world?.itemLookup,
  allowOccupiedForeground = false,
  consumeAmount = 1,
  playerUserID = 1,
  adminMode = false,
  applyPlacement = (tile, afterWorld, canonical) => applyBasicTileAction(tile, canonical, { world: afterWorld, playerUserID, allowProtectedEdits: adminMode }),
} = {}) {
  const reject = reason => ({ changed: false, supported: false, reason });
  if (![0,1].includes(consumeAmount)) return reject("invalid-use-consumption");
  const canonical = itemLookup?.byID?.get(item?.id);
  if (!canonical || [18,32].includes(canonical.id)) return reject("unsupported-owned-placement");
  const owned = inventory?.get?.(canonical.id);
  if (!(inventory instanceof Map) || !Number.isInteger(owned) || owned < 1 || owned > canonical.maxAmount) return reject("item-not-owned");
  if (!Number.isInteger(x) || !Number.isInteger(y) || !world?.tileAt?.(x,y)) return reject("invalid-placement-position");
  if (canonical.type !== 8) {
    const permission = tileBuildPermission(world, world.tileAt(x,y), { playerUserID, item: canonical, itemLookup, adminMode });
    if (!permission.accepted) return reject(permission.reason);
  }
  if (canonical.type === 19 && !hasSeedSupport(world, itemLookup, x, y)) return reject("seed-needs-support");
  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  const action = applyPlacement(afterWorld.tileAt(x,y), afterWorld, canonical);
  if (!action.changed) return action;
  // Basic tile actions also serve explicit creative replacement commands.
  // Normal foreground placement must not overwrite a block, reset its extra
  // data, or release its ownership/weather state. Splicing opts in separately.
  if (!allowOccupiedForeground && !isPlainBackgroundItem(canonical) && world.tileAt(x,y).fg !== 0) {
    return reject("placement-needs-empty-foreground");
  }
  const afterInventory = new Map(inventory);
  if (owned === consumeAmount) afterInventory.delete(canonical.id); else afterInventory.set(canonical.id,owned-consumeAmount);
  return { ...action, world: afterWorld, inventory: afterInventory, consumedAmount: consumeAmount };
}
