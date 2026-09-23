import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { buildWorldLockDialog } from "../src/interactive-tiles.mjs";
import { tileBuildPermission, tileEditPermission } from "../src/lock-permissions.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { stagePresetWorldClaim } from "../src/preset-worlds.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";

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
  assert.deepEqual(result.world.tileAt(4, 2).extra.accessIDs, []);
  assert.equal(result.world.tileAt(4, 2).flags & 0x80, 0);
  assert.deepEqual(world.toJSON(), before);
  assert.equal(tileBuildPermission(result.world, result.world.tileAt(8, 2), { playerUserID: 2, operation: "break" }).accepted, true);
  assert.equal(stagePresetWorldClaim(world, 5, 2, 2).reason, "not-preset-world-lock");
  assert.equal(stagePresetWorldClaim(lockedWorld("ORDINARY"), 4, 2, 2).reason, "not-preset-world");
});
