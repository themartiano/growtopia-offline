import assert from "node:assert/strict";
import test from "node:test";
import { createPresetWorldsMenu } from "../src/preset-worlds-menu.mjs";

function fixture() {
  const names = ["PARKOUR", "MUSICFROGPARKOUR", "MIDIBURN", "MIDISTRANGERS", "MIDISTARBOY", "MIDISORRY", "CUSTOM"], hidden = [], events = [];
  const player = { loggedIn: true, inWorld: true, connectionID: "a" };
  const menu = createPresetWorldsMenu({ names: () => names, hiddenNames: () => hidden,
    send: (p, ...args) => events.push(args), warp: (p, name) => events.push(["warp", name]), back: () => events.push(["back"]) });
  const dialog = () => events.findLast(e => e[0] === "OnDialogRequest")[1];
  const reply = (buttonClicked, override = {}) => menu.handle(player, { action: "dialog_return", dialog_name: "preset_worlds_list",
    presets_token: /presets_token\|([^\n]+)/.exec(dialog())[1], buttonClicked, ...override });
  return { names, hidden, events, player, menu, dialog, reply };
}

test("Preset Worlds groups installed worlds and music, independent of ownership, with working travel and back", () => {
  const f = fixture(); f.menu.show(f.player);
  for (const name of f.names.filter(n => n !== "CUSTOM")) assert.ok(f.dialog().includes(`world_${name}|`));
  assert.doesNotMatch(f.dialog(), /world_CUSTOM|world_EMPTYWORLD/);
  for (const group of ["Worlds", "Music", "MIDI Music"]) assert.ok(f.dialog().includes(`add_textbox|${group}|`));
  f.reply("world_MIDISTRANGERS||"); assert.deepEqual(f.events.at(-1), ["warp", "MIDISTRANGERS"]);
  f.menu.show(f.player); f.reply("back"); assert.deepEqual(f.events.at(-1), ["back"]);
});

test("Preset Worlds rejects forged, replayed, cross-player and expired choices and rechecks availability", () => {
  const f = fixture(); f.menu.show(f.player);
  f.reply("world_PARKOUR", { presets_token: "forged" }); assert.equal(f.events.length, 1);
  f.reply("world_CUSTOM"); assert.equal(f.events.length, 1);
  f.menu.show(f.player); f.player.connectionID = "b"; f.reply("world_PARKOUR"); assert.equal(f.events.length, 2);
  f.player.connectionID = "a"; f.menu.cancel(f.player); f.reply("world_PARKOUR"); assert.equal(f.events.length, 2);
  f.menu.show(f.player); f.reply("Close"); f.reply("world_PARKOUR"); assert.equal(f.events.length, 3);
  f.menu.show(f.player); f.hidden.push("PARKOUR"); f.reply("world_PARKOUR"); assert.doesNotMatch(f.dialog(), /world_PARKOUR/);
  f.menu.show(f.player); f.names.splice(f.names.indexOf("MIDIBURN"), 1); f.reply("world_MIDIBURN"); assert.doesNotMatch(f.dialog(), /world_MIDIBURN/);
  assert.equal(f.events.some(e => e[0] === "warp"), false);
  f.names.length = 0; f.menu.show(f.player); assert.match(f.dialog(), /No preset worlds are available/);
});
