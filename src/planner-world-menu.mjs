import { readFileSync } from "node:fs";
import { buildWorldSelectMenu, normalizeWorldMenuNames } from "./world-navigation.mjs";

const presetNames = new Set(JSON.parse(readFileSync(new URL("./planner-presets.json", import.meta.url))).map(preset => preset.name));
const musicNames = new Set(JSON.parse(readFileSync(new URL("./music-presets.json", import.meta.url))).map(preset => preset.name));

export function buildInitialWorldMenu(savedNames, { history, hiddenNames = [] } = {}) {
  if (history?.recent?.length !== 0) return buildWorldSelectMenu(savedNames, { hiddenNames });
  const available = new Set(savedNames);
  const candidates = normalizeWorldMenuNames(savedNames.filter(name => presetNames.has(name) || musicNames.has(name)), { hiddenNames }).filter(name => available.has(name));
  const suggestions = candidates.filter(name => presetNames.has(name));
  const music = candidates.filter(name => musicNames.has(name));
  if (!suggestions.length && !music.length) return buildWorldSelectMenu(savedNames, { hiddenNames });
  const floaters = names => names.map(name => `add_floater|${name}|0|0.5|3529161471`);
  return [...(suggestions.length ? ["add_heading|Explore Imported Worlds|", ...floaters(suggestions)] : []),
    ...(music.length ? ["add_heading|Music Worlds|", ...floaters(music)] : []), ""].join("\n");
}
