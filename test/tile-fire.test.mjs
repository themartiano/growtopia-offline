import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, applyTimedTilePunch, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import { stageTargetedTileConsumable } from "../src/targeted-consumables.mjs";
import { extinguishTile, MAX_WORLD_FIRES } from "../src/tile-fire.mjs";
import { applyWaterBucket, tileEnvironmentFlags } from "../src/tile-water.mjs";
import { stageDoorMove } from "../src/door-mover.mjs";
import { findDoorArrival } from "../src/interactive-tiles.mjs";
import { buildSeedSpliceRecipeLookup, SEED_SPLICE_RECIPES } from "../src/seed-splice-recipes.mjs";
import { applySeedSplice } from "../src/seed-splicing.mjs";

const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const item = (id) => lookup.byID.get(id);
const fixture = () => LocalWorld.create("FIRE", 20, 20, { itemLookup: lookup });
const use = (world, inventory = new Map([[3062, 2]])) => stageTargetedTileConsumable(world, inventory, item(3062), 3, 3);

test("Pocket Lighter ignites foreground or background, preserves finishes and consumes once", () => {
  assert.equal(item(3062).name, "Pocket Lighter");
  for (const fg of [0, 2]) {
    const world = fixture();
    const tile = world.tileAt(3, 3);
    Object.assign(tile, { fg, bg: 14, flags: fg ? 0x2800 : 0x2000 });
    const before = structuredClone(world.toJSON());
    const inventory = new Map([[3062, 2]]);
    const result = use(world, inventory);
    assert.equal(result.accepted, true);
    assert.equal(result.reason, "fire-started");
    assert.deepEqual(result.world.tileAt(3, 3), { ...tile, flags: tile.flags | 0x1000 });
    assert.equal(result.inventory.get(3062), 1);
    assert.equal(sanitizeBasicWorld(result.world, lookup), 0);
    assert.equal(result.world.serializeTile(3, 3).readUInt16LE(6), tile.flags | 0x1000);
    assert.equal(use(result.world, result.inventory).reason, "already-burning");
    assert.deepEqual(world.toJSON(), before);
    assert.equal(inventory.get(3062), 2);
  }
});

test("empty, wet, burning, unowned and capped ignition attempts leave supplies and world unchanged", () => {
  for (const [fg, flags, amount, reason] of [[0, 0, 2, "fire-needs-block"], [2, 0x400, 2, "fire-target-wet"], [2, 0x1000, 2, "already-burning"], [2, 0, 0, "consumable-not-owned"]]) {
    const world = fixture();
    Object.assign(world.tileAt(3, 3), { fg, flags });
    const before = structuredClone(world.toJSON());
    const inventory = new Map([[3062, amount]]);
    assert.equal(use(world, inventory).reason, reason);
    assert.deepEqual(world.toJSON(), before);
    assert.equal(inventory.get(3062), amount);
  }
  const world = fixture();
  const target = world.tileAt(3, 3);
  target.fg = 2;
  const others = world.tiles.filter((tile) => tile !== target);
  for (const tile of others.slice(0, MAX_WORLD_FIRES - 1)) tile.flags |= 0x1000;
  const last = use(world);
  assert.equal(last.accepted, true);
  others[MAX_WORLD_FIRES - 1].flags |= 0x1000;
  assert.equal(use(world).reason, "world-fire-limit");
});

test("empty Highly Combustible Box becomes Combusted Box; unknown contents remain protected", () => {
  const world = fixture();
  const tile = world.tileAt(3, 3);
  applyBasicTileAction(tile, item(3090), { world });
  Object.assign(tile, { bg: 14, flags: 0x2860 });
  const result = use(world, new Map([[3062, 1]]));
  assert.equal(result.accepted, true);
  assert.equal(result.inventory.has(3062), false);
  assert.deepEqual(result.world.tileAt(3, 3), { ...tile, fg: 3128, flags: 0x3820 });
  assert.equal(sanitizeBasicWorld(result.world, lookup), 0);
  tile.extra = { contents: [{ itemID: 2, amount: 10 }] };
  const before = structuredClone(world.toJSON());
  assert.equal(use(world).reason, "combustible-contents-unsupported");
  assert.deepEqual(world.toJSON(), before);
});

test("all protected catalogue families and Ultra Pinata reject ignition without consuming supplies", () => {
  const protectedItems = [...lookup.byID.values()].filter((entry) => [2, 3, 13, 15, 26, 27, 43, 52, 101].includes(entry.type) || entry.id === 718);
  assert.ok(protectedItems.length > 100);
  for (const entry of protectedItems) {
    const world = fixture();
    Object.assign(world.tileAt(3, 3), { fg: entry.id, bg: 14 });
    const before = structuredClone(world.toJSON());
    const inventory = new Map([[3062, 2]]);
    assert.equal(use(world, inventory).reason, "fire-target-protected", entry.name);
    assert.deepEqual(world.toJSON(), before);
    assert.equal(inventory.get(3062), 2);
  }
});

test("checkpoint and team flag footing is protected using the displayed layer without row wrap", () => {
  for (const entry of [...lookup.byID.values()].filter((entry) => [27, 52].includes(entry.type))) {
    for (const layer of ["fg", "bg"]) {
      const world = fixture();
      world.tileAt(3, 3).fg = 2;
      world.tileAt(3, 2)[layer] = entry.id;
      const before = structuredClone(world.toJSON());
      const inventory = new Map([[3062, 2]]);
      assert.equal(use(world, inventory).reason, "fire-below-spawn", `${entry.name} ${layer}`);
      assert.deepEqual(world.toJSON(), before);
      assert.equal(inventory.get(3062), 2);
      world.tileAt(3, 2).fg = 2;
      assert.equal(use(world).accepted, true);
    }
  }
  const world = fixture();
  world.tileAt(0, 0).fg = 2;
  assert.equal(stageTargetedTileConsumable(world, new Map([[3062, 1]]), item(3062), 0, 0).accepted, true);
});

test("Pocket Lighter still ignites ordinary tiles in another player's locked world", () => {
  assert.match(item(3062).description, /whether you own it or not/u);
  const world = fixture();
  applyBasicTileAction(world.tileAt(7, 3), item(242), { world, playerUserID: 99 });
  world.tileAt(3, 3).fg = 2;
  assert.equal(use(world).accepted, true);
});

test("water and hose extinguishing preserve contents without adding water or repeating an effect", () => {
  for (const extinguish of [extinguishTile, (tile) => applyWaterBucket(tile, item(822)).reason === "fire-extinguished"]) {
    const tile = { fg: 20, bg: 14, parent: 9, flags: 0x3820, extra: { text: "Keep" } };
    const before = structuredClone(tile);
    assert.equal(extinguish(tile), true);
    assert.deepEqual(tile, { ...before, flags: 0x2820 });
  }
  const tile = { fg: 2, bg: 14, parent: 0, flags: 0x1000 };
  assert.equal(extinguishTile(tile), true);
  assert.equal(extinguishTile(tile), false);
  assert.equal(tileEnvironmentFlags(0x1400), 0x400);
  const world = fixture();
  Object.assign(world.tileAt(3, 3), { fg: 2, flags: 0x1400 });
  sanitizeBasicWorld(world, lookup);
  assert.equal(world.tileAt(3, 3).flags, 0x400);
});

test("fire stays in its tile layer across building, breaking, tree splicing and harvesting", () => {
  for (const id of [2, 3, 6, 8, 14, 20, 242, 866, 3200]) {
    const world = fixture();
    const tile = world.tileAt(3, 3);
    tile.flags = 0x1000;
    applyBasicTileAction(tile, item(id), { world });
    assert.ok(tile.flags & 0x1000, `place ${id}`);
    assert.equal(sanitizeBasicWorld(world, lookup), 0);
    applyBasicTileAction(tile, item(18), { world });
    assert.ok(tile.flags & 0x1000, `break ${id}`);
  }
  const world = fixture();
  const tile = world.tileAt(3, 3);
  tile.flags = 0x1000;
  const nowMs = 1_000_000;
  const { ingredientSeedID1: first, ingredientSeedID2: second, resultSeedID: result } = SEED_SPLICE_RECIPES[0];
  applyBasicTileAction(tile, item(first), { world, nowMs });
  assert.equal(applySeedSplice(tile, item(second), { itemLookup: lookup, recipeLookup: buildSeedSpliceRecipeLookup(lookup), nowMs }).changed, true);
  assert.ok(tile.flags & 0x1000);
  assert.equal(applyTimedTilePunch(tile, item(result), { nowMs: nowMs + item(result).growTime * 1000 + 1, acceptSeedReward: () => ({ accepted: true }) }).changed, true);
  assert.equal(tile.fg, 0);
  assert.equal(tile.flags, 0x1000);
  assert.equal(sanitizeBasicWorld(world, lookup), 0);
  assert.equal(world.serializeTile(3, 3).toString("hex"), "0000000000000010");
});

test("Door Mover leaves source and destination fire at its original coordinates", () => {
  const world = fixture();
  applyBasicTileAction(world.tileAt(3, 3), item(242), { world });
  const old = findDoorArrival(world);
  const coordinates = [[old.x, old.y], [old.x, old.y + 1], [7, 3], [7, 4]];
  for (const [x, y] of coordinates) world.tileAt(x, y).flags |= 0x1000;
  const move = stageDoorMove(world, item(1404), 7, 3);
  assert.equal(move.accepted, true);
  assert.equal(sanitizeBasicWorld(move.world, lookup), 0);
  for (const [x, y] of coordinates) assert.equal(move.world.tileAt(x, y).flags, 0x1000);
});

test("interrupted fire transactions recover one ignition and one lighter consumption", () => {
  for (const blockedName of [".pending-world-player.json.tmp", "player.json.tmp"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-fire-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup: lookup });
      const world = fixture();
      world.tileAt(3, 3).fg = 2;
      store.saveWorld(world);
      store.saveInventory(new Map([[3062, 1]]));
      const player = store.loadPlayerState();
      const staged = use(world, player.inventory);
      const blocked = join(directory, blockedName);
      mkdirSync(blocked);
      assert.throws(() => store.saveWorldAndPlayerState(staged.world, { ...player, inventory: staged.inventory }));
      assert.equal(world.tileAt(3, 3).flags, 0);
      assert.equal(player.inventory.get(3062), 1);
      rmSync(blocked, { recursive: true });
      const recovered = new LocalSandboxStore(directory, { itemLookup: lookup });
      const committed = blockedName === "player.json.tmp";
      assert.equal(recovered.recoverPendingTransaction().recovered, committed);
      assert.equal(recovered.loadWorld(world.name).tileAt(3, 3).flags, committed ? 0x1000 : 0);
      assert.equal(recovered.loadPlayerState().inventory.has(3062), !committed);
      if (!committed) recovered.saveWorldAndPlayerState(staged.world, { ...player, inventory: staged.inventory });
      const restarted = new LocalSandboxStore(directory, { itemLookup: lookup });
      assert.equal(restarted.recoverPendingTransaction().recovered, false);
      assert.equal(restarted.loadWorld(world.name).tileAt(3, 3).flags, 0x1000);
      assert.equal(restarted.loadPlayerState().inventory.has(3062), false);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
