import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { decodeItemCatalog, buildItemLookup } from "../src/item-catalog.mjs";
import { recycleRewardPolicy, recyclingPolicy } from "../src/recycling.mjs";

// This reports policy coverage, not online correctness or item obtainability.
// Wiki categories identify research candidates, never automatic refund eligibility.
const root = fileURLToPath(new URL("../", import.meta.url));
const output = join(root, "runtime", "recycling-audit");
mkdirSync(output, { recursive: true });
const snapshotPath = join(output, "wiki-index.json");
const api = "https://growtopiawiki.com/api.php";
const refresh = process.argv.includes("--refresh-wiki");
if (process.argv.slice(2).some(arg => arg !== "--refresh-wiki")) {
  throw new Error("Usage: node tools/audit-recycling.mjs [--refresh-wiki]");
}
function query(parameters) {
  const args = ["--fail", "--silent", "--show-error", "--location", "--max-time", "30", "--get", api];
  for (const [key, value] of Object.entries({ action: "query", format: "json", ...parameters })) {
    args.push("--data-urlencode", `${key}=${value}`);
  }
  const result = JSON.parse(execFileSync("curl", args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }));
  if (result.error) throw new Error(`Wiki API: ${result.error.code}: ${result.error.info}`);
  return result;
}
function collect(parameters, key) {
  const rows = [], seen = new Set();
  let continuation = {};
  do {
    const result = query({ ...parameters, ...continuation });
    if (!Array.isArray(result.query?.[key])) throw new Error(`Missing wiki ${key} response`);
    rows.push(...result.query[key]);
    continuation = result.continue;
    if (continuation) {
      const token = JSON.stringify(continuation);
      if (seen.has(token)) throw new Error("Wiki pagination repeated a continuation");
      seen.add(token);
    }
  } while (continuation);
  return rows;
}
if (refresh) {
  const store = collect({ list: "categorymembers", cmtitle: "Category:Gem Store Items", cmnamespace: 0, cmlimit: 500 }, "categorymembers");
  const mentions = collect({ list: "search", srsearch: "recycl*", srnamespace: 0, srlimit: 100 }, "search");
  // Store only public titles/IDs, not article text or game assets. Write after
  // both fully paginated queries succeed, preserving the last usable snapshot.
  writeFileSync(snapshotPath, JSON.stringify({ checkedAt: new Date().toISOString(),
    storeCategory: "https://growtopiawiki.com/w/Category:Gem_Store_Items",
    searchQuery: "recycl*", store: store.map(({ pageid, title }) => ({ pageid, title })),
    mentions: mentions.map(({ pageid, title }) => ({ pageid, title })) }, null, 2) + "\n");
}
const wiki = existsSync(snapshotPath) ? JSON.parse(readFileSync(snapshotPath, "utf8")) : null;
const { items } = decodeItemCatalog(readFileSync(join(root, "runtime/items-v5.33-osx.dat")));
const lookup = buildItemLookup(items);
const normalize = name => name.replaceAll("_", " ").replace(/\s+/g, " ").trim().toLowerCase();
const storeNames = new Set(wiki?.store.map(row => normalize(row.title)) ?? []);
const mentions = new Set(wiki?.mentions.map(row => normalize(row.title)) ?? []);
const localNames = new Set(items.map(item => normalize(item.name)));
const disputed = new Set(recyclingPolicy.fixedRewards.filter(entry => entry.status === "disputed").map(entry => entry.itemID));
const rows = items.map(item => {
  const policy = recycleRewardPolicy(item, lookup);
  const status = disputed.has(item.id) ? "disputed" : policy.kind === "fixed"
    ? policy.maximum === 0 ? "documented-zero" : policy.evidence === "legacy-store-rule" ? "store-rule-inference" : "explicit-positive"
    : policy.kind === "store-estimate" ? "store-price-estimate"
    : policy.kind === "rarity" ? "rarity-estimate" : policy.kind === "none" ? "protected-or-gemless" : "unverified";
  return { itemID: item.id, name: item.name, seed: item.type === 19, rarity: item.rarity,
    status, maximum: policy.maximum, wikiStore: storeNames.has(normalize(item.name)),
    wikiRecycleMention: mentions.has(normalize(item.name)), source: policy.source ?? "" };
});
const count = selected => Object.fromEntries([...new Set(rows.map(row => row.status))].sort()
  .map(status => [status, selected.filter(row => row.status === status).length]));
const nonSeeds = rows.filter(row => !row.seed);
const candidates = nonSeeds.filter(row => row.wikiStore && row.status === "unverified");
const mentionGaps = nonSeeds.filter(row => row.wikiRecycleMention && row.status === "unverified");
const unmatched = wiki?.store.filter(row => !localNames.has(normalize(row.title))) ?? [];
const totals = { all: count(rows), nonSeed: count(nonSeeds), seed: count(rows.filter(row => row.seed)) };
const report = { scope: "Implementation coverage, not verified real-game payout coverage. Non-seed does not imply obtainable.",
  wikiCheckedAt: wiki?.checkedAt ?? null, records: rows.length, nonSeedRecords: nonSeeds.length,
  totals, wikiStorePages: wiki?.store.length ?? null, unmatchedWikiStorePages: unmatched,
  wikiStoreTotals: wiki ? count(nonSeeds.filter(row => row.wikiStore)) : null,
  storeCandidates: candidates, recyclingMentionGaps: mentionGaps, rows };
writeFileSync(join(output, "coverage.json"), JSON.stringify(report, null, 2) + "\n");
const csv = values => values.map(value => `"${String(value).replaceAll('"', '""')}"`).join(",");
const keys = Object.keys(rows[0]);
writeFileSync(join(output, "coverage.csv"), [csv(keys), ...rows.map(row => csv(keys.map(key => row[key])))].join("\n") + "\n");
const escape = value => String(value).replaceAll("|", "\\|").replaceAll("\n", " ");
const table = selected => ["| ID | Item | Offline status | Maximum gems/item |", "| ---: | --- | --- | ---: |",
  ...selected.map(row => `| ${row.itemID} | ${escape(row.name)} | ${row.status} | ${row.maximum} |`)].join("\n");
const markdown = ["# Recycling coverage", "", report.scope, "",
  `Local catalog: ${rows.length} records (${nonSeeds.length} non-seed records). Wiki snapshot: ${wiki?.checkedAt ?? "not loaded; run with --refresh-wiki"}.`, "",
  "| Policy status | Non-seed records | Seed records |", "| --- | ---: | ---: |",
  ...Object.keys(totals.all).map(status => `| ${status} | ${totals.nonSeed[status]} | ${totals.seed[status]} |`), "",
  "**Unverified currently means a zero offline fallback, not a confirmed zero in the real game.** Rarity estimates, store-rule inferences and store-price estimates are not individually verified payouts. Vaccine Drop and World Lock are classified separately as disputed; both currently pay zero. See docs/recycling-evidence.md.", "",
  `## Wiki store candidates (${candidates.length})`, "",
  `[Gem Store Items](${wiki?.storeCategory ?? "https://growtopiawiki.com/w/Category:Gem_Store_Items"}) contains ${wiki?.store.length ?? "unknown"} pages; ${unmatched.length} did not match a local item name. Entries can be pack contents or newer items: membership does not establish the 10% refund rule.`, "",
  table(candidates), "", `## Search-result title matches needing review (${mentionGaps.length})`, "",
  "These are name matches, not verified item-page identities. A result can describe a feature (such as Profile), history, trashing or a bug. This does not inspect every linked item in the article text; the Fistful Of Rings update is an example of a known body-text mention omitted by title matching. No match establishes a positive current payout.", "", table(mentionGaps), "",
  "## Unmatched store page names", "", ...unmatched.map(row => `- ${escape(row.title)}`), "",
  "Full per-item results are in coverage.csv and coverage.json alongside this report.", ""].join("\n");
writeFileSync(join(output, "coverage.md"), markdown);
console.log(JSON.stringify({ ...report, rows: undefined, unmatchedWikiStorePages: unmatched.length,
  storeCandidates: candidates.length, recyclingMentionGaps: mentionGaps.map(row => row.name), output }, null, 2));
