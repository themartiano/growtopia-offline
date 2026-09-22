import { readFileSync } from 'node:fs';
import { isChemicalCombinerItem } from './chemical-combiner-items.mjs';
import { TILE_FLAG_IS_ON } from './mechanical-tiles.mjs';
import { TILE_FLAG_IS_WET } from './tile-water.mjs';
import { stageCreativeDroppedObject, maximumDroppedObjectCount } from './dropped-objects.mjs';

const data = JSON.parse(readFileSync(new URL('./combining-recipes.json', import.meta.url), 'utf8'));
export const COMBINING_RECIPES = data.recipes;
const key = ingredients => JSON.stringify([...ingredients].sort((a,b) => a[0]-b[0]));
const recipes = new Map();
for (const recipe of COMBINING_RECIPES) {
  const signature = key(recipe.ingredients);
  if (recipes.has(signature)) throw Error(`Ambiguous combining recipe: ${recipe.name}`);
  recipes.set(signature, recipe);
}

/** Stage one documented recipe on open -> closed. Never mutate the source.
 * Exact stack quantities are the currently verified subset. Surplus/batched
 * processing is deliberately not inferred from recipe ratios.
 */
export function stageChemicalCombination(world, x, y, {itemLookup = world?.itemLookup, activeEvents = []} = {}) {
  const reject = reason => ({accepted: false, reason});
  const tile = world?.tileAt(x,y);
  if (!tile || !isChemicalCombinerItem(itemLookup?.byID.get(tile.fg))) return reject('not-chemical-combiner');
  if (!(tile.flags & TILE_FLAG_IS_ON)) return reject('combiner-opening');
  const contents = world.droppedObjects.filter(object => Math.floor((object.x+8)/32) === x && Math.floor((object.y+8)/32) === y);
  if (!contents.length) return reject('combiner-empty');
  if (contents.length !== 3) return reject('combiner-needs-three-stacks');
  if (contents.some(object => !Number.isInteger(object.count) || object.count < 1 || object.count > maximumDroppedObjectCount(itemLookup.byID.get(object.itemID)))) return reject('invalid-combiner-contents');
  const recipe = recipes.get(key(contents.map(object => [object.itemID, object.count])));
  if (!recipe) return reject('combiner-recipe-unknown');
  if (recipe.machineID && tile.fg !== recipe.machineID) return reject('combiner-wrong-machine');
  const requirements = recipe.requires ?? {};
  if (requirements.event && !activeEvents.includes(requirements.event)) return reject('combiner-event-inactive');
  if (requirements.wet && !(tile.flags & TILE_FLAG_IS_WET)) return reject('combiner-water-required');
  if (requirements.aboveID && world.tileAt(x,y-1)?.fg !== requirements.aboveID) return reject('combiner-campfire-required');
  if (requirements.belowID && world.tileAt(x,y+1)?.fg !== requirements.belowID) return reject('combiner-chocolate-required');
  const consumed = new Set(contents.map(object => object.uid));
  const remaining = world.droppedObjects.filter(object => !consumed.has(object.uid));
  const staged = stageCreativeDroppedObject({...world, droppedObjects: remaining}, itemLookup.byID.get(recipe.itemID), recipe.count, {x: x*32+8, y: y*32+8});
  if (!staged.accepted) return reject(staged.reason);
  return {...staged, recipe, removedObjects: contents, reason: 'combined'};
}

export function chemicalCombinationMessage(reason) {
  return {
    'combiner-needs-three-stacks': 'Drop exactly three ingredient stacks into the open machine.',
    'combiner-recipe-unknown': 'No supported recipe matches these ingredients and quantities.',
    'combiner-wrong-machine': 'These ingredients require a different kind of chemical combiner.',
    'combiner-event-inactive': 'This recipe requires its seasonal event to be active.',
    'combiner-water-required': 'This recipe needs water on the Laboratory.',
    'combiner-campfire-required': 'This recipe needs a Campfire directly above the oven.',
    'combiner-chocolate-required': 'This recipe needs a Chocolate Block directly below the Microwave.',
  }[reason] ?? null;
}
