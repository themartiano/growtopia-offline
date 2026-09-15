import { normalizeWorldName } from "./local-sandbox.mjs";
import { worldLockTile } from "./lock-behavior.mjs";
import { MAX_LOCAL_USER_ID } from "./local-identities.mjs";

export const MAX_RECENT_WORLDS = 11;
export const MAX_OWNED_WORLD_MENU_ENTRIES = 10;
export const emptyWorldHistory = () => ({ schema: 1, recent: [] });

export function validateWorldHistory(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== 2 || value.schema !== 1 || !Array.isArray(value.recent) ||
      value.recent.length > MAX_RECENT_WORLDS || new Set(value.recent).size !== value.recent.length ||
      [...value.recent].some(name => typeof name !== "string" || normalizeWorldName(name) !== name)) {
    throw Error("Invalid personal world history");
  }
  return { schema: 1, recent: [...value.recent] };
}

// Stored oldest first, displayed newest first. Record only successful arrivals.
export function planWorldVisit(state, worldName) {
  const checked = validateWorldHistory(state), name = typeof worldName === "string" ? normalizeWorldName(worldName) : null;
  if (!name) return { accepted: false, changed: false };
  if (checked.recent.at(-1) === name) return { accepted: true, changed: false, state: checked };
  return { accepted: true, changed: true, state: { schema: 1,
    recent: [...checked.recent.filter(value => value !== name), name].slice(-MAX_RECENT_WORLDS) } };
}

export function ownedWorldNames(worlds, userID) {
  if (!Number.isInteger(userID) || userID < 1 || userID > MAX_LOCAL_USER_ID) throw Error("Invalid personal world user");
  const owned = new Set();
  for (const world of worlds) {
    const name = typeof world?.name === "string" ? normalizeWorldName(world.name) : null;
    if (name && worldLockTile(world)?.tile.extra?.ownerUserID === userID) owned.add(name);
  }
  // Ownership is derived from current world locks, never from stale profile lists.
  // Acquisition ordering is not known for legacy saves; use stable name ordering.
  return [...owned].sort();
}

export function personalWorldSections(worlds, userID, history) {
  const checked = validateWorldHistory(history);
  return { owned: ownedWorldNames(worlds, userID).slice(0, MAX_OWNED_WORLD_MENU_ENTRIES), recent: [...checked.recent].reverse() };
}

// GTPS3 World.h:1813-1815: personal sections are independent of shared discovery.
export function buildPersonalWorldMenu(worlds, userID, history) {
  const sections = personalWorldSections(worlds, userID, history), lines = [];
  if (sections.owned.length) {
    lines.push("add_heading|My Worlds<CR>|");
    for (const name of sections.owned) lines.push(`add_floater|${name}|0|0.5|2147418367`);
  }
  if (sections.recent.length) {
    lines.push("add_heading|Recently Visited Worlds<CR>|");
    for (const name of sections.recent) lines.push(`add_floater|${name}|0|0.5|3417414143`);
  }
  return lines.length ? `${lines.join("\n")}\n` : "";
}
