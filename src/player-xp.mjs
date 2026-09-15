// Current-level costs are corroborated by GTPS3 add_peer_xp and the published
// Sevynix calculator. See docs/player-xp-evidence.md for remaining reward gaps.
export const MAX_PLAYER_LEVEL = 125;

export function xpForNextLevel(level) {
  if (!Number.isInteger(level) || level < 0 || level > MAX_PLAYER_LEVEL) {
    throw new Error("Invalid XP level");
  }
  return level === MAX_PLAYER_LEVEL ? null : 50 * level * level + 100;
}

export function validatePlayerXP(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== 2 || !Object.hasOwn(value, "level") ||
      !Object.hasOwn(value, "xp")) throw new Error("Invalid player XP");
  const needed = xpForNextLevel(value.level);
  if (!Number.isSafeInteger(value.xp) || value.xp < 0 ||
      (needed === null ? value.xp !== 0 : value.xp >= needed)) {
    throw new Error("Invalid player XP");
  }
  return { level: value.level, xp: value.xp };
}

export function playerXPText(progression = null) {
  if (progression === null) return "XP: Unknown";
  const { level, xp } = validatePlayerXP(progression);
  const required = xpForNextLevel(level);
  return required === null ? `XP: Maximum level (${level})`
    : `XP: ${xp} / ${required} (${required - xp} to level ${level + 1})`;
}

// Begin counting from the existing creative level when historical credit is
// unknown. A capped profile keeps unknown credit; it earns no further XP.
export function planBasePlayerXPAward(profile, progression, amount) {
  const state = progression ?? {level:profile.level,xp:0};
  if (state.level !== profile.level) throw new Error("Player XP level does not match profile");
  const plan = planPlayerXP(state, amount);
  return {...plan, profile:{...profile,level:plan.state.level},
    progression:plan.changed ? plan.state : progression};
}

// Pure transition. Integration must commit this after-image alongside the
// action that earned XP before publishing levels, particles or rewards.
export function planPlayerXP(state, amount) {
  const current = validatePlayerXP(state);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Invalid XP award");
  let { level, xp } = current;
  let remaining = amount;
  const levels = [];
  while (level < MAX_PLAYER_LEVEL && remaining > 0) {
    const needed = xpForNextLevel(level) - xp;
    if (remaining < needed) {
      xp += remaining;
      remaining = 0;
      break;
    }
    remaining -= needed;
    level += 1;
    xp = 0;
    levels.push(level);
  }
  return {
    changed: level !== current.level || xp !== current.xp,
    state: { level, xp }, levels, credited: amount - remaining,
  };
}
