import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const collections = [
  ["Worlds", "planner-presets.json"],
  ["Music", "music-presets.json"],
  ["MIDI Music", "midi-test-sources.json"],
].map(([label, file]) => ({ label, presets: JSON.parse(readFileSync(new URL(file, import.meta.url))) }));

export function createPresetWorldsMenu({ names, hiddenNames = () => [], send, warp, back }) {
  const contexts = new Map();
  const cancel = player => contexts.delete(player.connectionID);
  const available = () => {
    const saved = new Set(names()), hidden = new Set(hiddenNames());
    return collections.map(group => ({ ...group, presets: group.presets.filter(p => saved.has(p.name) && !hidden.has(p.name)) }));
  };
  function show(player) {
    if (!player.loggedIn || !player.inWorld) return;
    const groups = available(), token = randomUUID();
    const listed = new Set(groups.flatMap(group => group.presets.map(p => p.name)));
    contexts.set(player.connectionID, { token, names: listed });
    send(player, "OnDialogRequest", [
      "set_default_color|`o", "add_label|big|Preset Worlds|left|", "add_spacer|small|",
      "add_textbox|Choose a world to visit.|left|",
      ...groups.flatMap(group => group.presets.length ? [
        `add_textbox|${group.label}|left|`,
        ...group.presets.map(p => `add_button|world_${p.name}|${p.name}|noflags|0|0|`),
        "add_spacer|small|",
      ] : []),
      ...(!listed.size ? ["add_textbox|No preset worlds are available yet.|left|"] : []),
      `embed_data|presets_token|${token}`, "add_button|back|Back|noflags|0|0|",
      "end_dialog|preset_worlds_list|Close||",
    ].join("\n"));
  }
  function handle(player, fields) {
    if (fields.action !== "dialog_return" || fields.dialog_name !== "preset_worlds_list") return false;
    const context = contexts.get(player.connectionID);
    if (!context || fields.presets_token !== context.token) return true;
    cancel(player);
    const clicked = String(fields.buttonClicked ?? "").replace(/\|+$/, "");
    if (!player.loggedIn || !player.inWorld || !clicked || clicked === "Close") return true;
    if (clicked === "back") { back(player); return true; }
    const name = clicked.startsWith("world_") ? clicked.slice(6) : null;
    if (!context.names.has(name)) return true;
    if (available().some(group => group.presets.some(p => p.name === name))) warp(player, name);
    else show(player);
    return true;
  }
  return { show, handle, cancel };
}
