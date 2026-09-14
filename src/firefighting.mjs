import { LocalWorld } from "./local-sandbox.mjs";
import { creditCreativeStack } from "./sandbox-protocol.mjs";
import { extinguishTile, HIGHLY_COMBUSTIBLE_BOX_ITEM_ID } from "./tile-fire.mjs";
import { TILE_FLAG_ON_FIRE } from "./tile-water.mjs";
import { FIRES_PER_BOX, isFireCount } from "./firefighting-progress.mjs";

/** Stage fire removal, lifetime progress and its milestone reward together. */
export function stageFireExtinguish(world, inventory, firesExtinguished, x, y, { itemLookup = world?.itemLookup, maximumEntries } = {}) {
  const reject = (reason) => ({ accepted: false, reason });
  if (!isFireCount(firesExtinguished) || firesExtinguished === Number.MAX_SAFE_INTEGER) return reject("invalid-fire-count");
  if (!(inventory instanceof Map)) return reject("invalid-inventory");
  const tile = world?.tileAt?.(x, y);
  if (!tile || !(tile.flags & TILE_FLAG_ON_FIRE)) return reject("not-burning");
  const afterCount = firesExtinguished + 1;
  const milestone = afterCount % FIRES_PER_BOX === 0;
  const afterInventory = new Map(inventory);
  let reward = null;
  if (milestone) {
    const box = itemLookup?.byID.get(HIGHLY_COMBUSTIBLE_BOX_ITEM_ID);
    if (box?.type !== 32 || box.maxAmount !== 200) return reject("fire-reward-catalogue-mismatch");
    reward = creditCreativeStack(afterInventory, box, 1, { maximumEntries });
    // The reference's remove_fire ignores emplace's excess count: a full
    // box stack still extinguishes and advances progress, without wrapping
    // or creating a second stack. Keep the native backpack entry cap too.
    if (!reward.accepted && !["stack-full", "inventory-full"].includes(reward.reason)) return reject(reward.reason);
  }
  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  extinguishTile(afterWorld.tileAt(x, y));
  return { accepted: true, reason: "fire-extinguished", world: afterWorld, inventory: afterInventory, firesExtinguished: afterCount, milestone, reward };
}
