import assert from "node:assert/strict";
import test from "node:test";
import { buildPlayerInfoDialog, remainingEffectTime } from "../src/player-info.mjs";
import { activateTemporaryEffect } from "../src/temporary-effects.mjs";
import { createTitlePreferences } from "../src/player-titles.mjs";

test("player information reads balances, progress, equipment and suppressed titles without mutation", () => {
  const snapshot = {
    profile: { displayName: "Profile Scientist", level: 73, skinColor: 0x8295c3ff },
    gems: 12345, firesExtinguished: 101, worldName: "LAB",
    inventory: new Map([[98, 7], [1166, 1]]), clothing: { hand: 98, back: 1166 },
    titles: createTitlePreferences({ legendary: true, doctor: true, grow4good: true }),
    temporaryEffects: activateTemporaryEffect(new Map(), { id: 676, type: 8 }, { nowMs: 1000 }).effects,
    itemLookup: { byID: new Map([[98, { name: "Pickaxe" }], [1166, { name: "Vampire Cape" }], [676, { name: "Apple" }]]) },
  };
  const before = structuredClone(snapshot);
  const dialog = buildPlayerInfoDialog(snapshot, { nowMs: 2000 });
  assert.match(dialog, /Profile Scientist - Player Info/);
  assert.match(dialog, /Level: 73 - World: LAB/);
  assert.match(dialog, /Gems: 12345/);
  assert.match(dialog, /Backpack: 2 item types/);
  assert.match(dialog, /Base skin RGBA: 0x8295C3FF/);
  assert.match(dialog, /Fires extinguished: 101 - 99 until/);
  assert.match(dialog, /Hand: Pickaxe/);
  assert.match(dialog, /Back: Vampire Cape/);
  assert.match(dialog, /Temporarily hidden: of Legend, Dr\./);
  assert.match(dialog, /Doctor Repulsion - Apple - 23h 59m 59s remaining/);
  assert.deepEqual(snapshot, before);
  const expired = buildPlayerInfoDialog(snapshot, { nowMs: 86_401_000 });
  assert.doesNotMatch(expired, /Temporarily hidden|Doctor Repulsion - Apple/);
  assert.match(expired, /of Legend, Dr\., Grow4Good/);
});

test("remaining time shows the exact second boundary and hides expired effects", () => {
  assert.equal(remainingEffectTime(3_600_000, 0), "1h 0s");
  assert.equal(remainingEffectTime(3_600_000, 1001), "59m 59s");
  assert.equal(remainingEffectTime(5000, 4999), "1s");
  assert.equal(remainingEffectTime(5000, 5000), "0s");
  assert.equal(remainingEffectTime(5000, 6000), "0s");
  const effects = activateTemporaryEffect(new Map(), { id: 1662, type: 8 }, { nowMs: 1000 }).effects;
  const snapshot = { temporaryEffects: effects, effectiveTemporaryPowers: [] };
  assert.match(buildPlayerInfoDialog(snapshot, { nowMs: 5999 }), /1s remaining \(blocked in this world\)/);
  assert.doesNotMatch(buildPlayerInfoDialog(snapshot, { nowMs: 6000 }), /remaining \(blocked/);
});

test("item names cannot inject controls and unavailable statistics are not presented as zero", () => {
  const dialog = buildPlayerInfoDialog({
    gems: -1, firesExtinguished: NaN, clothing: { hand: 98 },
    itemLookup: { byID: new Map([[98, { name: "Unsafe|Name`4\nadd_button|bad" }]]) },
    worldName: "BAD|WORLD",
  });
  assert.match(dialog, /Gems: Unavailable/);
  assert.match(dialog, /Fires extinguished: Unavailable/);
  assert.doesNotMatch(dialog, /add_button\|bad|BAD\|WORLD|Unsafe\|Name/);
  assert.doesNotMatch(dialog, /add_text_input|add_checkbox/);
  assert.match(buildPlayerInfoDialog({ firesExtinguished: 100 }), /100 until the next/);
});
test('local account age counts UTC date boundaries and preserves unknown legacy dates', () => {
  assert.match(buildPlayerInfoDialog({accountCreatedAt: 86399999}, {nowMs: 86400000}), /Local account age: 1 days/);
  assert.match(buildPlayerInfoDialog({accountCreatedAt: 0}, {nowMs: 1}), /Local account age: 0 days/);
  for (const accountCreatedAt of [null, undefined, -1, 200]) {
    assert.match(buildPlayerInfoDialog({accountCreatedAt}, {nowMs: 100}), /Local account age: Unknown/);
  }
});
