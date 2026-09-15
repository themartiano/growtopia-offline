import { normalizeWorldName } from "./local-sandbox.mjs";

export const DEFAULT_LOCAL_WORLD_NAME = "LAB";
export const MAX_WORLD_MENU_ENTRIES = 100;

export function normalizeWorldMenuNames(values = [], { hiddenNames = [] } = {}) {
  const hidden = new Set(hiddenNames.map(name => normalizeWorldName(String(name))));
  const names = new Set();
  for (const value of values) {
    const name = normalizeWorldName(String(value ?? ""));
    if (name && !hidden.has(name) && name !== DEFAULT_LOCAL_WORLD_NAME) names.add(name);
  }
  const bounded = [...names]
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
    .slice(0, MAX_WORLD_MENU_ENTRIES - (hidden.has(DEFAULT_LOCAL_WORLD_NAME) ? 0 : 1));
  if (!hidden.has(DEFAULT_LOCAL_WORLD_NAME)) bounded.push(DEFAULT_LOCAL_WORLD_NAME);
  return bounded.sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
}

export function buildWorldSelectMenu(values = [], options = {}) {
  const lines = ["add_heading|Offline Worlds|"];
  for (const name of normalizeWorldMenuNames(values, options)) {
    // Names are already restricted to A-Z/0-9, so none of the dialog field
    // separators can be introduced into this client-built selector payload.
    lines.push(`add_floater|${name}|0|0.5|3529161471`);
  }
  return `${lines.join("\n")}\n`;
}

export function parseWorldTravelArgument(value) {
  const name = normalizeWorldName(String(value ?? ""));
  return name
    ? { accepted: true, name }
    : { accepted: false, reason: "invalid-world-name" };
}

export function buildWorldValidationMessage(value) {
  const name = normalizeWorldName(String(value ?? ""));
  return {
    accepted: name !== null,
    name: name ?? "",
    body: `available|${name === null ? 0 : 1}\nworld_name|${name ?? ""}`,
  };
}
