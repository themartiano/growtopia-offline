import assert from "node:assert/strict";
import test from "node:test";
import { buildOtherPlayerDialog, buildWornClothesDialog, resolvePlayerInspection } from "../src/player-inspection.mjs";
import { CLOTHING_SLOTS } from "../src/wearable-effects.mjs";

const target = () => ({ inWorld: true, worldName: "LAB", avatarNetID: 7,
  connectionID: "current", displayName: "Bob", profile: { level: 17 }, clothing: { hand: 98 } });

test("other-player Wrench exposes equipment inspection without private profile or inventory fields", () => {
  const dialog = buildOtherPlayerDialog({ ...target(), gems: 123456, inventory: new Map([[242, 99]]) });
  assert.match(dialog, /embed_data\|netID\|7/);
  assert.match(dialog, /Bob.*17/);
  assert.match(dialog, /add_button\|show_clothes\|/);
  assert.doesNotMatch(dialog, /123456|242|profile_|dashboard_|inventory|gems/i);
});

test("equipment inspection lists all nine actual slots, handles empty clothes and escapes text", () => {
  const player = target();
  player.clothing = Object.fromEntries(CLOTHING_SLOTS.map((slot, i) => [slot, 100 + i]));
  const byID = new Map(CLOTHING_SLOTS.map((_, i) => [100 + i, { name: `Clothes ${i}` }]));
  const dialog = buildWornClothesDialog(player, { byID });
  for (let i = 0; i < 9; i++) assert.match(dialog, new RegExp(`Clothes ${i}\\|left\\|${100+i}\\|`));
  assert.equal((dialog.match(/add_label_with_icon\|small/g) ?? []).length, 9);
  player.clothing = {};
  assert.match(buildWornClothesDialog(player), /No clothes equipped/);
  player.displayName = "Bob\n|add_button|bad`4";
  assert.doesNotMatch(buildOtherPlayerDialog(player), /\n\|add_button|\|bad`4/);
});

test("inspection is bound to the active world, avatar and connection rather than a reusable avatar ID", () => {
  const actor = { inWorld: true, worldName: "LAB" }, player = target();
  const context = { worldName: "LAB", avatarNetID: 7, connectionID: "current" };
  const resolve = () => resolvePlayerInspection(actor, [player], context);
  assert.equal(resolve(), player);
  for (const [key, value] of [["inWorld", false], ["worldName", "ELSEWHERE"], ["connectionID", "reconnected"], ["avatarNetID", 8]]) {
    const previous = player[key]; player[key] = value; assert.equal(resolve(), null); player[key] = previous;
  }
  actor.inWorld = false; assert.equal(resolve(), null); actor.inWorld = true;
  actor.worldName = "ELSEWHERE"; assert.equal(resolve(), null);
  assert.equal(resolvePlayerInspection(player, [player], context), null);
});

test("both inspection pages retain the authoritative formatted avatar name", () => {
  const formattedName = "`4Dr. Bob of Legend``";
  assert.ok(buildOtherPlayerDialog(target(), { formattedName }).includes(formattedName));
  assert.ok(buildWornClothesDialog(target(), null, { formattedName }).includes(formattedName));
});
