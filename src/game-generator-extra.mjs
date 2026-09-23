import { validateGameRules } from './game-rules.mjs';

export const GAME_GENERATOR_ID = 1660;
export const GAME_GENERATOR_EXTRA_TYPE = 17;

// These defaults make a newly placed generator usable without hiding any
// rule from the editor. They are kept in the world save; the v27 client wire
// record contains only discriminator 17.
export const DEFAULT_GAME_RULES = Object.freeze({
  teams: 2,
  lives: 3,
  timeSeconds: 60,
  goalScore: 0,
  minTeamSize: 1,
  maxTeamSize: 0,
  playerHits: 3,
  blockHits: 2,
  points: Object.freeze({ kill: 1, lastStanding: 1, goal: 1, flag: 1, smash: 1, die: 0 }),
  respawnOnScore: false,
  resetOnScore: false,
  ownerPlays: true,
  lateJoins: false,
  smashEnemyBlocks: true,
  smashOwnBlocks: false,
});

function gameName(value) {
  if (typeof value !== 'string') return 'Game';
  const clean = Buffer.from(value, 'utf8').toString('utf8')
    .replace(/[\u0000-\u001f\u007f|\u2028\u2029]/gu, ' ').replace(/\s+/gu, ' ').trim();
  let result = '';
  for (const character of clean) {
    if (Buffer.byteLength(result + character, 'utf8') > 40) break;
    result += character;
  }
  return result || 'Game';
}

export function sanitizeGameGeneratorExtra(value = {}) {
  const source = value && typeof value === 'object' ? value : {};
  const validated = validateGameRules(source.rules);
  return {
    kind: 'game-generator',
    name: gameName(source.name),
    rules: validated.accepted ? validated.rules : structuredClone(DEFAULT_GAME_RULES),
  };
}

export const createGameGeneratorExtra = sanitizeGameGeneratorExtra;

// Mac v5.55 and the legacy v27 decoder consume no bytes after discriminator
// 17. Local configuration deliberately remains private JSON save metadata.
export function serializeGameGeneratorExtra() {
  return Buffer.from([GAME_GENERATOR_EXTRA_TYPE]);
}
