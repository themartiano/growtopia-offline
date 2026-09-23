import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/server.mjs', import.meta.url), 'utf8');

test('live server routes native game editors before generic interactive handling', () => {
  assert.match(source, /\.\.\.GAME_DIALOG_NAMES/);
  assert.match(source, /tile\.fg === GAME_GENERATOR_ID[\s\S]*?buildGameGeneratorDialog/);
  assert.match(source, /GAME_TILE_IDS\.has\(tile\.fg\)[\s\S]*?buildGameTileDialog/);
  assert.match(source, /GAME_DIALOG_NAMES\.has\(fields\.dialog_name\)[\s\S]*?handleGameDialog/);
});

test('live match paths persist transitions before block, flag, goal and deadline publication', () => {
  assert.match(source, /function publishGameTransition[\s\S]*?saveGameTransition\(result\)[\s\S]*?sendTileUpdate/);
  assert.match(source, /punchGameBlock\(world, activeGame[\s\S]*?publishGameTransition\(session, result\)/);
  assert.match(source, /takeGameFlag\(world, state[\s\S]*?enterGameGoal\(world, state[\s\S]*?publishGameTransition\(session, result\)/);
  assert.match(source, /advanceGameWorld\(world, state, nowMs\)[\s\S]*?publishGameTransition\(actor, advanced\)/);
  assert.match(source, /sendPacketToWorld\(world\.name, TankPacket\.from\(\{ type: 8[\s\S]*?publishGameTransition\(session, result\)/);
});
