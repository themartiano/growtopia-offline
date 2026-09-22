import { readFileSync } from "node:fs";
import { buildWorldSelectMenu, normalizeWorldMenuNames } from "./world-navigation.mjs";

const presetNames = new Set(JSON.parse(readFileSync(new URL("./planner-presets.json", import.meta.url))).map(preset => preset.name));

export function buildInitialWorldMenu(savedNames, { history, hiddenNames = [] } = {}) {
  if (history?.recent?.length !== 0) return buildWorldSelectMenu(savedNames, { hiddenNames });
  const available = new Set(savedNames);
  const suggestions = normalizeWorldMenuNames(savedNames.filter(name => presetNames.has(name)), { hiddenNames }).filter(name => available.has(name) && presetNames.has(name));
  if (!suggestions.length) return buildWorldSelectMenu(savedNames, { hiddenNames });
  return ["add_heading|Explore Imported Worlds|", ...suggestions.map(name => `add_floater|${name}|0|0.5|3529161471`), ""].join("\n");
}
