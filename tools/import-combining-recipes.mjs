// Offline, reproducible import of public MediaWiki query/revisions responses.
// node tools/import-combining-recipes.mjs pages.json output.json
// Retain facts and revision IDs, never raw article text or proprietary assets.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeItemCatalog } from '../src/item-catalog.mjs';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Usage: import-combining-recipes.mjs pages.json output.json');
const raw = readFileSync(input);
const items = decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat', import.meta.url))).items;
const normalize = s => s.replaceAll('’', "'").replaceAll('_', ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const names = new Map(items.map(item => [normalize(item.name), item]));
const lookup = name => names.get(normalize(name));
const recipes = [], deferred = [];
const pages = JSON.parse(raw);
const conditions = {RequireWinterFest: 'winterfest', RequireLNY: 'lunarnewyear'};

for (const page of pages) {
  const revision = page.revisions?.[0];
  if (!revision) continue;
  const text = revision.slots.main.content;
  const stack = [];
  let itemName = page.title;
  // Balanced template boundaries keep requirements attached to their recipe.
  // TableRecipeCombine describes another item's recipe and is never imported.
  for (const match of text.matchAll(/\{\{|\}\}/g)) {
    if (match[0] === '{{') {
      const name = text.slice(match.index + 2).split(/[|}]/, 1)[0].trim();
      stack.push({start: match.index, name});
      continue;
    }
    const node = stack.pop();
    if (!node) continue;
    const body = text.slice(node.start + 2, match.index);
    if (node.name === 'Item') {
      itemName = body.match(/(?:^|\|)\s*name\s*=\s*([^|}]+)/)?.[1].trim() ?? page.title;
      continue;
    }
    const custom = node.name === 'RecipeCustom' && body.includes('Guide:Combining');
    if (node.name !== 'RecipeCombine' && !custom) continue;
    const source = {page: page.title, revision: revision.revid};
    const skip = reason => deferred.push({name: itemName, ...source, reason});
    let inputs, count = 1, machineID, requires = {};
    const parents = stack.map(parent => parent.name);
    if (parents.some(name => !Object.hasOwn(conditions, name) && name !== 'RequireCustom')) {
      skip(`unsupported-requirement:${parents.join(',')}`); continue;
    }
    for (const parent of parents) if (conditions[parent]) requires.event = conditions[parent];
    if (custom) {
      // Four recipes use prose instead of RecipeCombine, but have the same
      // explicit ItemLink/count syntax and an audited environmental condition.
      const wet = /In a \[\[Laboratory\]\] with a \[\[Water Bucket\|Water\]\] on it/.test(body);
      const campfire = /In an \[\[E-Z Cook Oven\]\] with a \[\[Campfire\]\] on top of it/.test(body);
      if (!wet && !campfire) { skip('custom-recipe-needs-review'); continue; }
      inputs = [...body.matchAll(/\{\{ItemLink\|([^{}|]+)\}\}\s*'''\(x(\d+)\)'''/g)].map(m => [m[1], Number(m[2])]);
      count = Number(body.match(/will yield '''(\d+)'''/)?.[1]);
      machineID = wet ? 912 : 952;
      if (wet) requires.wet = true;
      else requires.aboveID = lookup('Campfire').id;
    } else {
      const args = body.split('|').slice(1).map(arg => arg.trim());
      if (args.length > 8 || args.some(arg => arg.includes('='))) { skip('recipe-options-need-review'); continue; }
      inputs = [[args[0], Number(args[1])], [args[2], Number(args[3])], [args[4], Number(args[5])]];
      count = args[6] ? Number(args[6]) : 1;
      if (args[7]) machineID = lookup(args[7])?.id;
      if (args[7] && !machineID) { skip('unknown-machine'); continue; }
      if (parents.includes('RequireCustom')) {
        const parent = stack.find(parent => parent.name === 'RequireCustom');
        const prefix = text.slice(parent.start, node.start);
        if (prefix !== '{{RequireCustom|Chocolate Block|On a [[Chocolate Block]]|') { skip('custom-condition-needs-review'); continue; }
        requires.belowID = lookup('Chocolate Block').id;
      }
    }
    const result = lookup(itemName);
    if (!result || inputs.some(([name]) => !lookup(name))) { skip('catalogue-name-unresolved'); continue; }
    if (inputs.length !== 3 || ![count, ...inputs.map(([,count]) => count)].every(count => Number.isInteger(count) && count >= 1 && count <= 200)) { skip('invalid-quantities'); continue; }
    const ingredients = inputs.map(([name, count]) => [lookup(name).id, count]).sort((a,b) => a[0]-b[0]);
    if (new Set(ingredients.map(([id]) => id)).size !== 3) { skip('duplicate-ingredient'); continue; }
    const recipe = {itemID: result.id, name: result.name, count, ingredients, ...(machineID ? {machineID} : {}), ...(Object.keys(requires).length ? {requires} : {}), source};
    if (!recipes.some(r => JSON.stringify(r) === JSON.stringify(recipe))) recipes.push(recipe);
  }
}
recipes.sort((a,b) => a.itemID-b.itemID || JSON.stringify(a.ingredients).localeCompare(JSON.stringify(b.ingredients)));
const data = {schema: 1, source: 'https://growtopiawiki.com', guideRevision: 249351,
  inputSHA256: createHash('sha256').update(raw).digest('hex'),
  pagesRead: pages.length, missingPages: pages.filter(page => !page.revisions?.length).map(page => page.title), recipes, deferred};
writeFileSync(output, JSON.stringify(data, null, 2)+'\n');
console.log(JSON.stringify({recipes: recipes.length, outputs: new Set(recipes.map(r => r.itemID)).size, deferred: deferred.length,
  reasons: Object.fromEntries([...new Set(deferred.map(r => r.reason))].map(reason => [reason, deferred.filter(r => r.reason === reason).length]))}, null, 2));
