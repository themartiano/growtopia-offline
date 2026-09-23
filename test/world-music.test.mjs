import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { createWorldLockExtra, serializeWorldLockExtra, WORLD_LOCK_STYLE_ITEM_IDS } from "../src/tile-extra.mjs";
import { buildWorldLockDialog, applyWorldLockDialogReturn } from "../src/interactive-tiles.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { worldMusicSettings } from "../src/world-music.mjs";

function fixture(id = 242) {
  const world = LocalWorld.create("MUSICSETTINGS");
  Object.assign(world.tileAt(4, 0), { fg: id, flags: 0, extra: createWorldLockExtra({ ownerUserID: 7, accessIDs: [9, -100], settings: 0xc1 }) });
  return world;
}
const fields = { dialog_name: "lock_edit", tilex: "4", tiley: "0", checkbox_public: "0", tempo: "160", checkbox_disable_music: "1", checkbox_disable_music_render: "1" };

test("all world-lock styles expose and persist owner music settings without changing access or other bits", () => {
  for (const id of WORLD_LOCK_STYLE_ITEM_IDS) {
    const world = fixture(id), tile = world.tileAt(4, 0);
    assert.match(buildWorldLockDialog(tile, 4, 0, "Lock", { playerUserID: 7 }), /tempo\|Music BPM \(20-200\)\|100\|/);
    const result = applyWorldLockDialogReturn(world, fields, { playerUserID: 7 });
    assert.equal(result.changed, true); assert.equal(result.accepted, true);
    assert.deepEqual(tile.extra, { settings: 0xf1, ownerUserID: 7, accessIDs: [9, -160], minimumEntryLevel: 0, worldTimer: 0 });
    assert.deepEqual(worldMusicSettings(tile.extra), { bpm: 160, disabled: true, hidden: true });
    assert.equal(serializeWorldLockExtra(tile.extra).toString("hex"), "03f107000000020000000900000060ffffff0000000000000000");
    assert.equal(applyWorldLockDialogReturn(world, fields, { playerUserID: 7 }).changed, false);
    const enabled = applyWorldLockDialogReturn(world, { ...fields, checkbox_disable_music: "0", checkbox_disable_music_render: "0" }, { playerUserID: 7 });
    assert.equal(enabled.changed, true); assert.equal(tile.extra.settings, 0xc1);
  }
});

test("visitors, listed admins and cancelled dialogs cannot change music; area locks have no music controls", () => {
  const world = fixture(), original = structuredClone(world.toJSON());
  for (const playerUserID of [1, 9]) {
    assert.doesNotMatch(buildWorldLockDialog(world.tileAt(4, 0), 4, 0, "Lock", { playerUserID }), /tempo|checkbox_disable_music/);
    assert.equal(applyWorldLockDialogReturn(world, fields, { playerUserID }).reason, "lock-owner-required");
  }
  for (const buttonClicked of ["Cancel", "Close"]) assert.equal(applyWorldLockDialogReturn(world, { ...fields, buttonClicked }, { playerUserID: 7 }).changed, false);
  assert.deepEqual(world.toJSON(), original);
  for (const id of [202, 204, 206, 4994]) {
    const area = fixture(id), tile = area.tileAt(4, 0), extra = structuredClone(tile.extra);
    assert.doesNotMatch(buildWorldLockDialog(tile, 4, 0, "Area", { playerUserID: 7 }), /tempo|checkbox_disable_music/);
    applyWorldLockDialogReturn(area, fields, { playerUserID: 7 });
    assert.deepEqual(tile.extra, extra);
  }
});

test("malformed music fields reject the entire edit; boundaries and trailing dialog delimiters work", () => {
  for (const invalid of ["", "19", "201", "-100", "120.5", "1e2", "100|injected", " 100", "NaN"]) {
    const world = fixture(), before = world.toJSON();
    const result = applyWorldLockDialogReturn(world, { ...fields, checkbox_public: "1", tempo: invalid }, { playerUserID: 7 });
    assert.equal(result.reason, "invalid-music-settings", invalid); assert.deepEqual(world.toJSON(), before);
  }
  for (const field of ["checkbox_disable_music", "checkbox_disable_music_render"]) for (const value of ["2", "true", "1|x"]) {
    const world = fixture(), before = world.toJSON();
    assert.equal(applyWorldLockDialogReturn(world, { ...fields, [field]: value }, { playerUserID: 7 }).accepted, false);
    assert.deepEqual(world.toJSON(), before);
  }
  for (const tempo of ["20", "200|", "100||"]) {
    const world = fixture();
    assert.equal(applyWorldLockDialogReturn(world, { ...fields, tempo }, { playerUserID: 7 }).accepted, true);
    assert.equal(worldMusicSettings(world.tileAt(4, 0).extra).bpm, parseInt(tempo));
  }
});

test("tempo-only changes stage independently, survive reload and preserve omitted settings", t => {
  const directory = mkdtempSync(join(tmpdir(), "music-settings-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const store = new LocalSandboxStore(directory), world = fixture();
  const result = stageInteractiveDialogReturn(world, { dialog_name: "lock_edit", tilex: "4", tiley: "0", checkbox_public: "0", tempo: "80" }, { playerUserID: 7 });
  assert.equal(result.changed, true); assert.equal(worldMusicSettings(world.tileAt(4, 0).extra).bpm, 100);
  store.saveWorld(result.world);
  const restored = new LocalSandboxStore(directory).loadWorld(world.name);
  assert.deepEqual(worldMusicSettings(restored.tileAt(4, 0).extra), { bpm: 80, disabled: false, hidden: false });
  const before = structuredClone(restored.tileAt(4, 0).extra);
  applyWorldLockDialogReturn(restored, { tilex: "4", tiley: "0", checkbox_public: "1" }, { playerUserID: 7 });
  assert.deepEqual(restored.tileAt(4, 0).extra, before);
  assert.deepEqual(worldMusicSettings(createWorldLockExtra()), { bpm: 100, disabled: false, hidden: false });
});
