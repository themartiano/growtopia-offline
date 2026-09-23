import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { parseMIDISequence } from "../src/midi-music-import.mjs";
import { theoryTabToMIDI } from "../src/theorytab-midi.mjs";

const manifest = JSON.parse(readFileSync(new URL("../src/midi-test-sources.json", import.meta.url)));
try {
  const files = manifest.map(source => {
    const downloaded = execFileSync("curl", ["--fail", "--silent", "--show-error", "--location", "--max-time", "30", source.url], { maxBuffer: 4_000_000 });
    const hash = bytes => createHash("sha256").update(bytes).digest("hex");
    if (hash(downloaded) !== (source.sourceSha256 ?? source.sha256)) throw new Error(`Changed source checksum: ${source.file}`);
    const bytes = source.format === "theorytab" ? theoryTabToMIDI(downloaded) : downloaded;
    if (hash(bytes) !== source.sha256) throw new Error(`Changed MIDI checksum: ${source.file}`);
    parseMIDISequence(bytes);
    return { source, bytes };
  });
  mkdirSync(new URL("../runtime/midi-sources/", import.meta.url), { recursive: true });
  for (const { source, bytes } of files) {
    writeFileSync(new URL(`../runtime/midi-sources/${source.file}`, import.meta.url), bytes, { mode: 0o600 });
    console.log(`${source.file}: validated and cached`);
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
