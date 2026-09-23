import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { applyDoorDialogReturn, applySignDialogReturn, applyWorldLockDialogReturn, buildDoorDialog, buildSignDialog, buildWorldLockDialog } from "../src/interactive-tiles.mjs";
import { tileBuildPermission, tileEditPermission } from "../src/lock-permissions.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { PRESET_IMPORT_OWNER_USER_ID, mayClaimPresetWorld, stagePresetWorldClaim } from "../src/preset-worlds.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { stageOrdinaryFistBreak } from "../src/loot-transactions.mjs";
import { planMechanicalPunch } from "../src/mechanical-interactions.mjs";
import { stageMagicEggPlacement, stageMagicEggSplice } from "../src/magic-egg.mjs";
import { stageOwnedGrowSpray } from "../src/grow-sprays.mjs";
import { stageSmithing } from "../src/smithing.mjs";
import { stageTargetedTileConsumable } from "../src/targeted-consumables.mjs";

const itemLookup = buildItemLookup(decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
).items);

function lockedWorld(name = "PARKOUR") {
  const world = LocalWorld.create(name, 40, 24, { itemLookup });
  applyBasicTileAction(world.tileAt(4, 2), itemLookup.byID.get(2408), { world });
  Object.assign(world.tileAt(4, 2).extra, { ownerUserID: 77, accessIDs: [2] });
  world.tileAt(4, 2).flags |= 0x80;
  return world;
}

test("preset and ordinary worlds both honor private, listed and public permissions", () => {
  for (const name of ["PARKOUR", "ORDINARY"]) {
    const world = lockedWorld(name), lock = world.tileAt(4, 2), target = world.tileAt(8, 2);
    lock.flags &= ~0x80;
    for (const operation of ["place", "break"]) {
      assert.equal(tileBuildPermission(world, target, { playerUserID: 3, operation }).accepted, false);
      assert.equal(tileBuildPermission(world, target, { playerUserID: 77, operation }).accepted, true);
      assert.equal(tileBuildPermission(world, target, { playerUserID: 2, operation }).accepted, true);
    }
    assert.equal(tileEditPermission(world, target, { playerUserID: 3 }).accepted, false);
    lock.flags |= 0x80;
    for (const operation of ["place", "break"]) {
      assert.equal(tileBuildPermission(world, target, { playerUserID: 3, operation }).accepted, true);
      assert.equal(tileBuildPermission(world, lock, { playerUserID: 3, operation }).accepted, false);
    }
    assert.equal(tileEditPermission(world, target, { playerUserID: 3 }).accepted, true);
  }
});

test("only a preset main World Lock offers and accepts local ownership transfer", () => {
  const world = lockedWorld();
  const lock = world.tileAt(4, 2);
  lock.extra.ownerUserID = PRESET_IMPORT_OWNER_USER_ID;
  lock.extra.accessIDs = [];
  world.presetClaimed = false;
  assert.equal(mayClaimPresetWorld(world), true);
  const dialog = buildWorldLockDialog(lock, 4, 2, "Emerald Lock", {
    world,
    playerUserID: 2,
    allowPresetClaim: true,
  });
  assert.match(dialog, /add_button\|claim_preset_world\|Take ownership\|/u);
  assert.doesNotMatch(buildWorldLockDialog(lock, 4, 2, "Emerald Lock", { world, playerUserID: 2 }), /claim_preset_world/u);

  const before = structuredClone(world.toJSON());
  const result = stagePresetWorldClaim(world, 4, 2, 2);
  assert.equal(result.accepted, true);
  assert.equal(result.world.tileAt(4, 2).extra.ownerUserID, 2);
  assert.equal(result.world.presetClaimed, true);
  assert.deepEqual(result.world.tileAt(4, 2).extra.accessIDs, []);
  assert.equal(result.world.tileAt(4, 2).flags & 0x80, 0);
  assert.deepEqual(world.toJSON(), before);
  assert.equal(tileBuildPermission(result.world, result.world.tileAt(8, 2), { playerUserID: 2, operation: "break" }).accepted, true);
  assert.equal(stagePresetWorldClaim(world, 5, 2, 2).reason, "not-preset-world-lock");
  assert.equal(stagePresetWorldClaim(result.world, 4, 2, 3).reason, "preset-already-claimed");
  assert.equal(stagePresetWorldClaim(lockedWorld("ORDINARY"), 4, 2, 2).reason, "not-preset-world");
});

test("legacy imported ownership migrates once and an explicit claim cannot be taken again", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-preset-owner-"));
  try {
    const oldPreset = lockedWorld();
    oldPreset.tileAt(4, 2).extra.ownerUserID = 1;
    oldPreset.tileAt(4, 2).extra.accessIDs = [];
    new LocalSandboxStore(directory, { itemLookup }).saveWorld(oldPreset);
    const store = new LocalSandboxStore(directory, { itemLookup });
    const unclaimed = store.loadWorld("PARKOUR");
    assert.equal(unclaimed.presetClaimed, false);
    assert.equal(existsSync(join(directory, "worlds", "PARKOUR.json.pre-preset-owner.json")), true);
    assert.equal(unclaimed.tileAt(4, 2).extra.ownerUserID, PRESET_IMPORT_OWNER_USER_ID);
    assert.equal(tileBuildPermission(unclaimed, unclaimed.tileAt(8, 2), { playerUserID: 1, operation: "break" }).accepted, true, "public flag still permits public breaking");
    unclaimed.tileAt(4, 2).flags &= ~0x80;
    assert.equal(tileBuildPermission(unclaimed, unclaimed.tileAt(8, 2), { playerUserID: 1, operation: "break" }).accepted, false);
    const claimed = stagePresetWorldClaim(unclaimed, 4, 2, 1);
    assert.equal(claimed.accepted, true);
    store.saveWorld(claimed.world);
    const reloaded = new LocalSandboxStore(directory, { itemLookup }).loadWorld("PARKOUR");
    assert.equal(reloaded.presetClaimed, true);
    assert.equal(reloaded.tileAt(4, 2).extra.ownerUserID, 1);
    assert.equal(stagePresetWorldClaim(reloaded, 4, 2, 2).reason, "preset-already-claimed");

    const previouslyClaimed = lockedWorld("BLARNEY1");
    new LocalSandboxStore(directory, { itemLookup }).saveWorld(previouslyClaimed);
    const kept = new LocalSandboxStore(directory, { itemLookup }).loadWorld("BLARNEY1");
    assert.equal(kept.presetClaimed, true);
    assert.equal(kept.tileAt(4, 2).extra.ownerUserID, 77);
    assert.equal(stagePresetWorldClaim(kept, 4, 2, 3).reason, "preset-already-claimed");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("unclaimed presets block edits; co-owners and public access work without granting lock ownership", () => {
  const world = LocalWorld.create("PARKOUR", 40, 24, { itemLookup });
  for (const [x, y, id] of [[8, 2, 2], [9, 2, 20], [10, 2, 12], [11, 2, 226]]) {
    assert.equal(applyBasicTileAction(world.tileAt(x, y), itemLookup.byID.get(id), { world }).changed, true);
  }
  assert.equal(applyBasicTileAction(world.tileAt(4, 2), itemLookup.byID.get(2408), { world }).changed, true);
  const lock = world.tileAt(4, 2);
  lock.extra.ownerUserID = PRESET_IMPORT_OWNER_USER_ID;
  world.presetClaimed = false;
  const dirt = world.tileAt(8, 2), sign = world.tileAt(9, 2), door = world.tileAt(10, 2), jammer = world.tileAt(11, 2);
  const signFields = { tilex: "9", tiley: "2", sign_text: "Changed" };
  const doorFields = { tilex: "10", tiley: "2", door_name: "Changed", door_target: "", door_id: "", checkbox_locked: "1" };
  const before = structuredClone(world.toJSON());
  assert.equal(stageOrdinaryFistBreak(world, 8, 2, itemLookup.byID.get(18), itemLookup, { playerUserID: 2 }).changed, false);
  assert.match(buildSignDialog(sign, 9, 2, "Sign", { world, playerUserID: 2 }), /need lock access/u);
  assert.match(buildDoorDialog(door, 10, 2, "Door", { world, playerUserID: 2 }), /need lock access/u);
  assert.equal(applySignDialogReturn(world, signFields, { playerUserID: 2 }).accepted, false);
  assert.equal(applyDoorDialogReturn(world, doorFields, { playerUserID: 2 }).accepted, false);
  assert.equal(planMechanicalPunch(world, jammer, itemLookup.byID.get(226), null, {}, { playerUserID: 2 }).accepted, false);
  assert.deepEqual(world.toJSON(), before);

  lock.extra.accessIDs = [2];
  assert.equal(tileBuildPermission(world, dirt, { playerUserID: 2, operation: "break" }).accepted, true);
  assert.equal(applySignDialogReturn(world, signFields, { playerUserID: 2 }).accepted, true);
  assert.equal(applyDoorDialogReturn(world, doorFields, { playerUserID: 2 }).accepted, true);
  assert.equal(planMechanicalPunch(world, jammer, itemLookup.byID.get(226), null, {}, { playerUserID: 2 }).accepted, true);
  assert.equal(tileBuildPermission(world, lock, { playerUserID: 2, operation: "break" }).accepted, false);
  assert.equal(applyWorldLockDialogReturn(world, { tilex: "4", tiley: "2", checkbox_public: "1" }, { playerUserID: 2 }).accepted, false);

  lock.extra.accessIDs = [];
  lock.flags |= 0x80;
  assert.equal(tileBuildPermission(world, dirt, { playerUserID: 3, operation: "break" }).accepted, true);
  assert.equal(tileEditPermission(world, sign, { playerUserID: 3 }).accepted, true);
  assert.equal(planMechanicalPunch(world, jammer, itemLookup.byID.get(226), null, {}, { playerUserID: 3 }).accepted, true);
  assert.equal(tileBuildPermission(world, lock, { playerUserID: 3, operation: "break" }).accepted, false);
});

test("private preset locks also reject item-driven tile changes without spending supplies", () => {
  const world = LocalWorld.create("PARKOUR", 40, 24, { itemLookup });
  Object.assign(world.tileAt(8, 2), { fg: 10, bg: 14 });
  Object.assign(world.tileAt(9, 2), { fg: 0, bg: 0 });
  Object.assign(world.tileAt(9, 3), { fg: 2, bg: 14 });
  Object.assign(world.tileAt(10, 2), { fg: 543, extra: { kind: "seed", placedAtMs: 1_000, fruitCount: 4, willSpawnSeed: true } });
  Object.assign(world.tileAt(11, 2), { fg: 3160 });
  applyBasicTileAction(world.tileAt(4, 2), itemLookup.byID.get(2408), { world });
  world.tileAt(4, 2).extra.ownerUserID = PRESET_IMPORT_OWNER_USER_ID;
  world.presetClaimed = false;
  const inventory = new Map([[3400, 1], [611, 1], [228, 1], [3196, 1]]);
  const before = structuredClone(world.toJSON());
  assert.equal(stageTargetedTileConsumable(world, inventory, itemLookup.byID.get(3400), 8, 2, { playerUserID: 2 }).reason, "tile-access-required");
  assert.equal(stageMagicEggPlacement(world, inventory, 9, 2, { playerUserID: 2 }).reason, "tile-access-required");
  assert.equal(stageMagicEggSplice(world, inventory, 10, 2, { playerUserID: 2 }).reason, "tile-access-required");
  assert.equal(stageOwnedGrowSpray(world, inventory, itemLookup.byID.get(228), 10, 2, { playerUserID: 2 }).reason, "tile-access-required");
  assert.equal(stageSmithing(world, inventory, {}, itemLookup.byID.get(3196), 11, 2, { playerUserID: 2 }).reason, "tile-edit-access-required");
  assert.deepEqual(world.toJSON(), before);
  assert.deepEqual(inventory, new Map([[3400, 1], [611, 1], [228, 1], [3196, 1]]));
});
