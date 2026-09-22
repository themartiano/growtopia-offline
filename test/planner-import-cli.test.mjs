import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const script = fileURLToPath(new URL('../tools/import-planner-worlds.mjs', import.meta.url));
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'growtopia-layout-cli-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, 'my exported layout.gtworld'), data = join(root, 'saves');
  const source = '%cernworldplanner;\nweather=sunny\n' + ['fg', 'bg', 'water', 'glue'].map(layer => layer + '=' +
    Array.from({ length: 10 }, (_, y) => Array.from({ length: 10 }, (_, x) => layer === 'fg' ? ({23:'Main Door',42:'World Lock',43:'Game Block'}[y*10+x] ?? '') : '').join(',')).join('\n')).join('\n');
  writeFileSync(path, source);
  const run = (...args) => spawnSync(process.execPath, [script, '--data-dir', data, ...args], { encoding: 'utf8' });
  return { path, data, source, run };
}
test('exported layout CLI creates a world and provenance report without altering source or existing saves', t => {
  const { path, data, source, run } = fixture(t);
  let result = run('--file', path, '--name', 'MyWorld', '--owner', '7');
  assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /MYWORLD: installed/);
  const worldPath = join(data, 'worlds', 'MYWORLD.json'), bytes = readFileSync(worldPath), world = JSON.parse(bytes);
  assert.equal(world.tiles[42].extra.ownerUserID, 7); assert.equal(world.tiles[43].fg, 324);
  const reportPath = join(data, 'planner-import-reports');
  const report = JSON.parse(readFileSync(join(reportPath, readdirSync(reportPath)[0])));
  assert.equal(report.results[0].source.sha256, createHash('sha256').update(source).digest('hex'));
  assert.equal(report.results[0].source.file, path);
  assert.equal(report.results[0].substitutions[0].originalID, 1618);
  assert.equal(readFileSync(path, 'utf8'), source);
  result = run('--file', path, '--name', 'MYWORLD', '--owner', '9');
  assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /MYWORLD: existing/);
  assert.deepEqual(readFileSync(worldPath), bytes);
});
test('layout dry-run validates without creating saves, reports or source caches', t => {
  const { path, data, run } = fixture(t);
  const result = run('--file', path, '--name', 'PREVIEW', '--dry-run');
  assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /PREVIEW: validated/);
  assert.equal(existsSync(data), false);
});
test('ambiguous or invalid layout arguments fail without writes', t => {
  const { path, data, run } = fixture(t);
  for (const args of [ ['--file', path], ['--name', 'ONLYNAME'], ['--file', path, '--name', '../BAD'],
    ['--file', path, '--name', 'VALID', '--download'], ['--file', path, '--name', 'VALID', '--source-dir', '/tmp'],
    ['--file', path, '--name', 'VALID', '--owner', '0'] ]) {
    const result = run(...args); assert.equal(result.status, 1, JSON.stringify(args));
    assert.equal(existsSync(data), false);
  }
});
test('malformed exported data is rejected without publishing a world', t => {
  const { path, data, run } = fixture(t); writeFileSync(path, 'not a planner export');
  const result = run('--file', path, '--name', 'BAD');
  assert.equal(result.status, 1); assert.match(result.stderr, /Invalid Cernodile planner file/);
  assert.equal(existsSync(data), false);
});
