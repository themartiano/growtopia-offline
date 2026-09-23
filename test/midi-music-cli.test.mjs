import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { writeMidi } from "midi-file";
import { convertMusicWorld } from "../src/music-world-import.mjs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";

const script = fileURLToPath(new URL("../tools/convert-midi-music.mjs", import.meta.url));
const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "midi-cli-")); t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "input.mid"), out = join(root, "output"), data = join(root, "data");
  writeFileSync(file, Buffer.from(writeMidi({ header: { format: 0, ticksPerBeat: 480 }, tracks: [[
    { deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 60, velocity: 127 },
    { deltaTime: 480, type: "noteOff", channel: 0, noteNumber: 60, velocity: 0 },
    { deltaTime: 0, type: "noteOn", channel: 0, noteNumber: 64, velocity: 100 },
    { deltaTime: 480, type: "noteOff", channel: 0, noteNumber: 64, velocity: 0 },
    { deltaTime: 0, type: "endOfTrack" },
  ]] })));
  const run = (...args) => spawnSync(process.execPath, [script, "--file", file, "--name", "MIDITEST", "--out-dir", out, "--data-dir", data, ...args], { encoding: "utf8" });
  return { root, file, out, data, run };
}

test("inspect and ranged dry-run create no files; timestamp selection affects output notes", t => {
  const { root, out, data, run } = fixture(t);
  const inspect = run("--inspect"); assert.equal(inspect.status, 0, inspect.stderr);
  assert.equal(JSON.parse(inspect.stdout).parts[0].notes, 2);
  const result = run("--start", "00:00.5", "--end", "00:01", "--dry-run");
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.selectedNotes, 1); assert.equal(report.columns, 4);
  assert.equal(existsSync(out), false); assert.equal(existsSync(data), false);
  assert.deepEqual(readdirSync(root), ["input.mid"]);
  const lead = run("--lead-channel", "1", "--backing-percent", "20", "--dry-run");
  assert.equal(lead.status,0,lead.stderr);assert.equal(JSON.parse(lead.stdout).sheetNotes,2);
});

test("CLI exports reusable GMSF plus equivalent world saves and report, optionally installs without replacing", t => {
  const { out, data, run } = fixture(t);
  let result = run("--owner", "7", "--install"); assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(out).sort(), ["MIDITEST.GMSF", "MIDITEST.world.json", "report.json"]);
  const saved = JSON.parse(readFileSync(join(out, "MIDITEST.world.json")));
  const rebuilt = convertMusicWorld(readFileSync(join(out, "MIDITEST.GMSF")), { name: "MIDITEST", itemLookup: lookup, ownerUserID: 7 }).world;
  assert.deepEqual(saved, rebuilt.toJSON());
  const path = join(data, "worlds/MIDITEST.json"), original = readFileSync(path, "utf8");
  writeFileSync(path, `${original}\n`);
  rmSync(out, { recursive: true });
  result = run("--owner", "7", "--install"); assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).installation[0].status, "existing");
  assert.equal(readFileSync(path, "utf8"), `${original}\n`);
  result = run(); assert.equal(result.status, 1); assert.match(result.stderr, /already exists/);
  assert.equal(readFileSync(path, "utf8"), `${original}\n`);
});

test("CLI malformed ranges, unknown options and missing owner fail without output", t => {
  const { out, data, run } = fixture(t);
  for (const args of [["--start", "0:99"], ["--start", "00:02", "--end", "00:01"], ["--end", "1", "--duration", "1"],
    ["--install"], ["--wat"], ["--tracks", "1,"], ["--channels", "17"], ["--bpm", "120", "--bpm", "100"], ["--owner", "0"]]) {
    const result = run(...args); assert.equal(result.status, 1, `${args}: ${result.stderr}`);
    assert.equal(existsSync(out), false); assert.equal(existsSync(data), false);
  }
});
