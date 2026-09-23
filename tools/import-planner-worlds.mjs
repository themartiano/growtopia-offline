import { readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { decodeItemCatalog, buildItemLookup } from "../src/item-catalog.mjs";
import { convertPlannerWorld } from "../src/planner-world-import.mjs";
import { installPlannerWorld } from "../src/planner-world-install.mjs";
import { normalizeWorldName } from "../src/local-sandbox.mjs";
import { PRESET_IMPORT_OWNER_USER_ID } from "../src/preset-worlds.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const options = { source: join(root, "runtime/planner-presets"), data: join(root, "data"), catalogue: join(root, "runtime/items-v5.33-osx.dat"), owner: PRESET_IMPORT_OWNER_USER_ID };
const usage = "Usage: npm run worlds:import -- [--download | --file LAYOUT.gtworld --name WORLD] [--dry-run] [--source-dir DIR] [--data-dir DIR] [--catalogue FILE] [--owner ID]";
try {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--help") { console.log(usage); process.exit(0); }
    if (arg === "--download" || arg === "--dry-run") { options[arg.slice(2)] = true; continue; }
    const key = { "--source-dir": "source", "--data-dir": "data", "--catalogue": "catalogue", "--owner": "owner", "--file": "file", "--name": "name" }[arg];
    if (!key || !args[i + 1] || args[i + 1].startsWith("--")) throw new Error(usage);
    const value = args[++i]; options[key] = key === "owner" ? Number(value) : key === "name" ? value : resolve(value);
  }
  if (Boolean(options.file) !== Boolean(options.name)) throw new Error("--file and --name must be supplied together");
  if (options.file && (options.download || args.includes("--source-dir"))) throw new Error("--file cannot be combined with --download or --source-dir");
  if (options.name && !normalizeWorldName(options.name)) throw new Error("World name must contain 1–24 letters or numbers");
  const presets = options.file ? [{ name: normalizeWorldName(options.name), file: options.file, format: "cernworldplanner" }]
    : JSON.parse(readFileSync(new URL("../src/planner-presets.json", import.meta.url)));
  const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(options.catalogue)).items);
  const converted = [];
  // Validate every file, item and save round trip before publishing any worlds.
  for (const preset of presets) {
    let bytes;
    if (options.download) {
      bytes = execFileSync("curl", ["--fail", "--silent", "--show-error", "--location", "--max-time", "30", preset.url], { maxBuffer: 4_000_000 });
    } else bytes = readFileSync(options.file ?? join(options.source, preset.file));
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (preset.sha256 && sha256 !== preset.sha256) throw new Error(`Source checksum changed: ${preset.file}; review before importing`);
    const result = convertPlannerWorld(bytes.toString("utf8"), { name: preset.name, itemLookup, ownerUserID: options.owner });
    converted.push({ ...result, preset: { ...preset, sha256 }, bytes });
  }
  if (options.download && !options["dry-run"]) {
    mkdirSync(options.source, { recursive: true });
    for (const { preset, bytes } of converted) writeFileSync(join(options.source, preset.file), bytes, { mode: 0o600 });
  }
  const results = [];
  for (const { world, report, preset } of converted) {
    const installed = options["dry-run"] ? { name: world.name, status: "validated" } : installPlannerWorld(options.data, world);
    results.push({ ...installed, source: preset, ...report });
    console.log(`${world.name}: ${installed.status}; ${world.width}x${world.height}; ${report.substitutions.length} substitutions; ${report.finishConflicts.length} layer finish conflicts${report.weatherFallback ? "; weather fallback" : ""}`);
  }
  if (!options["dry-run"]) {
    const directory = join(options.data, "planner-import-reports");
    mkdirSync(directory, { recursive: true });
    const path = join(directory, `${Date.now()}-${randomUUID()}.json`), temporary = `${path}.tmp`;
    writeFileSync(temporary, `${JSON.stringify({ schema: 1, ownerUserID: options.owner, results }, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, path);
    console.log(`Import report: ${path}`);
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
