import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { LOCK_ITEM_IDS } from "../src/tile-extra.mjs";
import { lockPlacementKind } from "../src/lock-behavior.mjs";
import { ownsLock, tileBuildPermission } from "../src/lock-permissions.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { stageOwnedPlacement } from "../src/owned-placement.mjs";
import { stageOwnedDoorMove } from "../src/door-mover.mjs";
import { applyRectangleEdit, parseFillArguments } from "../src/world-edit.mjs";

const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(
  new URL("../runtime/items-v5.33-osx.dat", import.meta.url),
)).items);
const item = id => itemLookup.byID.get(id);
const createWorld = () => LocalWorld.create("ACTORLOCKS", 40, 24, { itemLookup });
const placeableLocks = [...LOCK_ITEM_IDS].filter(id => ["world", "area"].includes(lockPlacementKind(id)));

test("all placeable locks record the acting player's ownership and consume only that inventory", () => {
  assert.ok(placeableLocks.includes(242) && placeableLocks.includes(202));
  for (const id of placeableLocks) {
    for (const playerUserID of [2, 73]) {
      const count = Math.min(2, item(id).maxAmount);
      const world = createWorld(), inventory = new Map([[id, count]]);
      const before = structuredClone(world.toJSON());
      const placed = stageOwnedPlacement(world, inventory, item(id), 3, 0, { playerUserID });
      assert.equal(placed.changed, true, `${id}/${playerUserID}`);
      assert.equal(placed.ownerUserID, playerUserID);
      assert.equal(placed.world.tileAt(3, 0).extra.ownerUserID, playerUserID);
      assert.equal(ownsLock(placed.world.tileAt(3, 0), playerUserID), true);
      assert.equal(ownsLock(placed.world.tileAt(3, 0), 1), false);
      assert.equal(placed.inventory.get(id) ?? 0, count - 1);
      assert.equal(inventory.get(id), count);
      assert.deepEqual(world.toJSON(), before);
      const loaded = LocalWorld.fromJSON(placed.world.toJSON(), { itemLookup });
      assert.equal(loaded.tileAt(3, 0).extra.ownerUserID, playerUserID);
      for (const actor of [1, playerUserID]) {
        assert.equal(tileBuildPermission(loaded, loaded.tileAt(3, 0), {
          operation: "break", playerUserID: actor, itemLookup,
        }).accepted, actor === playerUserID);
      }
    }
  }
});

test("invalid identities cannot create ownerless locks through owned or direct placement", () => {
  for (const playerUserID of [0, -1, 1.5, "2", null, NaN, 0x80000000]) {
    const world = createWorld(), before = structuredClone(world.toJSON());
    const inventory = new Map([[242, 1]]);
    const direct = applyBasicTileAction(world.tileAt(3, 0), item(242), { world, playerUserID });
    assert.equal(direct.reason, "invalid-lock-owner");
    const owned = stageOwnedPlacement(world, inventory, item(242), 3, 0, { playerUserID });
    assert.equal(owned.changed, false);
    assert.equal(owned.inventory, undefined);
    assert.deepEqual(world.toJSON(), before);
    assert.equal(inventory.get(242), 1);
  }
});

test("another identity cannot capture area locks by adding a World Lock", () => {
  const world = createWorld();
  const area = stageOwnedPlacement(world, new Map([[202, 1]]), item(202), 3, 0, { playerUserID: 73 });
  assert.equal(area.changed, true);
  const inventory = new Map([[242, 1]]), before = area.world.toJSON();
  for (const playerUserID of [1, 2]) {
    const rejected = stageOwnedPlacement(area.world, inventory, item(242), 35, 0, { playerUserID });
    assert.equal(rejected.reason, "other-lock-owner");
    assert.equal(rejected.inventory, undefined);
    assert.deepEqual(area.world.toJSON(), before);
  }
  const ownWorld = stageOwnedPlacement(area.world, inventory, item(242), 35, 0, { playerUserID: 73 });
  assert.equal(ownWorld.changed, true);
  assert.equal(ownWorld.world.tileAt(35, 0).extra.ownerUserID, 73);
});

test("creative rectangle placement assigns the acting owner without changing existing lock owners", () => {
  const world = createWorld();
  const rectangle = parseFillArguments(world, "242 3 0 3 0");
  const result = applyRectangleEdit(world, rectangle, item(242), { playerUserID: 73 });
  assert.equal(result.changedTileIndices.length, 1);
  assert.equal(world.tileAt(3, 0).extra.ownerUserID, 73);
  const repeated = applyRectangleEdit(world, rectangle, item(242), { playerUserID: 2 });
  assert.deepEqual(repeated.changedTileIndices, []);
  assert.equal(world.tileAt(3, 0).extra.ownerUserID, 73);
});

test("Door Mover checks the acting world's owner and persists only that player's cost", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-actor-door-"));
  try {
    const root = new LocalSandboxStore(directory, { itemLookup }), owner = root.forPlayer(73);
    root.savePlayerState(new Map([[1404, 20]]), {}, {}, null, {}, 100);
    owner.savePlayerState(new Map([[1404, 2]]), {}, {}, null, {}, 200);
    const world = createWorld();
    assert.equal(applyBasicTileAction(world.tileAt(3, 0), item(242), { world, playerUserID: 73 }).changed, true);
    // Listed access and public access still do not confer world ownership.
    world.tileAt(3, 0).extra.accessIDs = [2];
    world.tileAt(3, 0).flags |= 0x80;
    const before = world.toJSON(), inventory = owner.loadPlayerState().inventory;
    for (const playerUserID of [1, 2, 0, null]) {
      assert.equal(stageOwnedDoorMove(world, inventory, item(1404), 10, 2, { playerUserID }).reason, "world-lock-required");
      assert.deepEqual(world.toJSON(), before);
    }
    const moved = stageOwnedDoorMove(world, inventory, item(1404), 10, 2, { playerUserID: 73 });
    assert.equal(moved.accepted, true);
    assert.equal(moved.inventory.get(1404), 1);
    owner.saveWorldAndPlayerState(moved.world, { ...owner.loadPlayerState(), inventory: moved.inventory });
    const restarted = new LocalSandboxStore(directory, { itemLookup });
    assert.equal(restarted.loadWorld(world.name).tileAt(10, 2).fg, 6);
    assert.equal(restarted.loadWorld(world.name).tileAt(3, 0).extra.ownerUserID, 73);
    assert.equal(restarted.loadPlayerState().inventory.get(1404), 20);
    assert.equal(restarted.forPlayer(73).loadPlayerState().inventory.get(1404), 1);
    assert.equal(restarted.loadPlayerState().gems, 100);
    assert.equal(restarted.forPlayer(73).loadPlayerState().gems, 200);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
