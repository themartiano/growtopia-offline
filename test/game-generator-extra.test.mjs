import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld } from '../src/sandbox-protocol.mjs';
import { DEFAULT_GAME_RULES, GAME_GENERATOR_ID, sanitizeGameGeneratorExtra } from '../src/game-generator-extra.mjs';

const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat', import.meta.url))).items);

test('Game Generator uses exact discriminator 17 while preserving local rules across saves', () => {
  const world = LocalWorld.create('GAMESETUP', 40, 24, { itemLookup });
  const tile = world.tileAt(3, 3);
  const placed = applyBasicTileAction(tile, itemLookup.byID.get(GAME_GENERATOR_ID), { world });
  assert.equal(placed.reason, 'game-generator');
  assert.deepEqual(tile.extra.rules, DEFAULT_GAME_RULES);
  tile.extra = sanitizeGameGeneratorExtra({ name: ' Capture |\nFlag ', rules: { ...DEFAULT_GAME_RULES, teams: 4, blockHits: 7 } });
  assert.equal(world.serializeTile(3, 3).toString('hex'), '7c0600000000010011');
  const copy = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  assert.equal(copy.tileAt(3, 3).extra.name, 'Capture Flag');
  assert.equal(copy.tileAt(3, 3).extra.rules.teams, 4);
  assert.equal(copy.tileAt(3, 3).extra.rules.blockHits, 7);
  assert.deepEqual(copy.serializeTile(3, 3), world.serializeTile(3, 3));
});

test('all ordinary game pieces place as exact discriminator 16 team-grey records', () => {
  const world = LocalWorld.create('GAMEPIECES', 40, 24, { itemLookup });
  for (const [offset, id] of [1616, 1618, 1622, 1656, 1658, 5992, 5998].entries()) {
    const tile = world.tileAt(3 + offset, 3);
    const placed = applyBasicTileAction(tile, itemLookup.byID.get(id), { world });
    assert.equal(placed.reason, 'game-tile');
    assert.equal(tile.extra.team, 4);
    assert.equal(world.serializeTile(3 + offset, 3).subarray(-2).toString('hex'), '1004');
  }
  const before = structuredClone(world.toJSON());
  sanitizeBasicWorld(world, itemLookup);
  assert.deepEqual(world.toJSON(), before);
});
