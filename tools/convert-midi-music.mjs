import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { parseMIDISequence, convertMIDIMusic, midiInstrument } from "../src/midi-music-import.mjs";
import { convertMusicWorld } from "../src/music-world-import.mjs";
import { installPlannerWorld } from "../src/planner-world-install.mjs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { normalizeWorldName } from "../src/local-sandbox.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const usage = `Usage:
  npm run music:midi -- --file song.mid --inspect
  npm run music:midi -- --file song.mid --name MYSONG [--start 00:30 --end 01:05] [--split] [--dry-run]
Options:
  --out-dir DIR           New output directory (default runtime/midi-converted/NAME)
  --install --owner ID    Also install generated worlds, never replacing existing saves
  --data-dir DIR          Installation directory (default data)
  --catalogue FILE        Item catalogue (default runtime/items-v5.33-osx.dat)
  --start SECONDS|MM:SS   Inclusive source start; default 0
  --end SECONDS|MM:SS     Exclusive source end (or use --duration)
  --duration SECONDS     Excerpt length; mutually exclusive with --end
  --bpm 20..200           Fixed output grid tempo; source timing is preserved, then quantized
  --tracks 1,2            Select zero-based track indexes from --inspect
  --channels 1,4          Select one-based MIDI channels; channel 10 percussion is omitted
  --lead-channel 1..16    Render this melody as piano sheet music with quieter backing
  --backing-percent 0..100  Accompaniment scale with --lead-channel; default 25
  --transpose SEMITONES  Global transposition before octave fitting; default 0
  --base-midi NOTE        Low C reference, multiple of 12; default 60 (C4)
  --pitch-policy fold|reject  Octave-fit parts and report outliers, or fail outside range
  --instrument P|B|G|E|S|F|T|V|L  Override automatic instrument mapping
  --source-url URL        Optional provenance recorded in report`;

function time(value) {
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (/^\d+:[0-5]\d(?:\.\d+)?$/.test(value)) {
    const [minutes, seconds] = value.split(":").map(Number); return minutes * 60 + seconds;
  }
  throw new Error(`Invalid time ${value}; use seconds or MM:SS`);
}

try {
  const args = process.argv.slice(2), flags = {}, options = {}, seen = new Set();
  const booleans = new Set(["inspect", "split", "dry-run", "install"]);
  const paths = new Set(["file", "out-dir", "data-dir", "catalogue"]);
  const numeric = new Map([["bpm", "bpm"], ["transpose", "transpose"], ["base-midi", "baseMidi"], ["lead-channel", "leadChannel"], ["backing-percent", "backingPercent"]]);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--help") { console.log(usage); process.exit(0); }
    if (!arg.startsWith("--") || seen.has(arg)) throw new Error(`Unknown or repeated option ${arg}`);
    seen.add(arg); const key = arg.slice(2);
    if (booleans.has(key)) { flags[key] = true; if (key === "split") options.split = true; continue; }
    const value = args[++i];
    if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for ${arg}`);
    if (paths.has(key)) flags[key] = resolve(value);
    else if (numeric.has(key)) options[numeric.get(key)] = Number(value);
    else if (["start", "end", "duration"].includes(key)) options[key] = time(value);
    else if (["tracks", "channels"].includes(key)) {
      if (!/^\d+(,\d+)*$/.test(value)) throw new Error(`Invalid ${arg}`);
      options[key] = value.split(",").map(Number);
    } else if (key === "pitch-policy") options.pitchPolicy = value;
    else if (key === "instrument") options.instrument = value;
    else if (["name", "owner", "source-url"].includes(key)) flags[key] = value;
    else throw new Error(`Unknown option ${arg}`);
  }
  if (!flags.file) throw new Error(usage);
  const bytes = readFileSync(flags.file), sha256 = createHash("sha256").update(bytes).digest("hex");
  if (flags.inspect) {
    if (flags.install) throw new Error("--inspect cannot install worlds");
    const midi = parseMIDISequence(bytes), channels = new Map();
    for (const note of midi.notes) {
      const key = `${note.track}:${note.channel + 1}:${note.program}`;
      if (!channels.has(key)) channels.set(key, { track: note.track, channel: note.channel + 1, program: note.program,
        instrument: note.channel === 9 ? "percussion (omitted)" : midiInstrument(note.program), notes: 0, minPitch: 127, maxPitch: 0 });
      const row = channels.get(key); row.notes++; row.minPitch = Math.min(row.minPitch, note.midi); row.maxPitch = Math.max(row.maxPitch, note.midi);
    }
    console.log(JSON.stringify({ file: basename(flags.file), sha256, format: midi.format, ppqn: midi.ppqn,
      durationSeconds: midi.durationSeconds, tracks: midi.tracks, tempos: midi.tempos, parts: [...channels.values()] }, null, 2));
    process.exit(0);
  }
  const name = normalizeWorldName(flags.name ?? "");
  if (!name || name.length > 21) throw new Error("--name requires 1–21 letters/digits (room for split-part suffixes)");
  if (flags.install && flags.owner === undefined) throw new Error("--install requires an explicit --owner local user ID");
  const ownerUserID = Number(flags.owner ?? 1);
  const { songs, report } = convertMIDIMusic(bytes, options);
  const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(flags.catalogue ?? join(root, "runtime/items-v5.33-osx.dat"))).items);
  const results = songs.map((song, index) => {
    const worldName = songs.length === 1 ? name : `${name}${String(index + 1).padStart(2, "0")}`;
    return { ...song, ...convertMusicWorld(song.gmsf, { name: worldName, itemLookup, ownerUserID }) };
  });
  const directory = flags["out-dir"] ?? join(root, "runtime/midi-converted", name);
  if (!flags["dry-run"] && existsSync(directory)) throw new Error(`Output directory already exists: ${directory}; choose another --out-dir`);
  const summary = { ...report, source: { file: basename(flags.file), sha256, ...(flags["source-url"] ? { url: flags["source-url"] } : {}) },
    options, ownerUserID, outputs: results.map(r => ({ name: r.world.name, gmsf: `${r.world.name}.GMSF`, world: `${r.world.name}.world.json`,
      columns: r.columns, startSeconds: r.startSeconds, endSeconds: r.endSeconds, racks: r.report.racks })) };
  if (!flags["dry-run"]) {
    // Conversion and serialization of every part complete before publication.
    // mkdir without recursive on the final path reserves a new output directory.
    mkdirSync(resolve(directory, ".."), { recursive: true }); mkdirSync(directory);
    for (const result of results) {
      writeFileSync(join(directory, `${result.world.name}.GMSF`), result.gmsf, { flag: "wx", mode: 0o600 });
      writeFileSync(join(directory, `${result.world.name}.world.json`), `${JSON.stringify(result.world.toJSON())}\n`, { flag: "wx", mode: 0o600 });
    }
    if (flags.install) summary.installation = results.map(r => installPlannerWorld(flags["data-dir"] ?? join(root, "data"), r.world));
    writeFileSync(join(directory, "report.json"), `${JSON.stringify(summary, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  }
  console.log(JSON.stringify(summary, null, 2));
  if (!flags["dry-run"]) console.error(`Exported ${results.length} arrangement(s) and world save(s) to ${directory}`);
} catch (error) { console.error(error.message); process.exitCode = 1; }
