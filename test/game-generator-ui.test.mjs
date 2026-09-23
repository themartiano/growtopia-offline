import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { createWorldLockExtra } from '../src/tile-extra.mjs';
import { createGameGeneratorExtra, DEFAULT_GAME_RULES, GAME_GENERATOR_ID } from '../src/game-generator-extra.mjs';
import { sanitizeGameTileExtra } from '../src/game-tile-extra.mjs';
import { applyGameGeneratorDialog, applyGameTileDialog, buildGameGeneratorDialog, buildGameTileDialog } from '../src/game-generator-ui.mjs';

function fixture() {
  const world = LocalWorld.create('GAMEUI', 40, 24);
  Object.assign(world.tileAt(3, 3), { fg: 242, extra: createWorldLockExtra({ ownerUserID: 7 }) });
  Object.assign(world.tileAt(4, 3), { fg: GAME_GENERATOR_ID, extra: createGameGeneratorExtra() });
  Object.assign(world.tileAt(5, 3), { fg: 1618, extra: sanitizeGameTileExtra() });
  return world;
}

const fields = (overrides = {}) => ({ game_name: 'Capture', teams: '2', lives: '3', time_seconds: '120', goal_score: '10',
  min_team_size: '1', max_team_size: '0', player_hits: '4', block_hits: '5',
  points_kill: '2', points_lastStanding: '3', points_goal: '4', points_flag: '5', points_smash: '6', points_die: '-1',
  respawnOnScore: '1', resetOnScore: '0', ownerPlays: '1', lateJoins: '1', smashEnemyBlocks: '1', smashOwnBlocks: '0',
  buttonClicked: 'Start Game', ...overrides });

test('world owner can configure and start a persistent Game Generator; visitors get a read-only view', () => {
  const world = fixture();
  assert.match(buildGameGeneratorDialog(world, 4, 3, { playerUserID: 7 }), /Start Game/);
  assert.doesNotMatch(buildGameGeneratorDialog(world, 4, 3, { playerUserID: 8 }), /add_text_input/);
  const result = applyGameGeneratorDialog(world, 4, 3, fields(), { playerUserID: 7 });
  assert.equal(result.accepted, true); assert.equal(result.action, 'start');
  assert.equal(world.tileAt(4, 3).extra.name, 'Capture');
  assert.equal(world.tileAt(4, 3).extra.rules.blockHits, 5);
  assert.equal(world.tileAt(4, 3).extra.rules.points.die, -1);
  assert.equal(applyGameGeneratorDialog(world, 4, 3, fields(), { playerUserID: 8 }).reason, 'game-owner-required');
  assert.equal(applyGameGeneratorDialog(world, 4, 3, fields({ teams: '5' }), { playerUserID: 7 }).reason, 'invalid-game-rules');
  assert.notDeepEqual(world.tileAt(4, 3).extra.rules, DEFAULT_GAME_RULES);
});

test('world owner can assign team colors to game pieces with guarded input', () => {
  const world = fixture();
  assert.match(buildGameTileDialog(world, 5, 3, { playerUserID: 7 }), /Team/);
  assert.equal(buildGameTileDialog(world, 5, 3, { playerUserID: 8 }), null);
  assert.equal(applyGameTileDialog(world, 5, 3, { game_team: '2|' }, { playerUserID: 7 }).changed, true);
  assert.equal(world.tileAt(5, 3).extra.team, 2);
  assert.equal(applyGameTileDialog(world, 5, 3, { game_team: '9' }, { playerUserID: 7 }).reason, 'invalid-game-team');
});
