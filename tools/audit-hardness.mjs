import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decodeItemCatalog } from '../src/item-catalog.mjs';
import { localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { resolveWearableEffects } from '../src/wearable-effects.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = `${root}runtime/hardness-audit`;
mkdirSync(out, { recursive: true });
const cache = `${out}/wiki.json`;
const { items } = decodeItemCatalog(readFileSync(`${root}runtime/items-v5.33-osx.dat`));
const args = process.argv.slice(2);
if (args.some(a => a !== '--refresh-wiki')) throw Error('Usage: node tools/audit-hardness.mjs [--refresh-wiki]');
// Sample common blocks plus each positive hardness represented by non-seed
// placeables. The full local formula comparison below includes EVERY record.
const sampleItems = new Map();
for (const id of [2, 14, 10, 4, 6, 20, 28, 48, 202, 242, 566, 864]) sampleItems.set(id, items[id]);
for (const hardness of new Set(items.filter(i => i.id % 2 === 0 && i.breakDamage > 0 && i.type !== 20).map(i => i.breakDamage))) {
  const item = items.find(i => i.id % 2 === 0 && i.breakDamage === hardness && i.type !== 20);
  sampleItems.set(item.id, item);
}
function query(params) {
  const argv = ['-fsSLG', '--max-time', '30', 'https://growtopiawiki.com/api.php'];
  for (const [k,v] of Object.entries({ format: 'json', ...params })) argv.push('--data-urlencode', `${k}=${v}`);
  const result = JSON.parse(execFileSync('curl', argv, { encoding: 'utf8', maxBuffer: 8e6 }));
  if (result.error) throw Error(`${result.error.code}: ${result.error.info}`);
  return result;
}
if (args.includes('--refresh-wiki')) {
  const module = Object.values(query({ action:'query', prop:'revisions', rvprop:'ids|content', rvslots:'main', titles:'Module:Item' }).query.pages)[0];
  const source = module.revisions[0].slots.main['*'];
  if (!source.includes('math.ceil(hardness / 6)') || !source.includes('math.ceil(hardness / 8)')) throw Error('Wiki formula changed; review before auditing');
  const samples = [];
  for (const item of sampleItems.values()) {
    try {
      const parsed = query({ action:'parse', page:item.name, prop:'text|revid', redirects:1 }).parse;
      const html = parsed.text['*'];
      const row = html.match(/Hardness[\s\S]*?<\/tr>/i)?.[0];
      const hits = [...(row ?? '').matchAll(/(\d+)\s*Hits/g)].map(m => Number(m[1]));
      samples.push({ id:item.id, name:item.name, revision:parsed.revid, fist:hits[0] ?? null, pickaxe:hits[1] ?? null,
        status:hits.length >= 2 ? 'read' : 'no-hardness-row' });
    } catch (e) { samples.push({ id:item.id, name:item.name, status:'unavailable', error:e.message }); }
  }
  writeFileSync(cache, JSON.stringify({ checkedAt:new Date().toISOString(), moduleRevision:module.revisions[0].revid, samples }, null, 2)+'\n');
}
const wiki = existsSync(cache) ? JSON.parse(readFileSync(cache)) : null;
const pickaxe = resolveWearableEffects({ equipped:{ hand:98 } });
const samples = new Map((wiki?.samples ?? []).map(s => [s.id,s]));
const rows = items.map(item => {
  const fist = localRequiredBreakHits(item), enhanced = localRequiredBreakHits(item, pickaxe);
  const positive = item.breakDamage > 0;
  const formulaMatches = !positive || fist === Math.ceil(item.breakDamage / 6) && enhanced === Math.ceil(item.breakDamage / 8);
  const sample = samples.get(item.id);
  const wikiStatus = !sample ? 'not-individually-checked' : sample.status !== 'read' ? sample.status
    : !positive ? 'zero-hardness-not-breakable-by-formula' : sample.fist === fist && sample.pickaxe === enhanced ? 'match' : 'mismatch';
  return { id:item.id, name:item.name, rawHardness:item.breakDamage, fist, pickaxe:enhanced,
    formulaStatus:positive ? formulaMatches ? 'match' : 'mismatch' : 'zero-hardness-special-or-nonplaceable',
    wikiStatus, wikiFist:sample?.fist ?? '', wikiPickaxe:sample?.pickaxe ?? '' };
});
const summary = { records:rows.length, positiveHardness:rows.filter(r=>r.rawHardness>0).length,
  formulaMismatches:rows.filter(r=>r.formulaStatus==='mismatch').length,
  wikiCheckedAt:wiki?.checkedAt ?? null, wikiModuleRevision:wiki?.moduleRevision ?? null,
  sampledPages:wiki?.samples.length ?? 0, sampleMatches:rows.filter(r=>r.wikiStatus==='match').length,
  sampleMismatches:rows.filter(r=>r.wikiStatus==='mismatch'),
  sampleUnavailable:rows.filter(r=>['unavailable','no-hardness-row'].includes(r.wikiStatus)).map(r=>r.name),
  caveat:'Catalog-wide formula audit, not individual wiki verification of every hardness value. Zero-hardness records, protected blocks, seeds, interactive behavior and specialized tool powers need separate rules.' };
writeFileSync(`${out}/report.json`, JSON.stringify({summary,rows},null,2)+'\n');
const columns = Object.keys(rows[0]);
const csv = v => `"${String(v).replaceAll('"','""')}"`;
writeFileSync(`${out}/report.csv`, [columns, ...rows.map(r=>columns.map(c=>r[c]))].map(r=>r.map(csv).join(',')).join('\n')+'\n');
console.log(JSON.stringify(summary,null,2));
if (summary.formulaMismatches || summary.sampleMismatches.length) process.exitCode=1;
