// Read only the labelled table row, never an unrelated mention in article prose.
export function parseWikiHardness(html) {
  const rows = [...html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)]
    .map(match => match[0]).filter(row => /<td\b[^>]*>\s*Hardness\s*<\/td>/i.test(row));
  if (rows.length !== 1) return null;
  const text = rows[0].replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ');
  const hits = [...text.matchAll(/\b(\d+)\s+Hits?\b/gi)].map(match => Number(match[1]));
  return hits.length === 2 ? { fist: hits[0], pickaxe: hits[1] } : null;
}

export function wikiInfoboxSpriteID(html) {
  const header = html.match(/<div class="gtw-item-infobox-header">[\s\S]*?<div class="item-title/);
  const id = header?.[0].match(/src="https:\/\/cdn\.growtopiawiki\.com\/sprites\/(\d+)\.png"/);
  return id ? Number(id[1]) : null;
}

export function parseWikiItemHardness(html, itemID) {
  const marker = '<div class="gtw-item-infobox-header">';
  const boxes = html.split(marker).slice(1).map(part => marker + part);
  if (boxes.length <= 1) return {hits:parseWikiHardness(html), wikiItemID:wikiInfoboxSpriteID(html)};
  const matching = boxes.filter(box=>wikiInfoboxSpriteID(box)===itemID);
  if (matching.length !== 1) return {hits:null, wikiItemID:null};
  return {hits:parseWikiHardness(matching[0]), wikiItemID:itemID};
}

export function compareWikiHardness(item, fist, pickaxe, page, ambiguousName = false) {
  if (item.type === 19) return 'seed-harvesting-separate';
  if (!page) return 'not-individually-checked';
  if (page.status !== 'read') return page.status;
  if (ambiguousName && !Number.isInteger(page.wikiItemID)) return 'ambiguous-name';
  if (Number.isInteger(page.wikiItemID) && page.wikiItemID !== item.id) return 'different-item';
  if (!(item.breakDamage > 0)) return 'zero-hardness-special-or-nonplaceable';
  return page.fist === fist && page.pickaxe === pickaxe ? 'match' : 'mismatch';
}

export function parseWikiHardnessBatch(html, ids) {
  const parts = html.split(/<div id="hardness-audit-(\d+)">/);
  const rows = new Map();
  for (let index = 1; index < parts.length; index += 2) {
    const id = Number(parts[index]);
    if (rows.has(id)) throw Error(`Duplicate wiki batch item ${id}`);
    rows.set(id, parseWikiHardness(parts[index + 1]));
  }
  if (rows.size !== ids.length || ids.some(id => !rows.has(id))) throw Error('Incomplete wiki batch markers');
  return rows;
}
