// Game Generator rules are deliberately explicit: callers must provide the
// complete settings rather than silently inventing online defaults.
export const GAME_TEAM_NAMES = ['Red Rabbits', 'Blue Bombers', 'Yellow Yaks', 'Purple Penguins', 'Free for all'];
export const GAME_GREY_TEAM = 4;
export const GAME_POINT_EVENTS = ['kill', 'lastStanding', 'goal', 'flag', 'smash', 'die'];
export const GAME_BOOLEAN_RULES = ['respawnOnScore', 'resetOnScore', 'ownerPlays', 'lateJoins', 'smashEnemyBlocks', 'smashOwnBlocks'];
const integer = (value, min, max = 0x7fffffff) => Number.isInteger(value) && value >= min && value <= max;
const userID = value => integer(value, 1);

export function validateGameRules(value) {
  if (!value || !integer(value.teams, 0, 4) || !integer(value.lives, 0, 100) ||
      !integer(value.timeSeconds, 0) || !integer(value.goalScore, 0) ||
      !integer(value.minTeamSize, 0) || !integer(value.maxTeamSize, 0) ||
      (value.maxTeamSize !== 0 && value.minTeamSize > value.maxTeamSize) ||
      !integer(value.playerHits, 0, 20) || !integer(value.blockHits, 0) ||
      GAME_BOOLEAN_RULES.some(key => typeof value[key] !== 'boolean') ||
      GAME_POINT_EVENTS.some(key => !integer(value.points?.[key], -0x80000000))) {
    return { accepted: false, reason: 'invalid-game-rules' };
  }
  return { accepted: true, rules: {
    ...Object.fromEntries(['teams', 'lives', 'timeSeconds', 'goalScore', 'minTeamSize', 'maxTeamSize', 'playerHits', 'blockHits'].map(key => [key, value[key]])),
    ...Object.fromEntries(GAME_BOOLEAN_RULES.map(key => [key, value[key]])),
    points: Object.fromEntries(GAME_POINT_EVENTS.map(key => [key, value.points[key]])),
  } };
}

// The adapter supplies candidates in its chosen lottery order. Staging players
// always precede unstaged players. Eligible staging colors are honored; other
// slots go to the smallest team, with deterministic color-order tie breaking.
export function assignGamePlayers(rulesValue, candidates, ownerUserID) {
  const validated = validateGameRules(rulesValue);
  if (!validated.accepted) return validated;
  if (!Array.isArray(candidates) || !userID(ownerUserID) || candidates.some(p => !userID(p?.userID) ||
      typeof p.staged !== 'boolean' || (p.staged && !integer(p.team, 0, 4))) ||
      new Set(candidates.map(p => p.userID)).size !== candidates.length) return { accepted: false, reason: 'invalid-game-players' };
  const rules = validated.rules, counts = Array(Math.max(1, rules.teams)).fill(0), selected = [], excludedUserIDs = [];
  const ordered = [...candidates.filter(p => p.staged), ...candidates.filter(p => !p.staged)];
  for (const candidate of ordered) {
    if (candidate.userID === ownerUserID && !rules.ownerPlays) { excludedUserIDs.push(candidate.userID); continue; }
    let team = candidate.staged && candidate.team < rules.teams ? candidate.team : counts.indexOf(Math.min(...counts));
    if (rules.maxTeamSize && counts[team] >= rules.maxTeamSize) {
      excludedUserIDs.push(candidate.userID); continue;
    }
    counts[team]++;
    selected.push({ userID: candidate.userID, team: rules.teams ? team : GAME_GREY_TEAM,
      lives: rules.lives || null, score: 0, hits: 0 });
  }
  if (!selected.length || counts.some(count => count < rules.minTeamSize)) return { accepted: false, reason: 'game-needs-players' };
  return { accepted: true, players: selected, excludedUserIDs };
}

export function gameBlockPunchRule(rulesValue, playerTeam, blockTeam) {
  const validated = validateGameRules(rulesValue);
  if (!validated.accepted) return validated;
  const rules = validated.rules;
  if (!integer(playerTeam, 0, 4) || !integer(blockTeam, 0, 4) || (rules.teams ? playerTeam >= rules.teams : playerTeam !== GAME_GREY_TEAM)) return { accepted: false, reason: 'invalid-game-team' };
  if (rules.blockHits === 0) return { accepted: false, reason: 'game-block-indestructible' };
  const same = playerTeam === blockTeam;
  if (!(same ? rules.smashOwnBlocks : rules.smashEnemyBlocks)) return { accepted: false, reason: 'game-block-team-protected' };
  return { accepted: true, requiredHits: rules.blockHits, points: rules.points.smash };
}

export function createGameMatch(rulesValue, candidates, ownerUserID, startedAtMs) {
  const validated = validateGameRules(rulesValue);
  if (!validated.accepted) return validated;
  if (!Number.isSafeInteger(startedAtMs) || startedAtMs < 0) return { accepted: false, reason: 'invalid-game-clock' };
  const assigned = assignGamePlayers(validated.rules, candidates, ownerUserID);
  if (!assigned.accepted) return assigned;
  const deadlineMs = validated.rules.timeSeconds ? startedAtMs + validated.rules.timeSeconds * 1000 : null;
  if (deadlineMs !== null && !Number.isSafeInteger(deadlineMs)) return { accepted: false, reason: 'invalid-game-clock' };
  return { accepted: true, match: { rules: validated.rules, startedAtMs, deadlineMs,
    players: assigned.players, status: 'running', outcome: null }, excludedUserIDs: assigned.excludedUserIDs };
}

export function gameScoreStandings(match) {
  const totals = new Map();
  for (const player of match.players) {
    const key = match.rules.teams ? player.team : player.userID;
    totals.set(key, (totals.get(key) ?? 0) + player.score);
  }
  return [...totals].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score || a.id - b.id);
}

const alive = player => player.lives === null || player.lives > 0;
function finish(match, reason) {
  const standings = gameScoreStandings(match), high = standings[0]?.score;
  match.status = 'finished';
  match.outcome = { reason, winners: standings.filter(row => row.score === high).map(row => row.id), standings };
}

// A transition works on a detached match. The live adapter must apply its world
// changes/effects only after accepting it. Timers use an injected server clock.
export function advanceGameMatch(match, nowMs) {
  if (!Number.isSafeInteger(nowMs) || nowMs < match.startedAtMs) return { accepted: false, reason: 'invalid-game-clock' };
  if (match.status !== 'running') return { accepted: false, reason: 'game-not-running' };
  const after = structuredClone(match);
  if (after.deadlineMs !== null && nowMs >= after.deadlineMs) finish(after, 'time');
  return { accepted: true, changed: after.status !== match.status, match: after, effects: after.status === 'finished' ? ['restore-game-tiles'] : [] };
}

export function scoreGameEvents(match, scoringUserID, events, nowMs) {
  if (!Array.isArray(events) || !events.length || new Set(events).size !== events.length || events.some(event => !GAME_POINT_EVENTS.includes(event))) return { accepted: false, reason: 'invalid-game-event' };
  const advanced = advanceGameMatch(match, nowMs);
  if (!advanced.accepted || advanced.changed) return advanced;
  const after = advanced.match, player = after.players.find(p => p.userID === scoringUserID);
  if (!player || !alive(player)) return { accepted: false, reason: 'game-player-inactive' };
  const awards = events.map(event => after.rules.points[event]);
  const points = awards.reduce((sum, value) => sum + value, 0);
  if (!Number.isSafeInteger(player.score + points)) return { accepted: false, reason: 'game-score-overflow' };
  player.score += points;
  const standings = gameScoreStandings(after);
  if (standings.some(row => !Number.isSafeInteger(row.score))) return { accepted: false, reason: 'game-score-overflow' };
  const effects = [];
  if (after.rules.goalScore && standings.some(row => row.score >= after.rules.goalScore)) {
    finish(after, 'score'); effects.push('restore-game-tiles');
  } else {
    if (awards.some(value => value > 0) && after.rules.respawnOnScore) effects.push({ type: 'respawn', userID: player.userID, loseLife: false });
    if (awards.some(value => value !== 0) && after.rules.resetOnScore) effects.push('reset-players-and-game-tiles');
  }
  return { accepted: true, changed: points !== 0 || effects.length > 0, match: after, effects };
}

export const scoreGameEvent = (match, userID, event, nowMs) => scoreGameEvents(match, userID, [event], nowMs);

export function gamePlayerDeath(match, victimUserID, lastPuncherUserID, nowMs) {
  const advanced = advanceGameMatch(match, nowMs);
  if (!advanced.accepted || advanced.changed) return advanced;
  const victim = advanced.match.players.find(p => p.userID === victimUserID);
  if (!victim || !alive(victim)) return { accepted: false, reason: 'game-player-inactive' };
  // Compute both contributions before checking the winning score: one death is
  // one event, including its killer credit and last-standing award.
  const after = advanced.match, effects = [{ type: 'drop-carried-flag', userID: victimUserID }];
  victim.score += after.rules.points.die;
  if (victim.lives !== null) victim.lives--;
  victim.hits = 0;
  delete victim.lastPuncherUserID;
  const killer = after.players.find(p => p.userID === lastPuncherUserID && p.userID !== victimUserID);
  if (killer) killer.score += after.rules.points.kill;
  const survivors = after.players.filter(alive), standing = new Set(survivors.map(p => after.rules.teams ? p.team : p.userID));
  const originalSides = new Set(after.players.map(p => after.rules.teams ? p.team : p.userID));
  if (after.rules.lives && standing.size === 1 && originalSides.size > 1) {
    // Team points are stored in member scores. Credit once, not once per survivor.
    survivors[0].score += after.rules.points.lastStanding;
    finish(after, 'last-standing'); effects.push('restore-game-tiles');
  } else if (!survivors.length) { finish(after, 'no-survivors'); effects.push('restore-game-tiles'); }
  else if (after.rules.goalScore && gameScoreStandings(after).some(row => row.score >= after.rules.goalScore)) {
    finish(after, 'score'); effects.push('restore-game-tiles');
  } else if (alive(victim)) effects.push({ type: 'respawn', userID: victimUserID, loseLife: true });
  else effects.push({ type: 'eliminate', userID: victimUserID });
  if (after.status === 'running') {
    if (killer && alive(killer) && after.rules.points.kill > 0 && after.rules.respawnOnScore) effects.push({ type: 'respawn', userID: killer.userID, loseLife: false });
    if (after.rules.resetOnScore && (after.rules.points.die !== 0 || (killer && after.rules.points.kill !== 0))) effects.push('reset-players-and-game-tiles');
  }
  if (after.players.some(p => !Number.isSafeInteger(p.score)) || gameScoreStandings(after).some(row => !Number.isSafeInteger(row.score))) return { accepted: false, reason: 'game-score-overflow' };
  return { accepted: true, changed: true, match: after, effects };
}
