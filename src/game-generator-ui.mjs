import { GAME_TEAM_NAMES, GAME_BOOLEAN_RULES, GAME_POINT_EVENTS, validateGameRules } from './game-rules.mjs';
import { GAME_TILE_IDS, GAME_TEMPORARY_TILE_IDS, sanitizeGameTileExtra } from './game-tile-extra.mjs';
import { GAME_GENERATOR_ID, sanitizeGameGeneratorExtra } from './game-generator-extra.mjs';
import { worldLockTile } from './lock-behavior.mjs';
import { ownsLock } from './lock-permissions.mjs';

export const GAME_DIALOG_NAMES = new Set(['game_generator_edit', 'game_tile_edit']);

const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f|\u2028\u2029]/gu, ' ');
const integer = value => {
  const text = String(value ?? '').replace(/\|+$/u, '').trim();
  return /^-?\d+$/u.test(text) ? Number(text) : NaN;
};
const checked = value => /^1(?:\|*)$/u.test(String(value ?? ''));
const owner = (world, userID) => ownsLock(worldLockTile(world)?.tile, userID);

export function gameObjectSnapshot(tile) {
  return JSON.stringify({ fg: tile?.fg, extra: tile?.extra });
}

export function buildGameTileDialog(world, x, y, { playerUserID } = {}) {
  const tile = world?.tileAt?.(x, y);
  if (!tile || !GAME_TILE_IDS.has(tile.fg) || GAME_TEMPORARY_TILE_IDS.has(tile.fg) || !owner(world, playerUserID)) return null;
  const team = sanitizeGameTileExtra(tile.extra).team;
  return [
    'set_default_color|`o',
    `add_label_with_icon|big|Game Team|left|${tile.fg}|`,
    'add_textbox|Choose 0 Red, 1 Blue, 2 Yellow, 3 Purple, or 4 Grey/free-for-all.|left|',
    `add_text_input|game_team|Team|${team}|1|`,
    `embed_data|tilex|${x}`,
    `embed_data|tiley|${y}`,
    'end_dialog|game_tile_edit|Cancel|Save|',
  ].join('\n');
}

export function applyGameTileDialog(world, x, y, fields, { playerUserID } = {}) {
  const tile = world?.tileAt?.(x, y);
  if (!tile || !GAME_TILE_IDS.has(tile.fg) || GAME_TEMPORARY_TILE_IDS.has(tile.fg)) return { accepted: false, reason: 'not-game-tile' };
  if (!owner(world, playerUserID)) return { accepted: false, reason: 'game-owner-required' };
  const team = integer(fields.game_team);
  if (!Number.isInteger(team) || team < 0 || team > 4) return { accepted: false, reason: 'invalid-game-team' };
  const before = gameObjectSnapshot(tile);
  tile.extra = sanitizeGameTileExtra({ team });
  return { accepted: true, changed: gameObjectSnapshot(tile) !== before, team };
}

export function buildGameGeneratorDialog(world, x, y, { playerUserID, state = null } = {}) {
  const tile = world?.tileAt?.(x, y);
  if (!tile || tile.fg !== GAME_GENERATOR_ID) return null;
  const generator = sanitizeGameGeneratorExtra(tile.extra);
  const editable = owner(world, playerUserID) && state?.match?.status !== 'running';
  const running = state?.match?.status === 'running';
  const lines = ['set_default_color|`o', `add_label_with_icon|big|${clean(generator.name)}|left|${GAME_GENERATOR_ID}|`];
  if (!editable) {
    lines.push(`add_textbox|${running ? 'A game is running.' : 'Only the World Lock owner can configure this generator.'}|left|`);
    if (running) {
      const standings = state.match.players.map(player => `Team ${player.team}: ${player.score} points, ${player.lives ?? 'unlimited'} lives`).join('  ');
      lines.push(`add_textbox|${clean(standings)}|left|`);
    }
    lines.push(`embed_data|tilex|${x}`, `embed_data|tiley|${y}`,
      `end_dialog|game_generator_edit|Close|${owner(world, playerUserID) && running ? 'Stop Game' : ''}|`);
    return lines.join('\n');
  }
  const rules = generator.rules;
  lines.push(
    `add_text_input|game_name|Name|${clean(generator.name)}|40|`,
    `add_text_input|teams|Teams (0-4)|${rules.teams}|1|`,
    `add_text_input|lives|Lives (0-100)|${rules.lives}|3|`,
    `add_text_input|time_seconds|Time (seconds, 0 unlimited)|${rules.timeSeconds}|9|`,
    `add_text_input|goal_score|Goal Score (0 unlimited)|${rules.goalScore}|9|`,
    `add_text_input|min_team_size|Min Team Size|${rules.minTeamSize}|9|`,
    `add_text_input|max_team_size|Max Team Size (0 unlimited)|${rules.maxTeamSize}|9|`,
  );
  for (const event of GAME_POINT_EVENTS) lines.push(`add_text_input|points_${event}|Points: ${event}|${rules.points[event]}|11|`);
  for (const key of GAME_BOOLEAN_RULES) lines.push(`add_checkbox|${key}|${key.replace(/([A-Z])/g, ' $1')}|${rules[key] ? 1 : 0}|`);
  lines.push(
    `add_text_input|player_hits|Player Hits (0-20)|${rules.playerHits}|2|`,
    `add_text_input|block_hits|Block Hits (0 indestructible)|${rules.blockHits}|9|`,
    `embed_data|tilex|${x}`, `embed_data|tiley|${y}`,
    'add_button|save_game|Save Rules|noflags|0|0|',
    'end_dialog|game_generator_edit|Cancel|Start Game|',
  );
  return lines.join('\n');
}

export function applyGameGeneratorDialog(world, x, y, fields, { playerUserID } = {}) {
  const tile = world?.tileAt?.(x, y);
  if (!tile || tile.fg !== GAME_GENERATOR_ID) return { accepted: false, reason: 'not-game-generator' };
  if (!owner(world, playerUserID)) return { accepted: false, reason: 'game-owner-required' };
  const current = sanitizeGameGeneratorExtra(tile.extra);
  const rules = {
    teams: integer(fields.teams), lives: integer(fields.lives), timeSeconds: integer(fields.time_seconds),
    goalScore: integer(fields.goal_score), minTeamSize: integer(fields.min_team_size), maxTeamSize: integer(fields.max_team_size),
    playerHits: integer(fields.player_hits), blockHits: integer(fields.block_hits),
    points: Object.fromEntries(GAME_POINT_EVENTS.map(event => [event, integer(fields[`points_${event}`])])),
    ...Object.fromEntries(GAME_BOOLEAN_RULES.map(key => [key, checked(fields[key])])),
  };
  const validated = validateGameRules(rules);
  if (!validated.accepted) return validated;
  const generator = sanitizeGameGeneratorExtra({ name: fields.game_name, rules: validated.rules });
  tile.extra = generator;
  const button = clean(fields.buttonClicked).trim();
  return { accepted: true, changed: JSON.stringify(current) !== JSON.stringify(generator),
    action: button === 'Start Game' ? 'start' : 'save', generator };
}

export function gameTeamName(team) {
  return GAME_TEAM_NAMES[team] ?? `Team ${team}`;
}
