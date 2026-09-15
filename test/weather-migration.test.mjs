import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { LocalSandboxStore, LocalWorld } from '../src/local-sandbox.mjs';
import { DEFAULT_WEATHER_ID, parseWeatherArgument, toggleWeatherMachine, weatherIDForMachine } from '../src/weather.mjs';
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, value) => writeFileSync(path, JSON.stringify(value));
function oldWorld(sunny, schema = 4) {
  const world = LocalWorld.create('LEGACYWEATHER', 20, 20);
  if (sunny) {
    Object.assign(world.tileAt(2, 2), { fg: 932, bg: 0, parent: 0, flags: 0x40 });
    world.weatherSourceIndex = 42;
  }
  const value = world.toJSON(); value.weatherID = sunny ? 0 : 41; value.schema = schema;
  if (schema < 4) { delete value.droppedObjects; delete value.lastDroppedObjectUID; }
  return value;
}
test('client enum default 0, Sunny 4, and legacy clear shortcut remain distinct', () => {
  assert.equal(DEFAULT_WEATHER_ID, 0); assert.equal(weatherIDForMachine(932), 4);
  for (const value of ['0', 'clear', 'default', 'reset', '41']) assert.deepEqual(parseWeatherArgument(value), { accepted: true, weatherID: 0 });
  for (const value of ['4', 'sunny']) assert.deepEqual(parseWeatherArgument(value), { accepted: true, weatherID: 4 });
  const world = LocalWorld.create('SUNNY'); Object.assign(world.tileAt(2, 2), { fg: 932 });
  assert.equal(world.weatherID, 0);
  assert.equal(toggleWeatherMachine(world, 2, 2).reason, 'weather-enabled');
  assert.equal(world.weatherID, 4); assert.equal(world.tileAt(2, 2).flags & 0x40, 0x40);
  assert.equal(toggleWeatherMachine(world, 2, 2).reason, 'weather-disabled');
  assert.equal(world.weatherID, 0); assert.equal(world.weatherSourceIndex, null);
});
test('old default and active Sunny saves migrate once with exact original backups', () => {
  for (const schema of [3, 4]) for (const sunny of [false, true]) {
    const directory = mkdtempSync(join(tmpdir(), 'growtopia-weather-migrate-'));
    try {
      const store = new LocalSandboxStore(directory), raw = oldWorld(sunny, schema), path = store.worldPath(raw.name);
      write(path, raw);
      const restored = store.loadWorld(raw.name);
      assert.equal(restored.weatherID, sunny ? 4 : 0);
      assert.equal(restored.weatherSourceIndex, sunny ? 42 : null);
      assert.deepEqual(read(`${path}.pre-weather-ids.json`), raw);
      assert.equal(read(path).weatherID, sunny ? 4 : 0);
      assert.equal(new LocalSandboxStore(directory).loadWorld(raw.name).weatherID, sunny ? 4 : 0);
      assert.deepEqual(read(`${path}.pre-weather-ids.json`), raw);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
test('legacy weather journals recover all crash phases without duplicating balances', () => {
  for (const schema of [3, 4]) for (const sunny of [false, true]) for (const phase of ['journal', 'world', 'player']) {
    const directory = mkdtempSync(join(tmpdir(), 'growtopia-weather-recover-'));
    try {
      const store = new LocalSandboxStore(directory), raw = oldWorld(sunny, schema), path = store.worldPath(raw.name);
      const before = LocalWorld.create(raw.name, 20, 20).toJSON(); write(path, before);
      store.savePlayerState(new Map([[2, 17], [932, 1]]));
      const playerPath = join(directory, 'player.json'), player = read(playerPath);
      player.inventory = [[2, 16], [932, 2]]; player.gems = 123;
      const journal = { schema: 1, transactionID: '12345678-1234-4123-8123-123456789abc', world: { name: raw.name, value: raw }, player };
      write(store.transactionJournalPath(), journal);
      if (phase !== 'journal') write(path, raw);
      if (phase === 'player') write(playerPath, player);
      const recovery = new LocalSandboxStore(directory);
      assert.equal(recovery.recoverPendingTransaction().recovered, true);
      assert.equal(read(path).weatherID, sunny ? 4 : 0);
      assert.equal(read(path).weatherSourceIndex, sunny ? 42 : null);
      assert.deepEqual(read(playerPath), player);
      assert.equal(recovery.recoverPendingTransaction().recovered, false);
      assert.deepEqual(read(playerPath), player);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
test('weather migration does not permit malformed pending world or player state', () => {
  for (const corrupt of [j => { j.world.value.tiles[0].parent = -1; }, j => { j.world.value.unexpected = true; }, j => { j.player.gems = -1; }]) {
    const directory = mkdtempSync(join(tmpdir(), 'growtopia-weather-invalid-'));
    try {
      const store = new LocalSandboxStore(directory), raw = oldWorld(false), path = store.worldPath(raw.name);
      write(path, raw); store.savePlayerState(new Map([[2, 17]]));
      const playerPath = join(directory, 'player.json'), player = read(playerPath);
      const journal = { schema: 1, transactionID: '12345678-1234-4123-8123-123456789abc', world: { name: raw.name, value: raw }, player: structuredClone(player) };
      corrupt(journal); write(store.transactionJournalPath(), journal);
      const beforeWorld = readFileSync(path, 'utf8'), beforePlayer = readFileSync(playerPath, 'utf8');
      assert.throws(() => new LocalSandboxStore(directory).recoverPendingTransaction());
      assert.equal(readFileSync(path, 'utf8'), beforeWorld); assert.equal(readFileSync(playerPath, 'utf8'), beforePlayer);
      assert.equal(existsSync(store.transactionJournalPath()), true);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
