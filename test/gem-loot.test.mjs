import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { blockGemAmount, treeGemAmount, gemDenominations, stageTileGems } from "../src/gem-loot.mjs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { stageMatureTreeHarvest, stageOrdinaryFistBreak } from "../src/loot-transactions.mjs";

const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const block = itemLookup.byID.get(340), seed = itemLookup.byID.get(341);
const world = () => LocalWorld.create("GEMLOOT", 40, 24, { itemLookup });

test("block gem rolls follow the exclusive item/seed branch, rarity ranges and eligibility flags", () => {
  assert.equal(blockGemAmount(block, { sample: 0.32, bonusSample: 0, amountSample: 0.99 }), 0);
  assert.equal(blockGemAmount(block, { sample: 1 / 3, bonusSample: 0, amountSample: 0.99 }), 21);
  assert.equal(blockGemAmount(block, { sample: 0.9, bonusSample: 0.05, amountSample: 0.99 }), 20);
  for (const [rarity, expected] of [[1, 1], [7, 1], [8, 1], [30, 5], [31, 7], [998, 249]]) {
    assert.equal(blockGemAmount({ ...block, rarity }, { sample: 0.9, bonusSample: 0, amountSample: 0.999 }), expected);
  }
  for (const override of [{ rarity: 999 }, { flags: 4 }, { flags: 8 }, { flags: 512 }, { flags2: 0x20000 }, { type: 5 }, { type: 19 }]) {
    assert.equal(blockGemAmount({ ...block, ...override }, { sample: 0.9, bonusSample: 0, amountSample: 0.99 }), 0);
  }
  assert.equal(blockGemAmount({ ...block, flags: 0x10 }, { sample: 0.9, bonusSample: 0, amountSample: 0.99 }), 21, "dropless alone does not mean gemless");
  assert.equal(blockGemAmount(block, { sample: NaN }), null);
});

test("tree gem rolls check both sides of the seed pair and use the low-rarity minimum range", () => {
  assert.equal(treeGemAmount(seed, block, { sample: 0.99 }), 20);
  assert.equal(treeGemAmount({ ...seed, rarity: 1 }, block, { sample: 0.99 }), 1);
  assert.equal(treeGemAmount({ ...seed, rarity: 30 }, block, { sample: 0.99 }), 4);
  assert.equal(treeGemAmount(seed, { ...block, flags2: 0x20000 }, { sample: 0.99 }), 0);
  assert.equal(treeGemAmount({ ...seed, flags2: 0x20000 }, block, { sample: 0.99 }), 0);
  assert.equal(treeGemAmount({ ...seed, rarity: 999 }, block, { sample: 0.99 }), 0);
  assert.equal(treeGemAmount(seed, block, { sample: 1 }), null);
});

test("gem denominations conserve value and redistribution preserves IDs while removing excess objects", () => {
  assert.deepEqual(gemDenominations(0), []);
  assert.deepEqual(gemDenominations(167), [100, 50, 10, 5, 1, 1]);
  for (let amount = 0; amount < 1000; amount += 1) assert.equal(gemDenominations(amount).reduce((a, b) => a + b, 0), amount);
  const source = world();
  source.droppedObjects = Array.from({ length: 8 }, (_, index) => ({ uid: index + 1, itemID: 112, count: 1, x: 72, y: 72, flags: 0 }));
  source.lastDroppedObjectUID = 8;
  const staged = stageTileGems(source, 2, 2, 20, itemLookup);
  assert.deepEqual(staged.modifiedObjects.map(({ count }) => count), [10, 10, 5, 1, 1, 1]);
  assert.deepEqual(staged.removedObjects.map(({ uid }) => uid), [7, 8]);
  assert.equal(staged.objects.length, 0);
  assert.equal(staged.lastDroppedObjectUID, 8);
  assert.equal(source.droppedObjects.length, 8);
  const spawned = stageTileGems(world(), 2, 2, 167, itemLookup, { positionSample: () => 0 });
  assert.deepEqual(spawned.objects.map(({ count }) => count), [100, 50, 10, 5, 1, 1]);
  assert.ok(spawned.objects.every(({ x, y }) => x === 65 && y === 61));
});

test("block and mature-tree gem rewards share the removed tile's after-image and capacity rejection preserves the source", () => {
  const source = world();
  source.tileAt(2, 2).fg = 340;
  const broken = stageOrdinaryFistBreak(source, 2, 2, itemLookup.byID.get(18), itemLookup, { sample: 0.99, gemAmountSample: 0.99 });
  assert.equal(broken.gemAmount, 20);
  assert.deepEqual(broken.objects.map(({ itemID, count }) => [itemID, count]), [[112, 10], [112, 10]]);
  assert.equal(broken.afterWorld.tileAt(2, 2).fg, 0);
  assert.equal(source.tileAt(2, 2).fg, 340);
  Object.assign(source.tileAt(3, 2), { fg: 341, flags: 0, extra: { kind: "seed", placedAtMs: 1, fruitCount: 2, willSpawnSeed: true } });
  const harvested = stageMatureTreeHarvest(source, 3, 2, itemLookup, { nowMs: 1_000_000_000, gemSample: 0.99 });
  assert.equal(harvested.gemAmount, 20);
  assert.equal(harvested.objects.filter(({ itemID }) => itemID === 112).reduce((sum, object) => sum + object.count, 0), 20);
  assert.equal(harvested.afterWorld.tileAt(3, 2).fg, 0);
  source.lastDroppedObjectUID = 0x7ffffffe;
  assert.equal(stageOrdinaryFistBreak(source, 2, 2, itemLookup.byID.get(18), itemLookup, { sample: 0.99, gemAmountSample: 0.99 }).stageReason, "uid-exhausted");
  assert.equal(stageMatureTreeHarvest(source, 3, 2, itemLookup, { nowMs: 1_000_000_000, gemSample: 0.99 }).changed, false);
  assert.equal(source.tileAt(2, 2).fg, 340);
  assert.equal(source.tileAt(3, 2).fg, 341);
});

test("failed gem-producing break writes preserve the old world and retry commits exactly one reward batch", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-gem-break-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup });
    const source = store.loadWorld("GEMLOOT");
    source.tileAt(2, 2).fg = 340;
    store.saveWorld(source);
    const staged = stageOrdinaryFistBreak(source, 2, 2, itemLookup.byID.get(18), itemLookup, { sample: 0.99, gemAmountSample: 0.99 });
    const blocked = `${store.worldPath("GEMLOOT")}.tmp`;
    mkdirSync(blocked);
    assert.throws(() => store.saveWorld(staged.afterWorld));
    assert.equal(new LocalSandboxStore(directory, { itemLookup }).loadWorld("GEMLOOT").tileAt(2, 2).fg, 340);
    rmSync(blocked, { recursive: true });
    store.saveWorld(staged.afterWorld);
    const restored = new LocalSandboxStore(directory, { itemLookup }).loadWorld("GEMLOOT");
    assert.equal(restored.tileAt(2, 2).fg, 0);
    assert.equal(restored.droppedObjects.reduce((sum, object) => sum + object.count, 0), 20);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("Tea Basket collects fruit and seeds while gem staging remains atomic with that inventory transfer", () => {
  const source = world();
  Object.assign(source.tileAt(2, 2), { fg: 341, flags: 0, extra: { kind: "seed", placedAtMs: 1, fruitCount: 2, willSpawnSeed: true } });
  const inventory = new Map([[340, 3], [341, 4]]);
  const options = { nowMs: 1_000_000_000, gemSample: 0.99, equippedBackItem: itemLookup.byID.get(8908), inventory };
  const harvested = stageMatureTreeHarvest(source, 2, 2, itemLookup, options);
  assert.equal(harvested.changed, true);
  assert.deepEqual([...harvested.inventory], [[340, 5], [341, 5]]);
  assert.deepEqual(harvested.objects.map(({ itemID, count }) => [itemID, count]), [[112, 10], [112, 10]]);
  assert.deepEqual([...inventory], [[340, 3], [341, 4]]);
  assert.equal(source.tileAt(2, 2).fg, 341);
  source.lastDroppedObjectUID = 0x7ffffffe;
  const rejected = stageMatureTreeHarvest(source, 2, 2, itemLookup, options);
  assert.equal(rejected.changed, false);
  assert.equal(rejected.stageReason, "uid-exhausted");
  assert.deepEqual([...inventory], [[340, 3], [341, 4]]);
  assert.equal(source.tileAt(2, 2).fg, 341);
});

test("invalid gem scatter rejects without mutation and a full world can compact existing gems", () => {
  const source = world();
  for (const positionSample of [null, () => NaN, () => 1, () => -0.01]) {
    assert.equal(stageTileGems(source, 2, 2, 20, itemLookup, { positionSample }).reason, "invalid-position-entropy");
    assert.deepEqual(source.droppedObjects, []);
  }
  source.droppedObjects = Array.from({ length: 4096 }, (_, index) => ({ uid: index + 1, itemID: 112, count: 1, x: index < 8 ? 72 : 104, y: 72, flags: 0 }));
  source.lastDroppedObjectUID = 0x7ffffffe;
  const compacted = stageTileGems(source, 2, 2, 20, itemLookup);
  assert.equal(compacted.accepted, true);
  assert.equal(compacted.objects.length, 0);
  assert.equal(compacted.droppedObjects.length, 4094);
  assert.equal(compacted.droppedObjects.reduce((sum, object) => sum + object.count, 0), 4116);
  assert.equal(compacted.lastDroppedObjectUID, source.lastDroppedObjectUID);
  assert.equal(source.droppedObjects.length, 4096);
});
