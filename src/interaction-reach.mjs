// Range bytes are biased by 128; the ordinary radius is two tiles (5x5).
// Use the avatar's collision-box centre, not coordinates supplied with a hit.
export function interactionReach(profile, { punch = false } = {}) {
  const value = profile?.[punch ? "punchRange" : "buildRange"];
  return 2 + (Number.isInteger(value) ? Math.max(0, Math.min(255, value) - 128) : 0);
}

export function canReachTile(session, x, y, { punch = false } = {}) {
  if (![session?.x, session?.y].every(Number.isFinite) ||
      !Number.isInteger(x) || !Number.isInteger(y)) return false;
  const originX = Math.floor((session.x + 10) / 32);
  const originY = Math.floor((session.y + 15) / 32);
  const radius = interactionReach(session.characterProfile, { punch });
  return Math.abs(x - originX) <= radius && Math.abs(y - originY) <= radius;
}
