import { lockPlacementKind } from "./lock-behavior.mjs";
import { applyBasicTileAction } from "./sandbox-protocol.mjs";
import { stageOwnedPlacement } from "./owned-placement.mjs";

export function stageOwnedLockPlacement(world, inventory, item, x, y, { itemLookup = world?.itemLookup, tankState = 0, playerUserID = 1 } = {}) {
  const reject = reason => ({ changed: false, supported: false, reason });
  if (!["world", "area"].includes(lockPlacementKind(item?.id))) return reject("unsupported-lock-placement");
  const canonical = itemLookup?.byID?.get(item.id);
  if (canonical?.type !== 3 || canonical.maxAmount !== 200) return reject("unsupported-lock-catalogue");
  const result = stageOwnedPlacement(world, inventory, canonical, x, y, { itemLookup, playerUserID,
    applyPlacement: (tile, afterWorld) => applyBasicTileAction(tile, canonical, { world: afterWorld, tankState, playerUserID }),
  });
  if (result.reason === "item-not-owned") return reject("lock-not-owned");
  if (result.reason === "invalid-placement-position") return reject("invalid-lock-position");
  return result;
}
