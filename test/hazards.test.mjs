import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import {
  DEATH_SPIKES_ITEM_ID,
  DEADLY_BLOCK_ITEM_TYPE,
  findDeadlyHazard,
  isDeadlyBlockItem,
  overlappingAvatarTiles,
  tryStartDeathCooldown,
} from "../src/hazards.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));
const itemLookup = { byID };

test("all 28 pinned type-6 blocks are the strict instant-death family", () => {
  const deadly = catalogue.items.filter((item) => isDeadlyBlockItem(item));
  assert.equal(deadly.length, 28);
  assert.ok(deadly.every((item) => item.type === DEADLY_BLOCK_ITEM_TYPE));
  assert.equal(byID.get(162).name, "Death Spikes");
  assert.equal(DEATH_SPIKES_ITEM_ID, 162);
  assert.equal(isDeadlyBlockItem(byID.get(4)), false);
  assert.equal(isDeadlyBlockItem(byID.get(330)), false);
});

test("the 20x30 avatar rectangle does not count a merely touching edge", () => {
  const world = LocalWorld.create("HAZARDRECT", 10, 10, { itemLookup });
  assert.deepEqual(
    overlappingAvatarTiles(world, 12, 2).map(({ x, y }) => [x, y]),
    [[0, 0]],
  );
  assert.deepEqual(
    overlappingAvatarTiles(world, 12.001, 2).map(({ x, y }) => [x, y]),
    [[0, 0], [1, 0]],
  );
  assert.deepEqual(overlappingAvatarTiles(world, Number.NaN, 0), []);
});

test("geometry detects only instant-death tiles while contact bits own heat and pain", () => {
  const world = LocalWorld.create("HAZARDS", 10, 10, { itemLookup });
  world.tileAt(1, 1).fg = 4; // Lava, type 16: native state-bit damage.
  world.tileAt(2, 1).fg = 162; // Death Spikes, type 6.
  world.tileAt(3, 1).fg = 330; // Cactus, type 25: native state-bit damage.
  assert.equal(findDeadlyHazard(world, 32, 32, itemLookup).hazard, null);
  assert.deepEqual(findDeadlyHazard(world, 64, 32, itemLookup).hazard, {
    x: 2,
    y: 1,
    itemID: 162,
    itemName: "Death Spikes",
  });
  assert.equal(findDeadlyHazard(world, 96, 32, itemLookup).hazard, null);
  assert.equal(
    findDeadlyHazard(world, Number.POSITIVE_INFINITY, 0, itemLookup).accepted,
    false,
  );
});

test("death cooldown permits one trigger per bounded interval", () => {
  const first = tryStartDeathCooldown(0, { nowMs: 1000, durationMs: 1500 });
  assert.deepEqual(first, {
    accepted: true,
    cooldownUntil: 2500,
    reason: "death-cooldown-started",
  });
  assert.equal(
    tryStartDeathCooldown(first.cooldownUntil, { nowMs: 2499 }).accepted,
    false,
  );
  assert.equal(
    tryStartDeathCooldown(first.cooldownUntil, { nowMs: 2500 }).accepted,
    true,
  );
});
