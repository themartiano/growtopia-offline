import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalWorld, LocalSandboxStore } from '../src/local-sandbox.mjs';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { sanitizeGameTileExtra } from '../src/game-tile-extra.mjs';
import { startGameWorld, punchGameBlock, takeGameFlag, stopGameWorld } from '../src/game-world.mjs';
import { recoverGameWorldJSON } from '../src/game-recovery.mjs';
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat', import.meta.url))).items);
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'growtopia-game-recovery-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const reopen = () => new LocalSandboxStore(directory, { itemLookup }), store = reopen();
  const world = LocalWorld.create('MATCH', 40, 24, { itemLookup });
  for (const [x, fg] of [[3, 1618], [4, 1622], [8, 5992]]) Object.assign(world.tileAt(x, 2), { fg, bg: 14, flags: 1024, extra: sanitizeGameTileExtra({ team: 1 }) });
  store.saveWorld(world);
  store.saveWorld(LocalWorld.create('OTHER', 40, 24, { itemLookup }));
  store.savePlayerState(new Map([[2, 20]]), {}, {}, null, { displayName: 'Player' }, 1234, 0);
  const rules = { teams: 2, lives: 3, timeSeconds: 60, goalScore: 0, minTeamSize: 1, maxTeamSize: 0, playerHits: 3, blockHits: 1,
    points: { kill: 5, lastStanding: 50, goal: 2, flag: 10, smash: 1, die: -2 }, respawnOnScore: false, resetOnScore: false,
    ownerPlays: true, lateJoins: false, smashEnemyBlocks: true, smashOwnBlocks: false };
  let transition = startGameWorld(world, rules, [{ userID: 1, staged: false }, { userID: 2, staged: false }], 1, 1000);
  transition = punchGameBlock(transition.world, transition.state, 1, 3, 2, 1001);
  transition = takeGameFlag(transition.world, transition.state, 1, 84, 4, 2, 1002);
  assert.equal(transition.accepted, true);
  return { store, world, transition, reopen, path: store.worldPath('MATCH') };
}
test('atomic match saves retain markers on ordinary loads; startup restores only game foregrounds', t => {
  const { store, world, transition, reopen, path } = fixture(t);
  const before = structuredClone(transition), original = world.toJSON();
  const other = readFileSync(store.worldPath('OTHER')), player = readFileSync(store.playerPath('player.json'));
  const saved = store.saveGameTransition(transition);
  assert.deepEqual(transition, before);
  assert.equal(saved.world, world);
  assert.equal(world.tileAt(3, 2).fg, 1620);
  assert.equal(world.tileAt(4, 2).fg, 1624);
  assert.ok(reopen().loadWorld('MATCH').gameRecovery);
  const disk = JSON.parse(readFileSync(path));
  assert.equal(Object.hasOwn(disk, 'match'), false);
  store.saveGameTransition(saved); // Re-saving a LocalWorld result remains supported.
  assert.deepEqual(JSON.parse(readFileSync(path)), disk);
  assert.deepEqual(reopen().recoverInterruptedGames().recoveredWorldNames, ['MATCH']);
  assert.deepEqual(JSON.parse(readFileSync(path)), original);
  const recoveredBytes = readFileSync(path);
  assert.deepEqual(reopen().recoverInterruptedGames().recoveredWorldNames, []);
  assert.deepEqual(readFileSync(path), recoveredBytes);
  assert.deepEqual(readFileSync(store.worldPath('OTHER')), other);
  assert.deepEqual(readFileSync(store.playerPath('player.json')), player);
});
test('completed matches restore tiles and remove the recovery record in the same save', t => {
  const { store, transition, path, reopen } = fixture(t);
  const saved = store.saveGameTransition(transition);
  const stopped = stopGameWorld(saved.world, saved.state);
  store.saveGameTransition(stopped);
  const disk = JSON.parse(readFileSync(path));
  assert.equal(Object.hasOwn(disk, 'gameRecovery'), false);
  assert.equal(disk.tiles[83].fg, 1618);
  assert.equal(disk.tiles[84].fg, 1622);
  assert.deepEqual(reopen().recoverInterruptedGames().recoveredWorldNames, []);
  const invalid = structuredClone(transition); invalid.state.match.status = 'finished';
  assert.throws(() => store.saveGameTransition(invalid), /Finished game/);
});
test('failed atomic match save changes neither live world nor disk and can retry', t => {
  const { store, world, transition, path } = fixture(t);
  const before = world.toJSON(), disk = readFileSync(path), input = structuredClone(transition);
  mkdirSync(path + '.tmp');
  assert.throws(() => store.saveGameTransition(transition), /EISDIR/);
  assert.deepEqual(world.toJSON(), before); assert.deepEqual(readFileSync(path), disk); assert.deepEqual(transition, input);
  rmSync(path + '.tmp', { recursive: true }); store.saveGameTransition(transition);
  assert.equal(world.tileAt(3, 2).fg, 1620);
});
test('interrupted recovery is retryable and cannot run against loaded active worlds', t => {
  const { store, transition, path, reopen } = fixture(t); store.saveGameTransition(transition);
  assert.throws(() => store.recoverInterruptedGames(), /before loading worlds/);
  const before = readFileSync(path); mkdirSync(path + '.tmp');
  assert.throws(() => reopen().recoverInterruptedGames(), /EISDIR/); assert.deepEqual(readFileSync(path), before);
  rmSync(path + '.tmp', { recursive: true });
  assert.deepEqual(reopen().recoverInterruptedGames().recoveredWorldNames, ['MATCH']);
});
test('malformed or conflicting recovery records fail before any world is rewritten', t => {
  const { store, transition, path, reopen } = fixture(t); store.saveGameTransition(transition);
  const before = readFileSync(path), valid = JSON.parse(before);
  for (const corrupt of [
    v => { v.gameRecovery = null; },
    v => { v.gameRecovery.worldName = 'OTHER'; },
    v => { v.gameRecovery.unknown = 1; },
    v => { v.gameRecovery.originals.push(v.gameRecovery.originals[0]); },
    v => { v.gameRecovery.originals[0].fg = 2; },
    v => { v.gameRecovery.originals.shift(); },
    v => { v.tiles[83].fg = 1624; },
    v => { v.tiles[83].extra.team = 0; },
  ]) {
    const value = structuredClone(valid); corrupt(value);
    assert.throws(() => recoverGameWorldJSON(value), /Invalid game recovery/);
    assert.throws(() => LocalWorld.fromJSON(value, { itemLookup }), /Invalid game recovery/);
  }
  const bad = structuredClone(valid); bad.name = 'ZZBAD'; bad.gameRecovery.worldName = 'ZZBAD'; bad.gameRecovery.originals[0].fg = 2;
  writeFileSync(store.worldPath('ZZBAD'), JSON.stringify(bad));
  assert.throws(() => reopen().recoverInterruptedGames(), /Invalid game recovery/);
  assert.deepEqual(readFileSync(path), before);
});
test('pending world/player journal rolls forward before game cleanup without undoing player credits', t => {
  const { store, transition, path, reopen } = fixture(t); const saved = store.saveGameTransition(transition);
  const afterPlayer = { ...store.loadPlayerState(), gems: 2000 };
  const blocked = store.playerPath('player.json') + '.tmp'; mkdirSync(blocked);
  assert.throws(() => store.saveWorldAndPlayerState(saved.world, afterPlayer), /EISDIR/);
  const restarted = reopen(); assert.throws(() => restarted.recoverInterruptedGames(), /transaction recovery/);
  rmSync(blocked, { recursive: true }); assert.equal(restarted.recoverPendingTransaction().recovered, true);
  assert.deepEqual(restarted.recoverInterruptedGames().recoveredWorldNames, ['MATCH']);
  assert.equal(restarted.loadPlayerState().gems, 2000);
  assert.equal(JSON.parse(readFileSync(path)).tiles[83].fg, 1618);
});
test('partial multi-world recovery retries remaining worlds and preserves unrelated raw save fields', t => {
  const { store, transition, path, reopen } = fixture(t); store.saveGameTransition(transition);
  const value = JSON.parse(readFileSync(path)); value.extensionMetadata = { label: 'preserve' };
  value.tiles[83].unrelatedMetadata = 42;
  writeFileSync(path, JSON.stringify(value));
  const second = structuredClone(value); second.name = 'ZZSECOND'; second.gameRecovery.worldName = 'ZZSECOND';
  const secondPath = store.worldPath('ZZSECOND'); writeFileSync(secondPath, JSON.stringify(second));
  mkdirSync(secondPath + '.tmp');
  assert.throws(() => reopen().recoverInterruptedGames(), /EISDIR/);
  const first = JSON.parse(readFileSync(path));
  assert.deepEqual(first, recoverGameWorldJSON(value).world);
  assert.deepEqual(JSON.parse(readFileSync(secondPath)), second);
  const firstBytes = readFileSync(path);
  rmSync(secondPath + '.tmp', { recursive: true });
  assert.deepEqual(reopen().recoverInterruptedGames().recoveredWorldNames, ['ZZSECOND']);
  assert.deepEqual(readFileSync(path), firstBytes);
  assert.deepEqual(JSON.parse(readFileSync(secondPath)), recoverGameWorldJSON(second).world);
});
