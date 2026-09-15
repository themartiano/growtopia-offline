import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { stageProviderHarvest, stageMatureTreeHarvest } from "../src/loot-transactions.mjs";
import { stageOwnedGrowSpray } from "../src/grow-sprays.mjs";
import { applyRectangleEdit, createWorldEditSnapshot, parseFillArguments, parseClearArguments, restoreWorldEditSnapshot } from "../src/world-edit.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const item = id => itemLookup.byID.get(id);
const NOW = 10_000_000_000;
const fresh = () => LocalWorld.create("GROWTHUNDO", 40, 24, { itemLookup });
function provider(world, id = 866) {
  Object.assign(world.tileAt(2, 2), { fg: id, flags: 0, extra: { kind: "provider", placedAtMs: 1000 } });
}
function seed(world, { id = 3, time = 1000 } = {}) {
  Object.assign(world.tileAt(2, 2), { fg: id, flags: 0,
    extra: { kind: "seed", placedAtMs: time, fruitCount: 4, willSpawnSeed: true } });
}
const background = (world, endX = 2) => applyRectangleEdit(world, parseFillArguments(world, `14 2 2 ${endX} 2`), item(14));

test("background undo preserves every implemented provider's live cooldown and collectible reward", () => {
  for (const id of [866, 872, 1044, 1632, 2798, 3888, 5116, 928]) {
    const world = fresh(); provider(world, id);
    const edit = background(world), snapshot = structuredClone(edit.snapshot);
    const harvested = stageProviderHarvest(world, 2, 2, itemLookup, { inventory: new Map(), nowMs: NOW, rewardSample: 0 });
    assert.equal(harvested.changed, true, JSON.stringify(harvested));
    const objects = structuredClone(harvested.afterWorld.droppedObjects);
    assert.equal(restoreWorldEditSnapshot(harvested.afterWorld, edit.snapshot).accepted, true);
    assert.equal(harvested.afterWorld.tileAt(2, 2).bg, 0);
    assert.equal(harvested.afterWorld.tileAt(2, 2).extra.placedAtMs, NOW);
    assert.deepEqual(harvested.afterWorld.droppedObjects, objects);
    assert.equal(stageProviderHarvest(harvested.afterWorld, 2, 2, itemLookup, {
      inventory: new Map(), nowMs: NOW + 1, rewardSample: 0.9,
    }).reason, "provider-charging");
    assert.deepEqual(edit.snapshot, snapshot);
  }
});

test("a plain before-image cannot replay a provider's spent charge", () => {
  const world = fresh(); provider(world);
  const snapshot = createWorldEditSnapshot(world); snapshot.tileIndices = [82];
  const harvested = stageProviderHarvest(world, 2, 2, itemLookup, { inventory: new Map(), nowMs: NOW });
  assert.equal(restoreWorldEditSnapshot(harvested.afterWorld, snapshot).accepted, true);
  assert.equal(stageProviderHarvest(harvested.afterWorld, 2, 2, itemLookup, {
    inventory: new Map(), nowMs: NOW + 1,
  }).reason, "provider-charging");
});

test("undo cannot resurrect harvested trees or partially restore a mixed rectangle/weather", () => {
  const world = fresh(); seed(world);
  const edit = background(world, 3);
  const harvested = stageMatureTreeHarvest(world, 2, 2, itemLookup, { nowMs: NOW, sample: 0 });
  assert.equal(harvested.changed, true, JSON.stringify(harvested));
  const before = harvested.afterWorld.toJSON();
  edit.snapshot.restoreWeather = true; edit.snapshot.weatherID = 99;
  const result = restoreWorldEditSnapshot(harvested.afterWorld, edit.snapshot);
  assert.equal(result.reason, "growth-state-changed");
  assert.deepEqual(result.changedTileIndices, []);
  assert.deepEqual(harvested.afterWorld.toJSON(), before);
});

test("background undo preserves paid growth sprays, fruit decisions and splicing flags", () => {
  const world = fresh(); seed(world, { id: 543, time: NOW });
  world.tileAt(2, 2).flags = 4; world.tileAt(2, 2).extra.willSpawnSeed = false;
  const edit = background(world);
  const sprayed = stageOwnedGrowSpray(world, new Map([[228, 1]]), item(228), 2, 2, { nowMs: NOW });
  assert.equal(sprayed.changed, true);
  const growth = structuredClone(sprayed.world.tileAt(2, 2).extra);
  const growthFlags = sprayed.world.tileAt(2, 2).flags & 0x0c;
  assert.equal(restoreWorldEditSnapshot(sprayed.world, edit.snapshot).accepted, true);
  assert.deepEqual(sprayed.world.tileAt(2, 2).extra, growth);
  assert.equal(sprayed.world.tileAt(2, 2).flags & 0x0c, growthFlags);
  assert.equal(sprayed.world.serializeTile(2, 2).readUInt16LE(6) & 0x0c, 4);
  assert.equal(sprayed.world.tileAt(2, 2).bg, 0);
  assert.equal(sprayed.inventory.has(228), false);
});

test("explicit creative clears remain undoable without resetting original growth", () => {
  for (const kind of ["seed", "provider"]) {
    const world = fresh(); if (kind === "seed") seed(world); else provider(world);
    const before = structuredClone(world.tileAt(2, 2));
    const cleared = applyRectangleEdit(world, parseClearArguments(world, "2 2 2 2"), null, { clear: true, fistItem: item(18) });
    assert.equal(world.tileAt(2, 2).fg, 0);
    assert.equal(cleared.snapshot.growthAfter[82], null);
    assert.equal(restoreWorldEditSnapshot(world, cleared.snapshot).accepted, true);
    assert.deepEqual(world.tileAt(2, 2), before);
    assert.equal(world.droppedObjects.length, 0);
  }
});

test("undo of newly placed providers rejects later harvesting and preserves the whole edit", () => {
  const world = fresh();
  const edit = applyRectangleEdit(world, parseFillArguments(world, "866 2 2 3 2"), item(866), { nowMs: 1000 });
  const harvested = stageProviderHarvest(world, 2, 2, itemLookup, { inventory: new Map(), nowMs: NOW });
  const before = harvested.afterWorld.toJSON();
  assert.equal(restoreWorldEditSnapshot(harvested.afterWorld, edit.snapshot).reason, "growth-state-changed");
  assert.deepEqual(harvested.afterWorld.toJSON(), before);
  assert.equal(restoreWorldEditSnapshot(world, edit.snapshot).accepted, true);
  assert.equal(world.tileAt(2, 2).fg, 0);
  assert.equal(world.tileAt(3, 2).fg, 0);
});
