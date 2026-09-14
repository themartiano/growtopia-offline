import assert from "node:assert/strict";
import test from "node:test";
import {
  applyLocalProfileDialog,
  buildLocalProfileDialog,
  createLocalProfile,
  DEFAULT_LOCAL_PROFILE,
  isExactLocalProfile,
  normalizeLocalDisplayName,
  normalizeLocalLevel,
  normalizeLocalSkinColor,
  parseSetSkinAction,
} from "../src/player-profile.mjs";

test("local profile validates protocol-safe names and the visible level range", () => {
  assert.equal(normalizeLocalDisplayName(" Lab Scientist "), "Lab Scientist");
  assert.equal(normalizeLocalDisplayName("A2"), "A2");
  for (const invalid of ["A", " x ", "name|evil", "name`4", "line\nbreak", "-bad", "bad-", "x".repeat(25)]) {
    assert.equal(normalizeLocalDisplayName(invalid), null, invalid);
  }
  assert.equal(normalizeLocalLevel("1"), 1);
  assert.equal(normalizeLocalLevel("125"), 125);
  for (const invalid of [0, 126, 1.5, "1.0", "125|", null]) {
    assert.equal(normalizeLocalLevel(invalid), null, String(invalid));
  }
});

test("skin colors accept exact unsigned u32 decimal and RGBA hex values", () => {
  assert.equal(normalizeLocalSkinColor("0x8295C3FF"), 0x8295c3ff);
  assert.equal(normalizeLocalSkinColor("4294967295"), 0xffff_ffff);
  assert.equal(normalizeLocalSkinColor("123|||"), 123);
  for (const invalid of [-1, 0x1_0000_0000, "4294967296", "0x123456789", "12.5", "blue"]) {
    assert.equal(normalizeLocalSkinColor(invalid), null, String(invalid));
  }
  assert.deepEqual(parseSetSkinAction({ action: "setSkin", color: "2190853119" }), {
    accepted: true,
    color: 0x8295c3ff,
  });
  assert.deepEqual(parseSetSkinAction({ action: "setSkin", color: "-1" }), {
    accepted: false,
    reason: "invalid-color",
  });
});

test("profile normalization has deterministic defaults while persisted profiles are exact", () => {
  assert.deepEqual(createLocalProfile({}), DEFAULT_LOCAL_PROFILE);
  const profile = {
    displayName: "Ada Lab",
    level: 42,
    skinColor: 0x102030ff,
  };
  assert.deepEqual(createLocalProfile(profile), profile);
  assert.equal(isExactLocalProfile(profile), true);
  assert.equal(isExactLocalProfile({ ...profile, extra: true }), false);
  assert.equal(isExactLocalProfile({ ...profile, displayName: "bad|name" }), false);
  assert.equal(isExactLocalProfile({ ...profile, level: 999 }), false);
});

test("profile dialog applies all fields atomically and never rewrites invalid input", () => {
  const initial = createLocalProfile();
  const applied = applyLocalProfileDialog(initial, {
    buttonClicked: "Save",
    profile_name: "Grace Hopper|",
    profile_level: "73|",
    profile_skin: "0xA1B2C3FF|",
  });
  assert.deepEqual(applied, {
    accepted: true,
    changed: true,
    profile: {
      displayName: "Grace Hopper",
      level: 73,
      skinColor: 0xa1b2c3ff,
    },
    reset: false,
  });
  assert.deepEqual(
    applyLocalProfileDialog(initial, {
      buttonClicked: "Save",
      profile_name: "bad|name|",
      profile_level: "73|",
      profile_skin: "0xA1B2C3FF|",
    }),
    { accepted: false, changed: false, reason: "invalid-profile" },
  );
  const dialog = buildLocalProfileDialog(applied.profile, {
    kind: "success",
    text: "Saved|locally`",
  });
  assert.match(dialog, /Display name\|Grace Hopper\|24\|/u);
  assert.match(dialog, /Level \(1-125\)\|73\|3\|/u);
  assert.match(dialog, /0xA1B2C3FF/u);
  assert.match(dialog, /Saved locally /u);
});

test("profile Cancel, close, and navigation cannot save submitted input fields", () => {
  const initial = createLocalProfile();
  for (const buttonClicked of ["Cancel", "", undefined, "profile_back_controls", "unknown"]) {
    assert.deepEqual(applyLocalProfileDialog(initial, {
      buttonClicked,
      profile_name: "Unwanted Change",
      profile_level: "1",
      profile_skin: "0",
    }), { accepted: false, changed: false, reason: "not-submitted" });
  }
  assert.deepEqual(initial, DEFAULT_LOCAL_PROFILE);
});
