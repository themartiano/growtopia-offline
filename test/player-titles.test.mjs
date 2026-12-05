import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
import { applyPlayerTitlesDialog, buildPlayerTitlesDialog, createTitlePreferences, effectiveTitlePreferences, isExactTitlePreferences, PLAYER_TITLES, titledCountryState, titledPlayerName } from "../src/player-titles.mjs";
import { activateTemporaryEffect } from "../src/temporary-effects.mjs";
import { REFERENCE_APP } from "./fixtures.mjs";

test("Doctor Repulsion hides Dr. and Legendary until the exact expiry without erasing choices", () => {
  const chosen = createTitlePreferences({ doctor: true, legendary: true, grow4good: true });
  const effect = activateTemporaryEffect(new Map(), { id: 676, type: 8 }, { nowMs: 1000 });
  const hidden = effectiveTitlePreferences(chosen, effect.effects, { nowMs: effect.expiresAt - 1 });
  assert.equal(hidden.doctor, false);
  assert.equal(hidden.legendary, false);
  assert.equal(hidden.grow4good, true);
  assert.equal(titledPlayerName({ displayName: "Renamed Scientist" }, hidden), "`wRenamed Scientist``");
  assert.equal(titledCountryState("pt", hidden), "pt|donor");
  assert.deepEqual(effectiveTitlePreferences(chosen, effect.effects, { nowMs: effect.expiresAt }), chosen);
  assert.deepEqual(effectiveTitlePreferences(createTitlePreferences(), effect.effects, { nowMs: effect.expiresAt }), createTitlePreferences(), "titles disabled by the player must not be restored");
  assert.equal(chosen.doctor, true);
  assert.equal(chosen.legendary, true);
  assert.match(buildPlayerTitlesDialog(chosen, { suppressed: true }), /temporarily hiding Dr\. and Legendary/);
});

test("title state decorates display names without rewriting the account name", () => {
  const profile = { displayName: "Ada Lab", level: 73, skinColor: 0x8295c3ff };
  assert.equal(titledPlayerName(profile), "`wAda Lab``");
  assert.equal(titledPlayerName(profile, { doctor: true }), "`4Dr. Ada Lab``");
  assert.equal(titledPlayerName(profile, { legendary: true }), "`wAda Lab of Legend``");
  assert.equal(titledPlayerName(profile, { doctor: true, legendary: true }), "`4Dr. Ada Lab of Legend``");
  assert.equal(profile.displayName, "Ada Lab");
  assert.equal(titledCountryState("us", { legendary: true }), "us", "legendary icon comes from the name, not a made-up country token");
  const all = Object.fromEntries(PLAYER_TITLES.map(({ key }) => [key, true]));
  assert.equal(titledCountryState("pt", all), "pt|maxLevel|doctor|master|donor|ccBadge|ttBadge");
  assert.throws(() => titledCountryState("pt|doctor", all), /country/);
});

test("title checkbox submission is atomic and requires explicit Save", () => {
  const initial = createTitlePreferences({ legendary: true });
  const fields = Object.fromEntries(PLAYER_TITLES.map(({ key }) => [`title_${key}`, "1|"]));
  const saved = applyPlayerTitlesDialog(initial, { ...fields, buttonClicked: "Save" });
  assert.equal(saved.accepted, true);
  assert.equal(Object.values(saved.titles).every(Boolean), true);
  for (const buttonClicked of ["Cancel", "", undefined, "titles_profile", "unknown"]) {
    assert.equal(applyPlayerTitlesDialog(initial, { ...fields, buttonClicked }).accepted, false);
  }
  for (const bad of [undefined, "2", "yes", 1, "1|evil", "-1"]) {
    assert.equal(applyPlayerTitlesDialog(initial, { ...fields, buttonClicked: "Save", title_doctor: bad }).accepted, false);
  }
  assert.deepEqual(initial, createTitlePreferences({ legendary: true }));
  assert.deepEqual(applyPlayerTitlesDialog(initial, { buttonClicked: "titles_clear" }).titles, createTitlePreferences());
  assert.equal(isExactTitlePreferences(initial), true);
  assert.equal(isExactTitlePreferences({ ...initial, extra: false }), false);
  assert.equal(isExactTitlePreferences({ ...initial, doctor: 1 }), false);
  assert.match(buildPlayerTitlesDialog(initial), /title_legendary\|of Legend\|1\|/);
});

test("title selection persists privately; invalid or failed writes retain the saved selection", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-titles-"));
  try {
    const store = new LocalSandboxStore(directory);
    const path = join(directory, "title-preferences.json");
    assert.deepEqual(store.loadTitlePreferences(), createTitlePreferences());
    const titles = createTitlePreferences({ doctor: true, legendary: true, grow4good: true });
    store.saveTitlePreferences(titles);
    assert.deepEqual(new LocalSandboxStore(directory).loadTitlePreferences(), titles);
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.throws(() => store.saveTitlePreferences({ ...titles, doctor: 1 }), /Invalid/);
    mkdirSync(`${path}.tmp`);
    assert.throws(() => store.saveTitlePreferences(createTitlePreferences()), /EISDIR/);
    assert.deepEqual(store.loadTitlePreferences(), titles);
    writeFileSync(path, JSON.stringify({ schema: 1, titles: { ...titles, arbitrary: true } }));
    assert.throws(() => store.loadTitlePreferences(), /schema/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

const EXECUTABLE = `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test("private v5.55 client pins country callback, title tokens, reset semantics and Legendary icon suffix", { skip: !existsSync(EXECUTABLE) }, () => {
  const binary = readFileSync(EXECUTABLE);
  assert.equal(createHash("sha256").update(binary).digest("hex"), "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4");
  let arm;
  for (let i = 0; i < binary.readUInt32BE(4); i++) {
    const offset = 8 + i * 20;
    if (binary.readUInt32BE(offset) === 0x0100000c) arm = binary.subarray(binary.readUInt32BE(offset + 8), binary.readUInt32BE(offset + 8) + binary.readUInt32BE(offset + 12));
  }
  assert.ok(arm);
  const bytes = (offset, hex) => assert.equal(arm.subarray(offset, offset + hex.length / 2).toString("hex"), hex);
  bytes(0x9a9e18, "2800009008a12191"); // callback at 0x1009ad868
  bytes(0x9ad884, "2000c23c"); // first Variant string (index 1 at +0x20)
  bytes(0x9ad8b0, "2e4b0094"); // call country parser
  bytes(0x9c05ec, "1f0100f9"); // clear all old title flags before parsing
  bytes(0x9c0608, "aa2d8cd20a8fa9f2aacccef2aa8cedf2"); // "maxLevel"
  bytes(0x9c0618, "ab2d8c526b8eae72"); // "mast" + "er" at 0x9c0654
  bytes(0x9c0620, "8cec8d526c8cae72"); // "doct" + "or" at 0x9c0658
  bytes(0x9c0628, "8dec8d52cdedad72"); // "dono" + "r" at 0x9c0660
  bytes(0x9c0638, "8f8e8e524f28ac72706c8c525028ac72"); // "ttBa" and "ccBa"
  bytes(0x9c0654, "a24c8e52e34d8e52"); // "er", "or"
  bytes(0x9c07f0, "a42a1139"); // maxLevel flag -> avatar+0x344a
  bytes(0x9c084c, "a4361139"); // donor flag -> avatar+0x344d
  bytes(0x9c0870, "a42e1139"); // mentor flag -> avatar+0x344b
  bytes(0x9c08c8, "a4321139"); // doctor flag -> avatar+0x344c
  bytes(0x9c08d0, "a43a1139"); // content creator flag -> avatar+0x344e
  bytes(0x9c08d8, "a43e1139"); // TikTok creator flag -> avatar+0x344f
  bytes(0x9c09fc, "0ae48dd2ca0ca4f28aa9ccf2eaacecf2"); // " of Lege"
  bytes(0x9c0a10, "c88d8c52080cac72"); // "nd``"
  assert.equal(arm.subarray(0x135fc94, 0x135fc97).toString("ascii"), "lg\0");
  assert.equal(arm.subarray(0x135fe7e, 0x135fe82).toString("ascii"), "g4g\0");
});

test("world lock ownership and listed access color names without granting public or area-lock titles",()=>{
  const profile={displayName:"Ada Lab"};
  const lock={fg:242,flags:0,extra:{ownerUserID:2,accessIDs:[1,-120]}};
  const world={tiles:[lock]};
  assert.equal(titledPlayerName(profile,{}, {world}),"`^Ada Lab``");
  assert.equal(titledPlayerName(profile,{}, {world,playerUserID:2}),"`2Ada Lab``");
  for(const playerUserID of [3,0,-120,NaN])
    assert.equal(titledPlayerName(profile,{}, {world,playerUserID}),"`wAda Lab``");
  lock.flags=0x80;lock.extra.accessIDs=[];
  assert.equal(titledPlayerName(profile,{}, {world}),"`wAda Lab``");
  lock.fg=202;lock.extra.ownerUserID=1;
  assert.equal(titledPlayerName(profile,{}, {world}),"`wAda Lab``");
  assert.equal(profile.displayName,"Ada Lab");
});

test("world colors compose with Legendary, Dr. and temporary title suppression",()=>{
  const profile={displayName:"Ada Lab"},world={tiles:[{fg:242,extra:{ownerUserID:1,accessIDs:[]}}]};
  const selected=createTitlePreferences({doctor:true,legendary:true});
  assert.equal(titledPlayerName(profile,{legendary:true},{world}),"`2Ada Lab of Legend``");
  assert.equal(titledPlayerName(profile,selected,{world}),"`4Dr. Ada Lab of Legend``");
  const effect=activateTemporaryEffect(new Map(),{id:676,type:8},{nowMs:1000});
  assert.equal(titledPlayerName(profile,effectiveTitlePreferences(selected,effect.effects,{nowMs:1001}),{world}),"`2Ada Lab``");
  assert.equal(titledPlayerName(profile,effectiveTitlePreferences(selected,effect.effects,{nowMs:effect.expiresAt}),{world}),"`4Dr. Ada Lab of Legend``");
});
