import { stageCreativeDroppedObject } from "./dropped-objects.mjs";
import { LocalWorld } from "./local-sandbox.mjs";
import { creditCreativeStack } from "./sandbox-protocol.mjs";
import { extinguishTile, HIGHLY_COMBUSTIBLE_BOX_ITEM_ID } from "./tile-fire.mjs";
import { TILE_FLAG_ON_FIRE } from "./tile-water.mjs";
import { FIRES_PER_BOX, isFireCount } from "./firefighting-progress.mjs";

/** Stage fire removal, lifetime progress and its milestone reward together. */
export function stageFireExtinguish(world, inventory, firesExtinguished, x, y, { itemLookup = world?.itemLookup, maximumEntries, positionSamples = [0.5, 0.5] } = {}) {
  const reject = (reason) => ({ accepted: false, reason });
  if (!isFireCount(firesExtinguished) || firesExtinguished === Number.MAX_SAFE_INTEGER) return reject("invalid-fire-count");
  if (!(inventory instanceof Map)) return reject("invalid-inventory");
  const tile = world?.tileAt?.(x, y);
  if (!tile || !(tile.flags & TILE_FLAG_ON_FIRE)) return reject("not-burning");
  const afterCount = firesExtinguished + 1;
  const milestone = afterCount % FIRES_PER_BOX === 0;
  const afterInventory = new Map(inventory);
  let reward = null;
  let rewardDrop = null;
  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  if (milestone) {
    const box = itemLookup?.byID.get(HIGHLY_COMBUSTIBLE_BOX_ITEM_ID);
    if (box?.type !== 32 || box.maxAmount !== 200) return reject("fire-reward-catalogue-mismatch");
    reward = creditCreativeStack(afterInventory, box, 1, { maximumEntries });
    if (!reward.accepted) {
      if (!["stack-full", "inventory-full"].includes(reward.reason)) return reject(reward.reason);
      // The more complete GTopia PutOutFire implementation drops the earned
      // box when it cannot fit in the backpack. Journal that fallback too.
      if (!Array.isArray(positionSamples) || positionSamples.length !== 2 || positionSamples.some((sample) => !Number.isFinite(sample) || sample < 0 || sample >= 1)) return reject("invalid-fire-reward-position");
      const drop = stageCreativeDroppedObject(afterWorld, box, 1, { x: x * 32 + Math.floor(positionSamples[0] * 32), y: y * 32 + Math.floor(positionSamples[1] * 32) });
      if (!drop.accepted) return reject(drop.reason);
      afterWorld.droppedObjects = drop.droppedObjects;
      afterWorld.lastDroppedObjectUID = drop.lastDroppedObjectUID;
      rewardDrop = drop.object;
    }
  }
  extinguishTile(afterWorld.tileAt(x, y));
  return { accepted: true, reason: "fire-extinguished", world: afterWorld, inventory: afterInventory, firesExtinguished: afterCount, milestone, reward, rewardDrop };
}
