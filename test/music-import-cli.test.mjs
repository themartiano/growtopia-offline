import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const script = fileURLToPath(new URL("../tools/import-music-worlds.mjs", import.meta.url));
const presets = JSON.parse(readFileSync(new URL("../src/music-presets.json", import.meta.url)));
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "music-cli-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "song.gtmusic"), data = join(root, "data");
  writeFileSync(file, "%cernmusicsim;\nbpm=120\nPc-\n");
  const run = (...args) => spawnSync(process.execPath, [script, "--data-dir", data, ...args], { encoding: "utf8" });
  return { root, file, data, run };
}

test("music CLI dry-run is read-only and installation preserves an existing edited world", t => {
  const { file, data, run } = fixture(t);
  const args = ["--file", file, "--name", "CLIMUSIC", "--owner", "7"];
  let result = run(...args, "--dry-run");
  assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /validated/); assert.equal(existsSync(data), false);
  result = run(...args); assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /installed/);
  const path = join(data, "worlds/CLIMUSIC.json"), original = readFileSync(path, "utf8");
  assert.match(original, /"ownerUserID":7/); assert.match(original, /"accessIDs":\[-120\]/);
  writeFileSync(path, `${original}\n`);
  result = run(...args); assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /existing/);
  assert.equal(readFileSync(path, "utf8"), `${original}\n`);
});

test("music CLI rejects malformed options before writing", t => {
  const { file, data, run } = fixture(t);
  for (const args of [["--file", file], ["--name", "X"], ["--file", file, "--name", "X", "--owner", "0"], ["--file", file, "--name", "X", "--download"], ["--dry-run", "--dry-run"]]) {
    assert.equal(run(...args).status, 1); assert.equal(existsSync(data), false);
  }
});

test("a changed later preset checksum prevents publishing earlier worlds", {
  skip: !presets.every(p => existsSync(new URL(`../runtime/music-presets/${p.file}`, import.meta.url))),
}, t => {
  const { root, data, run } = fixture(t), source = join(root, "source");
  mkdirSync(source);
  for (const preset of presets) copyFileSync(new URL(`../runtime/music-presets/${preset.file}`, import.meta.url), join(source, preset.file));
  writeFileSync(join(source, presets[2].file), "changed");
  const result = run("--source-dir", source);
  assert.equal(result.status, 1); assert.match(result.stderr, /checksum changed/); assert.equal(existsSync(data), false);
});
