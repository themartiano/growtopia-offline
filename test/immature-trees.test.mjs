import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { planDestroyedTileLoot, CATALOG_ITEM_FLAG_DROPLESS } from "../src/loot-drops.mjs";
import { stageMatureTreeHarvest, stageOrdinaryFistBreak } from "../src/loot-transactions.mjs";
import { applyLocalBreakHit, applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { resolveWearableEffects } from "../src/wearable-effects.mjs";
import { MAX_DROPPED_OBJECT_UID } from "../src/dropped-objects.mjs";
const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const item = id => lookup.byID.get(id);
const NOW = 10_000_000_000;
function fresh() {
  const world = LocalWorld.create("YOUNGTREES", 40, 24, { itemLookup: lookup });
  Object.assign(world.tileAt(2, 2), { fg: 3, bg: 14, flags: 0,
    extra: { kind: "seed", placedAtMs: NOW, fruitCount: 4, willSpawnSeed: true } });
  return world;
}
const breakTree = (world, sample = 0) => stageOrdinaryFistBreak(world, 2, 2, item(18), lookup, { sample });

test("immature seed recovery has an explicit half-open roll and never produces fruit", () => {
  for (const sample of [0, 0.49, 0.5, 0.999]) {
    const plan = planDestroyedTileLoot(3, lookup, { sample });
    assert.equal(plan.accepted, true);
    assert.deepEqual(plan.rewards, sample < 0.5 ? [{ itemID: 3, amount: 1, source: "immature-tree-seed" }] : []);
  }
  for (const sample of [-1, 1, NaN, undefined]) assert.equal(planDestroyedTileLoot(3, lookup, { sample }).accepted, false);
  for (const patch of [{ rarity: 999 }, { flags: CATALOG_ITEM_FLAG_DROPLESS }]) {
    const modified = { byID: new Map(lookup.byID) }; modified.byID.set(2, { ...item(2), ...patch });
    assert.equal(planDestroyedTileLoot(3, modified, { sample: 0 }).reason, "immature-seed-ineligible");
  }
  const absent = { byID: new Map(lookup.byID) }; absent.byID.delete(2);
  assert.equal(planDestroyedTileLoot(3, absent, { sample: 0 }).reason, "immature-seed-ineligible");
});

test("growing tree damage follows catalogue durability, Pickaxe and inactivity healing", () => {
  for (const [hand, hits] of [[0, 20], [98, 15]]) {
    const profile = resolveWearableEffects({ equipped: { hand } });
    let progress;
    for (let hit = 1; hit <= hits; hit++) {
      const result = applyLocalBreakHit(progress, item(3), profile, { nowMs: NOW + hit });
      assert.equal(result.breaks, hit === hits); progress = result.progress;
    }
    const first = applyLocalBreakHit(null, item(3), profile, { nowMs: NOW });
    const healed = applyLocalBreakHit(first.progress, item(3), profile, { nowMs: NOW + 2000 });
    assert.equal(healed.progress.damage, first.progress.damage);
  }
});

test("removing an immature tree stages only its seed, preserves background and cannot leak on capacity failure", () => {
  const world = fresh(), before = world.toJSON();
  for (const sample of [0, 0.8]) {
    const result = breakTree(world, sample);
    assert.equal(result.changed, true); assert.equal(result.gemAmount, 0);
    assert.equal(result.afterWorld.tileAt(2, 2).fg, 0);
    assert.equal(result.afterWorld.tileAt(2, 2).bg, 14);
    assert.deepEqual(result.objects.map(o => [o.itemID, o.count]), sample < 0.5 ? [[3, 1]] : []);
    assert.deepEqual(world.toJSON(), before);
  }
  world.lastDroppedObjectUID = MAX_DROPPED_OBJECT_UID;
  const exhausted = world.toJSON();
  assert.equal(breakTree(world).reason, "break-object-stage-rejected");
  assert.deepEqual(world.toJSON(), exhausted);
  assert.equal(breakTree(world, 0.8).changed, true, "no-drop destruction requires no UID");
});

test("maturity switches to the persisted full harvest and private locks reject either path", () => {
  const world = fresh();
  assert.equal(stageMatureTreeHarvest(world, 2, 2, lookup, { nowMs: NOW }).reason, "seed-growing");
  const mature = stageMatureTreeHarvest(world, 2, 2, lookup, { nowMs: NOW + item(3).growTime * 1000 });
  assert.equal(mature.changed, true);
  assert.equal(mature.rewards.find(r => r.source === "tree-fruit").amount, 4);
  applyBasicTileAction(world.tileAt(30, 0), item(242), { world });
  world.tileAt(30, 0).extra.ownerUserID = 2;
  const before = world.toJSON();
  assert.equal(breakTree(world).accepted, false);
  assert.equal(stageMatureTreeHarvest(world, 2, 2, lookup, { nowMs: NOW }).accepted, false);
  assert.deepEqual(world.toJSON(), before);
});
