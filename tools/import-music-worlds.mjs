import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { decodeItemCatalog, buildItemLookup } from "../src/item-catalog.mjs";
import { convertMusicWorld } from "../src/music-world-import.mjs";
import { installPlannerWorld } from "../src/planner-world-install.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const usage = "Usage: npm run music:import -- [--download | --file SONG.gtmusic|SONG.GMSF --name WORLD] [--dry-run] [--source-dir DIR] [--data-dir DIR] [--catalogue FILE] [--owner ID]";
try {
  const options = { source: join(root, "runtime/music-presets"), data: join(root, "data"), catalogue: join(root, "runtime/items-v5.33-osx.dat"), owner: 1 };
  const args = process.argv.slice(2), seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--help") { console.log(usage); process.exit(0); }
    if (seen.has(arg)) throw new Error(`Repeated option: ${arg}`);
    seen.add(arg);
    if (arg === "--download" || arg === "--dry-run") { options[arg.slice(2)] = true; continue; }
    const key = { "--source-dir": "source", "--data-dir": "data", "--catalogue": "catalogue", "--owner": "owner", "--file": "file", "--name": "name" }[arg];
    if (!key || !args[i + 1] || args[i + 1].startsWith("--")) throw new Error(usage);
    const value = args[++i]; options[key] = key === "owner" ? Number(value) : key === "name" ? value : resolve(value);
  }
  if (Boolean(options.file) !== Boolean(options.name)) throw new Error("--file and --name must be supplied together");
  if (options.file && (options.download || seen.has("--source-dir"))) throw new Error("--file cannot be combined with --download or --source-dir");
  const presets = options.file ? [{ file: options.file, name: options.name }]
    : JSON.parse(readFileSync(new URL("../src/music-presets.json", import.meta.url)));
  const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(options.catalogue)).items);
  // Validate the complete collection before publishing even the first world.
  const converted = presets.map(preset => {
    const bytes = options.download
      ? execFileSync("curl", ["--fail", "--silent", "--show-error", "--location", "--max-time", "30", preset.url], { maxBuffer: 4_000_000 })
      : readFileSync(options.file ?? join(options.source, preset.file));
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (preset.sha256 && preset.sha256 !== sha256) throw new Error(`Source checksum changed: ${preset.file}; review before importing`);
    return { ...convertMusicWorld(bytes, { name: preset.name, itemLookup, ownerUserID: options.owner }), bytes, source: { ...preset, sha256 } };
  });
  if (options.download && !options["dry-run"]) {
    mkdirSync(options.source, { recursive: true });
    for (const result of converted) writeFileSync(join(options.source, result.source.file), result.bytes, { mode: 0o600 });
  }
  const results = converted.map(({ world, report, source }) => {
    const installed = options["dry-run"] ? { name: world.name, status: "validated" } : installPlannerWorld(options.data, world);
    console.log(`${world.name}: ${installed.status}; ${report.bpm} BPM; ${report.blocks} music blocks (${report.racks} racks)`);
    return { ...installed, ...report, source };
  });
  if (!options["dry-run"]) {
    const directory = join(options.data, "music-import-reports");
    mkdirSync(directory, { recursive: true });
    const path = join(directory, `${Date.now()}-${randomUUID()}.json`);
    writeFileSync(path, `${JSON.stringify({ schema: 1, ownerUserID: options.owner, results }, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    console.log(`Import report: ${path}`);
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
