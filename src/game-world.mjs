import { isDeepStrictEqual } from 'node:util';
import { GAME_TILE_IDS, GAME_TEMPORARY_TILE_IDS, sanitizeGameTileExtra } from './game-tile-extra.mjs';
import { createGameMatch, advanceGameMatch, scoreGameEvents, gamePlayerDeath, gameBlockPunchRule } from './game-rules.mjs';

const BROKEN = new Map([[1618, 1620], [1622, 1624], [5992, 5994]]);
const FLAGS = new Set([1622, 5992]);
const GOALS = new Set([1658, 5998]);
const worldJSON = world => structuredClone(typeof world.toJSON === 'function' ? world.toJSON() : world);
const activePlayer = (state, userID) => state.match.players.find(p => p.userID === userID && (p.lives === null || p.lives > 0));
const denied = reason => ({ accepted: false, changed: false, reason });
const validPosition = (world, x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < world.width && y < world.height;

export function startGameWorld(world, rules, candidates, ownerUserID, nowMs) {
  const source = worldJSON(world);
  if (!Number.isInteger(source.width) || !Number.isInteger(source.height) || !Array.isArray(source.tiles) || source.tiles.length !== source.width * source.height) return denied('invalid-game-world');
  if (source.tiles.some(tile => GAME_TEMPORARY_TILE_IDS.has(tile.fg))) return denied('game-world-needs-recovery');
  const started = createGameMatch(rules, candidates, ownerUserID, nowMs);
  if (!started.accepted) return started;
  const originals = [];
  source.tiles.forEach((tile, index) => {
    if (GAME_TILE_IDS.has(tile.fg)) originals.push({ index, fg: tile.fg, extra: sanitizeGameTileExtra(tile.extra) });
  });
  return { accepted: true, changed: true, world: source, state: {
    worldName: source.name, width: source.width, height: source.height, match: started.match, originals,
    blockHits: {}, goalContacts: {},
    flags: originals.filter(tile => FLAGS.has(tile.fg)).map(tile => ({ sourceIndex: tile.index, itemID: tile.fg, team: tile.extra.team, status: 'home', carrierUserID: null, x: tile.index % source.width, y: Math.floor(tile.index / source.width) })),
  }, effects: [], excludedUserIDs: started.excludedUserIDs };
}

function compatible(world, state) {
  return world.name === state.worldName && world.width === state.width && world.height === state.height && state.originals.every(original => {
    const tile = world.tiles[original.index];
    return tile && [original.fg, BROKEN.get(original.fg)].includes(tile.fg) && isDeepStrictEqual(sanitizeGameTileExtra(tile.extra), original.extra);
  });
}

function restore(world, state) {
  for (const original of state.originals) world.tiles[original.index].fg = original.fg;
  state.blockHits = {};
  state.goalContacts = {};
  for (const player of state.match.players) { player.hits = 0; delete player.lastPuncherUserID; }
  for (const flag of state.flags) Object.assign(flag, { status: 'home', carrierUserID: null, x: flag.sourceIndex % world.width, y: Math.floor(flag.sourceIndex / world.width) });
}

function adoptRules(result, transition) {
  if (!transition.accepted) return transition;
  result.state.match = transition.match;
  result.effects.push(...transition.effects);
  if (transition.effects.some(effect => ['restore-game-tiles', 'reset-players-and-game-tiles'].includes(effect))) restore(result.world, result.state);
  return result;
}

function stage(world, state, nowMs) {
  const afterWorld = worldJSON(world);
  if (!compatible(afterWorld, state)) return denied('game-world-changed');
  const result = { accepted: true, changed: false, world: afterWorld, state: structuredClone(state), effects: [] };
  const transition = advanceGameMatch(state.match, nowMs);
  if (!transition.accepted) return transition;
  result.changed = transition.changed;
  return adoptRules(result, transition);
}

export function advanceGameWorld(world, state, nowMs) { return stage(world, state, nowMs); }

// Deliberately restores only foreground IDs owned by this match. Background,
// paint, water, locks, objects and player inventory are never replaced.
export function stopGameWorld(world, state) {
  const afterWorld = worldJSON(world);
  if (!compatible(afterWorld, state)) return denied('game-world-changed');
  const afterState = structuredClone(state);
  restore(afterWorld, afterState);
  afterState.match.status = 'finished';
  afterState.match.outcome ??= { reason: 'stopped', winners: [], standings: [] };
  return { accepted: true, changed: true, world: afterWorld, state: afterState, effects: ['restore-game-tiles'] };
}

export function punchGameBlock(world, state, userID, x, y, nowMs) {
  const result = stage(world, state, nowMs);
  if (!result.accepted || result.state.match.status !== 'running') return result;
  const player = activePlayer(result.state, userID);
  if (!player) return denied('game-player-inactive');
  if (!validPosition(result.world, x, y)) return denied('invalid-game-position');
  const index = x + y * world.width, tile = result.world.tiles[index];
  if (tile.fg !== 1618 || !result.state.originals.some(original => original.index === index)) return denied('not-active-game-block');
  const rule = gameBlockPunchRule(result.state.match.rules, player.team, sanitizeGameTileExtra(tile.extra).team);
  if (!rule.accepted) return rule;
  const previous = result.state.blockHits[index];
  // Game Block's catalogue heal interval is two seconds.
  const hits = (previous && nowMs - previous.atMs < 2000 ? previous.hits : 0) + 1;
  result.state.blockHits[index] = { hits, atMs: nowMs };
  result.changed = true;
  result.effects.push({ type: 'game-block-hit', x, y, hits, requiredHits: rule.requiredHits });
  if (hits < rule.requiredHits) return result;
  tile.fg = 1620;
  delete result.state.blockHits[index];
  result.effects.push({ type: 'tile-update', x, y });
  return adoptRules(result, scoreGameEvents(result.state.match, userID, ['smash'], nowMs));
}

export function takeGameFlag(world, state, userID, sourceIndex, x, y, nowMs) {
  const result = stage(world, state, nowMs);
  if (!result.accepted || result.state.match.status !== 'running') return result;
  const player = activePlayer(result.state, userID), flag = result.state.flags.find(flag => flag.sourceIndex === sourceIndex);
  if (!player) return denied('game-player-inactive');
  if (!flag || !['home', 'dropped'].includes(flag.status) || flag.team === player.team) return denied('game-flag-unavailable');
  if (!validPosition(result.world, x, y) || flag.x !== x || flag.y !== y) return denied('game-flag-out-of-reach');
  if (result.state.flags.some(flag => flag.carrierUserID === userID)) return denied('game-flag-already-carried');
  flag.status = 'carried'; flag.carrierUserID = userID;
  result.world.tiles[sourceIndex].fg = BROKEN.get(flag.itemID);
  result.changed = true;
  result.effects.push({ type: 'carry-game-flag', userID, sourceIndex, itemID: flag.itemID, team: flag.team });
  return result;
}

export function enterGameGoal(world, state, userID, x, y, nowMs) {
  const result = stage(world, state, nowMs);
  if (!result.accepted || result.state.match.status !== 'running') return result;
  const player = activePlayer(result.state, userID);
  if (!player) return denied('game-player-inactive');
  if (!validPosition(result.world, x, y)) return denied('invalid-game-position');
  const index = x + y * world.width, tile = result.world.tiles[index];
  if (!GOALS.has(tile.fg) || sanitizeGameTileExtra(tile.extra).team !== player.team || !result.state.originals.some(original => original.index === index)) {
    result.changed = Object.hasOwn(result.state.goalContacts, userID);
    delete result.state.goalContacts[userID]; return result;
  }
  if (result.state.goalContacts[userID] === index) return result;
  result.state.goalContacts[userID] = index;
  const flag = result.state.flags.find(flag => flag.carrierUserID === userID);
  const events = ['goal'];
  if (flag && ((tile.fg === 1658 && flag.itemID === 1622) || (tile.fg === 5998 && flag.itemID === 5992))) {
    flag.status = 'captured'; flag.carrierUserID = null;
    events.push('flag');
    result.effects.push({ type: 'deliver-game-flag', userID, sourceIndex: flag.sourceIndex });
  }
  result.changed = true;
  return adoptRules(result, scoreGameEvents(result.state.match, userID, events, nowMs));
}

export function dieInGameWorld(world, state, userID, killerUserID, x, y, nowMs) {
  const result = stage(world, state, nowMs);
  if (!result.accepted || result.state.match.status !== 'running') return result;
  if (!validPosition(result.world, x, y)) return denied('invalid-game-position');
  const transition = gamePlayerDeath(result.state.match, userID, killerUserID, nowMs);
  if (!transition.accepted) return transition;
  for (const flag of result.state.flags.filter(flag => flag.carrierUserID === userID)) Object.assign(flag, { status: 'dropped', carrierUserID: null, x, y });
  delete result.state.goalContacts[userID];
  result.changed = true;
  return adoptRules(result, transition);
}

// The network adapter must resolve a real overlapping victim and apply normal
// reach/death-cooldown checks before calling this transition.
export function hitGamePlayer(world, state, attackerUserID, victimUserID, victimX, victimY, nowMs) {
  const result = stage(world, state, nowMs);
  if (!result.accepted || result.state.match.status !== 'running') return result;
  const attacker = activePlayer(result.state, attackerUserID), victim = activePlayer(result.state, victimUserID);
  if (!attacker || !victim) return denied('game-player-inactive');
  if (attackerUserID === victimUserID || (result.state.match.rules.teams && attacker.team === victim.team)) return denied('game-friendly-player');
  if (!validPosition(result.world, victimX, victimY)) return denied('invalid-game-position');
  const requiredHits = result.state.match.rules.playerHits;
  if (!requiredHits) return denied('game-player-damage-disabled');
  victim.hits++;
  victim.lastPuncherUserID = attackerUserID;
  result.changed = true;
  result.effects.push({ type: 'game-player-hit', userID: victimUserID, attackerUserID, hits: victim.hits, requiredHits });
  if (victim.hits < requiredHits) return result;
  const death = dieInGameWorld(result.world, result.state, victimUserID, attackerUserID, victimX, victimY, nowMs);
  if (!death.accepted) return death;
  death.effects.unshift(...result.effects);
  return death;
}
