import { stageCreativeDroppedObject } from "./dropped-objects.mjs";

export const COMBUSTION_SMOKE_EFFECT_ID = 1;
// Recipe facts: https://growtopiawiki.com/w/Guide%3AHighly_Combustible_Box
// Obsidian requires 20; Fedora requires 200. Other listed recipes are 1:1.
// GTopia caaddd843efc5e8b295979a7dd3eb5eb9f005202 World::FlameUpTile
// corroborates per-object conversion, retained unknown items and remainders.
export const COMBUSTION_RECIPES = Object.freeze([
  [3182, 3186], [3208, 3242], [4176, 4178], [3610, 3612],
  [1706, 3420], [4540, 4542], [3948, 6838], [9400, 9402],
  [2290, 3302], [3538, 3540],
  [1166, 3104], [3060, 3058], [3048, 3046], [3056, 3054],
  [98, 3070], [3166, 3168], [5496, 5498],
  [6688, 6678], [6690, 6680], [6692, 6682], [6696, 6686],
  [462, 13682, 200],
  [3090, 3128], [3584, 3580], [866, 3688], [4308, 4338],
  [1012, 5014], [592, 5014], [1018, 5014], [2402, 5014],
  [2564, 2566], [7344, 7346], [5042, 7702, 20],
].map(([sourceID, targetID, inputCount = 1]) => Object.freeze({ sourceID, targetID, inputCount })));
const recipes = new Map(COMBUSTION_RECIPES.map((recipe) => [recipe.sourceID, recipe]));

/** Convert only dropped stacks whose stored position lies inside this tile. */
export function stageCombustibleContents(world, x, y, { itemLookup = world?.itemLookup, positionSamples = null } = {}) {
  const reject = (reason) => ({ accepted: false, reason });
  if (positionSamples !== null && !Array.isArray(positionSamples)) return reject("invalid-combustion-position");
  const state = { droppedObjects: world.droppedObjects.map((object) => ({ ...object })), lastDroppedObjectUID: world.lastDroppedObjectUID };
  const changedObjects = [];
  const spawnedObjects = [];
  for (const object of state.droppedObjects) {
    if (Math.floor(object.x / 32) !== x || Math.floor(object.y / 32) !== y) continue;
    const recipe = recipes.get(object.itemID);
    if (!recipe || object.count < recipe.inputCount) continue;
    const source = itemLookup?.byID.get(recipe.sourceID);
    const target = itemLookup?.byID.get(recipe.targetID);
    if (source?.maxAmount !== 200 || target?.maxAmount !== 200) return reject("combustion-catalogue-mismatch");
    const remaining = object.count % recipe.inputCount;
    object.itemID = recipe.targetID;
    object.count = Math.floor(object.count / recipe.inputCount);
    changedObjects.push(object);
    if (remaining > 0) {
      const sampleIndex = spawnedObjects.length * 2;
      const samples = positionSamples?.slice(sampleIndex, sampleIndex + 2) ?? [0.5, 0.5];
      if (samples.length !== 2 || samples.some((sample) => !Number.isFinite(sample) || sample < 0 || sample >= 1)) return reject("invalid-combustion-position");
      const remainder = stageCreativeDroppedObject({ ...world, ...state }, source, remaining, { x: x * 32 + Math.floor(samples[0] * 32), y: y * 32 + Math.floor(samples[1] * 32) });
      if (!remainder.accepted) return reject(remainder.reason);
      state.droppedObjects = remainder.droppedObjects;
      state.lastDroppedObjectUID = remainder.lastDroppedObjectUID;
      spawnedObjects.push(remainder.object);
    }
  }
  return { accepted: true, ...state, changedObjects, spawnedObjects };
}
