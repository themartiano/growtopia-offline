import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { decodeItemCatalog } from '../src/item-catalog.mjs';
import { localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { resolveWearableEffects } from '../src/wearable-effects.mjs';
import { parseWikiItemHardness, parseWikiHardnessBatch, compareWikiHardness } from './lib/wiki-hardness.mjs';

const exec = promisify(execFile);

const root = fileURLToPath(new URL('../', import.meta.url));
const out = `${root}runtime/hardness-audit`;
mkdirSync(out, { recursive: true });
const cache = `${out}/wiki.json`;
const { items } = decodeItemCatalog(readFileSync(`${root}runtime/items-v5.33-osx.dat`));
const names = new Map();
for (const item of items.filter(item=>item.type!==19)) names.set(item.name, (names.get(item.name) ?? 0)+1);
const ambiguous = item => names.get(item.name)>1;
const args = process.argv.slice(2);
if (args.some(a => !['--refresh-wiki', '--all-wiki'].includes(a))) throw Error('Usage: node tools/audit-hardness.mjs [--refresh-wiki] [--all-wiki]');
// Sample common blocks plus each positive hardness represented by non-seed
// placeables. The full local formula comparison below includes EVERY record.
const sampleItems = new Map();
for (const id of [2, 14, 10, 4, 6, 20, 28, 48, 202, 242, 566, 864]) sampleItems.set(id, items[id]);
for (const hardness of new Set(items.filter(i => i.id % 2 === 0 && i.breakDamage > 0 && i.type !== 20).map(i => i.breakDamage))) {
  const item = items.find(i => i.id % 2 === 0 && i.breakDamage === hardness && i.type !== 20);
  sampleItems.set(item.id, item);
}
if (args.includes('--all-wiki')) {
  for (const item of items) {
    if (item.breakDamage > 0 && item.type !== 19) sampleItems.set(item.id, item);
  }
}
async function query(params) {
  const argv = ['-fsSLG', '--max-time', '30', 'https://growtopiawiki.com/api.php'];
  for (const [k,v] of Object.entries({ format: 'json', ...params })) argv.push('--data-urlencode', `${k}=${v}`);
  const { stdout } = await exec('curl', argv, { encoding: 'utf8', maxBuffer: 8e6 });
  const result = JSON.parse(stdout);
  if (result.error) throw Error(`${result.error.code}: ${result.error.info}`);
  return result;
}
if (args.includes('--refresh-wiki')) {
  const module = Object.values((await query({ action:'query', prop:'revisions', rvprop:'ids|content', rvslots:'main', titles:'Module:Item' })).query.pages)[0];
  const source = module.revisions[0].slots.main['*'];
  if (!source.includes('math.ceil(hardness / 6)') || !source.includes('math.ceil(hardness / 8)')) throw Error('Wiki formula changed; review before auditing');
  // A full crawl resumes previously read pages. Unavailable pages are retried;
  // each entry retains its actual fetch time rather than claiming a fresh read.
  const previous = existsSync(cache) ? JSON.parse(readFileSync(cache)) : null;
  const samples = new Map((previous?.samples ?? []).map(row => [row.id, {checkedAt:previous.checkedAt, ...row}]));
  const pending = [...sampleItems.values()].filter(item => {
    const page = samples.get(item.id);
    return !args.includes('--all-wiki') || !['read','missing-page'].includes(page?.status) || page?.name !== item.name
      || ambiguous(item) && page?.status === 'read' && !('wikiItemID' in page);
  });
  const save = () => {
    writeFileSync(`${cache}.tmp`, JSON.stringify({ checkedAt:new Date().toISOString(), moduleRevision:module.revisions[0].revid,
    scope:args.includes('--all-wiki') ? 'all-positive-hardness-non-seed' : 'sample',
    samples:[...samples.values()].sort((a,b)=>a.id-b.id) }, null, 2)+'\n');
    renameSync(`${cache}.tmp`, cache);
  };
  console.log(`Fetching ${pending.length} wiki pages; ${samples.size} cached.`);
  let finished = 0;
  async function worker() {
    async function readPage(item) {
      const base = {id:item.id, name:item.name, checkedAt:new Date().toISOString()};
      try {
        const parsed = (await query({ action:'parse', page:item.name, prop:'text|revid', redirects:1 })).parse;
        const {hits, wikiItemID} = parseWikiItemHardness(parsed.text['*'], item.id);
        samples.set(item.id, {...base, source:'item-page', title:parsed.title, revision:parsed.revid,
          wikiItemID, ...hits,
          status:hits ? 'read' : 'no-hardness-row'});
      } catch (e) {
        samples.set(item.id, {...base, status:e.message.startsWith('missingtitle:') ? 'missing-page' : 'unavailable', error:e.message});
      }
    }
    while (pending.length) {
      const batch = pending.splice(0, args.includes('--all-wiki') ? 20 : 1);
      try {
        if (batch.length === 1 || batch.some(item => /[|{}<>\n]/.test(item.name))) throw Error('Use ordinary item pages');
        // Public wiki rendering only: use precisely the infobox that article
        // pages display, avoiding the site's restricted internal item API.
        const text = batch.map(item => `<div id="hardness-audit-${item.id}">{{#invoke:Item|Infobox|name=${item.name}}}</div>`).join('\n');
        const parsed = (await query({action:'parse', title:'Hardness audit', text, prop:'text'})).parse;
        const entries = parseWikiHardnessBatch(parsed.text['*'], batch.map(item=>item.id));
        for (const item of batch) {
          const hits = entries.get(item.id);
          // An article can redirect or select another infobox name. Validate
          // every missing value or discrepancy against that actual article.
          if (ambiguous(item) || !hits || hits.fist !== Math.ceil(item.breakDamage/6) || hits.pickaxe !== Math.ceil(item.breakDamage/8)) {
            await readPage(item);
          } else {
            samples.set(item.id, {id:item.id, name:item.name, checkedAt:new Date().toISOString(),
              source:'public-wiki-infobox', moduleRevision:module.revisions[0].revid, ...hits, status:'read'});
          }
        }
      } catch {
        for (const item of batch) await readPage(item);
      }
      finished += batch.length;
      save(); console.log(`${finished} fetched; ${pending.length} remaining`);
    }
  }
  await Promise.all(Array.from({length:4}, worker));
  save();
}
const wiki = existsSync(cache) ? JSON.parse(readFileSync(cache)) : null;
const pickaxe = resolveWearableEffects({ equipped:{ hand:98 } });
const samples = new Map((wiki?.samples ?? []).map(s => [s.id,s]));
const rows = items.map(item => {
  const fist = localRequiredBreakHits(item), enhanced = localRequiredBreakHits(item, pickaxe);
  const positive = item.breakDamage > 0;
  const formulaMatches = !positive || fist === Math.ceil(item.breakDamage / 6) && enhanced === Math.ceil(item.breakDamage / 8);
  const sample = samples.get(item.id);
  const wikiStatus = compareWikiHardness(item, fist, enhanced, sample, ambiguous(item));
  return { id:item.id, name:item.name, rawHardness:item.breakDamage, fist, pickaxe:enhanced,
    formulaStatus:positive ? formulaMatches ? 'match' : 'mismatch' : 'zero-hardness-special-or-nonplaceable',
    wikiStatus, wikiFist:sample?.fist ?? '', wikiPickaxe:sample?.pickaxe ?? '',
    wikiSource:sample?.source ?? (sample ? 'item-page' : ''), wikiItemID:sample?.wikiItemID ?? '', wikiTitle:sample?.title ?? '',
    wikiRevision:sample?.revision ?? '', wikiCheckedAt:sample ? sample.checkedAt ?? wiki?.checkedAt ?? '' : '' };
});
const summary = { records:rows.length, positiveHardness:rows.filter(r=>r.rawHardness>0).length,
  formulaMismatches:rows.filter(r=>r.formulaStatus==='mismatch').length,
  wikiCheckedAt:wiki?.checkedAt ?? null, wikiModuleRevision:wiki?.moduleRevision ?? null,
  targetedPages:sampleItems.size, sampledPages:wiki?.samples.length ?? 0, sampleMatches:rows.filter(r=>r.wikiStatus==='match').length,
  sampleMismatches:rows.filter(r=>r.wikiStatus==='mismatch'),
  wikiStatuses:Object.fromEntries([...new Set(rows.map(r=>r.wikiStatus))].map(status=>[status,rows.filter(r=>r.wikiStatus===status).length])),
  sampleUnavailable:rows.filter(r=>['unavailable','no-hardness-row','missing-page'].includes(r.wikiStatus)).map(r=>r.name),
  caveat:'Wiki comparisons verify displayed fist/Pickaxe counts, not exact raw durability. Missing pages are unverified. Zero-hardness records, protected blocks, seeds, interactive behavior and specialized tool powers need separate rules.' };
writeFileSync(`${out}/report.json`, JSON.stringify({summary,rows},null,2)+'\n');
const columns = Object.keys(rows[0]);
const csv = v => `"${String(v).replaceAll('"','""')}"`;
writeFileSync(`${out}/report.csv`, [columns, ...rows.map(r=>columns.map(c=>r[c]))].map(r=>r.map(csv).join(',')).join('\n')+'\n');
console.log(JSON.stringify(summary,null,2));
if (summary.formulaMismatches || summary.sampleMismatches.length) process.exitCode=1;
