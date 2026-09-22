import { isSupportedTreasure, treasureGemAmount } from './treasure-rewards.mjs';
import { maximumDroppedObjectCount, stageCreativeDroppedObject } from "./dropped-objects.mjs";
import { GEM_ITEM_ID } from "./gems.mjs";

const GEMLESS = 0x20000;
const SEEDLESS = 0x4;
const PERMANENT_OR_AUTOPICKUP = 0x208;
const validSample = (sample) => Number.isFinite(sample) && sample >= 0 && sample < 1;

// GTopia caaddd843efc5e8b295979a7dd3eb5eb9f005202, ItemInfo.cpp.
// The normal block/seed branch consumes one third of outcomes and returns
// before the gem roll, unless a separately rolled Lucky effect succeeds.
export function blockGemAmount(item, { sample, bonusSample = 0.5, amountSample = 0, doubleChanceActive = false, doubleSample = 0.5, lucky = false } = {}) {
  if (![sample, bonusSample, amountSample, doubleSample].every(validSample) || typeof doubleChanceActive !== "boolean" || typeof lucky !== 'boolean') return null;
  if (isSupportedTreasure(item)) {
    if ((item.flags & PERMANENT_OR_AUTOPICKUP) || (item.flags2 & GEMLESS)) return 0;
    return treasureGemAmount(item, amountSample) * (lucky ? 5 : 1) * (doubleChanceActive && doubleSample < 0.1 ? 2 : 1);
  }
  if (!Number.isInteger(item?.rarity) || item.rarity < 0 || item.rarity >= 999 ||
      (item.flags & (SEEDLESS | PERMANENT_OR_AUTOPICKUP)) || (item.flags2 & GEMLESS) ||
      item.type === 19 || item.type === 5 || (!lucky && sample < 1 / 3)) return 0;
  let amount = lucky || Math.floor(bonusSample * 20) === 0 ? 1 : 0;
  let range = Math.floor(item.rarity / 4);
  if (range > 1) {
    if (item.rarity < 31) range = Math.floor(range * 3 / 4);
    amount += Math.floor(amountSample * range);
    if (lucky) amount *= 5;
  }
  // Gemmin' Juice's pinned description grants a 10% chance to double the
  // complete block gem reward. It does not create gems on an item/seed roll.
  return amount * (doubleChanceActive && doubleSample < 0.1 ? 2 : 1);
}

export function treeGemAmount(seed, fruit, { sample = 0 } = {}) {
  if (!validSample(sample)) return null;
  if (seed?.type !== 19 || !Number.isInteger(seed.rarity) || seed.rarity < 0 || seed.rarity >= 999 ||
      seed.id !== fruit?.id + 1 || (seed.flags2 & GEMLESS) || (fruit.flags2 & GEMLESS)) return 0;
  let range = Math.floor(seed.rarity / 4);
  if (seed.rarity < 31) range = Math.floor(range * 3 / 4);
  return Math.floor(sample * Math.max(2, range));
}

export function gemDenominations(amount) {
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > 1_000_000) return null;
  const counts = [];
  for (const value of [100, 50, 10, 5, 1]) {
    while (amount >= value) { counts.push(value); amount -= value; }
  }
  return counts;
}

// GTopia World::DropGemsOnTile: reuse existing gem UIDs/positions in tile,
// remove excess objects, then spawn missing denominations with explicit jitter.
export function stageTileGems(world, x, y, amount, itemLookup, { positionSample = () => 0.5 } = {}) {
  const reject = (reason) => ({ accepted: false, changed: false, reason });
  if (!world?.tileAt?.(x, y) || !Array.isArray(world.droppedObjects) ||
      !Number.isSafeInteger(amount) || amount < 0 || amount > 2490) return reject("invalid-gem-context");
  if (amount === 0) return { accepted: true, changed: false, objects: [], modifiedObjects: [], removedObjects: [], droppedObjects: world.droppedObjects, lastDroppedObjectUID: world.lastDroppedObjectUID };
  const item = itemLookup?.byID?.get(GEM_ITEM_ID);
  if (item?.type !== 4 || maximumDroppedObjectCount(item) < 100) return reject("invalid-gem-item");
  const existing = world.droppedObjects.filter((object) => object.itemID === GEM_ITEM_ID &&
    Math.floor((object.x + 8) / 32) === x && Math.floor((object.y + 8) / 32) === y);
  const total = amount + existing.reduce((sum, object) => sum + object.count, 0);
  const denominations = gemDenominations(total);
  if (!denominations) return reject("invalid-gem-total");
  const modifiedObjects = existing.slice(0, denominations.length).map((object, index) => ({ ...object, count: denominations[index] }));
  const removedObjects = existing.slice(denominations.length);
  const updates = new Map(modifiedObjects.map((object) => [object.uid, object]));
  const deleted = new Set(removedObjects.map(({ uid }) => uid));
  let shadow = { ...world, droppedObjects: world.droppedObjects.flatMap((object) => deleted.has(object.uid) ? [] : [updates.get(object.uid) ?? object]) };
  const objects = [];
  for (let index = existing.length; index < denominations.length; index += 1) {
    if (typeof positionSample !== "function") return reject("invalid-position-entropy");
    const sx = positionSample();
    const sy = positionSample();
    if (!validSample(sx) || !validSample(sy)) return reject("invalid-position-entropy");
    const staged = stageCreativeDroppedObject(shadow, item, denominations[index], {
      x: x * 32 + 1 + Math.floor(sx * 14),
      y: y * 32 - 3 + Math.floor(sy * 22),
    });
    if (!staged.accepted) return reject(staged.reason);
    shadow = { ...shadow, droppedObjects: staged.droppedObjects, lastDroppedObjectUID: staged.lastDroppedObjectUID };
    objects.push(staged.object);
  }
  return { accepted: true, changed: true, objects, modifiedObjects, removedObjects, droppedObjects: shadow.droppedObjects, lastDroppedObjectUID: shadow.lastDroppedObjectUID };
}
