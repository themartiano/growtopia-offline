import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { createWorldLockExtra } from '../src/tile-extra.mjs';
import { applyBasicTileAction } from '../src/sandbox-protocol.mjs';
import { planRandomBlockPunch } from '../src/random-block-interactions.mjs';
import { stageOrdinaryFistBreak } from '../src/loot-transactions.mjs';
import { MAX_DROPPED_OBJECT_UID } from '../src/dropped-objects.mjs';
import { FIRE_HOSE_POWER } from '../src/wearable-effects.mjs';
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat', import.meta.url))).items);
function fixture(id = 456, { owner = 1, access = [], publicLock = false, publicTile = false, area = false, builder = false, settings = 0 } = {}) {
  const world = LocalWorld.create('ROLLS', 40, 24, { itemLookup });
  applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
  const lock = world.tileAt(30, 0);
  Object.assign(lock.extra, { ownerUserID: owner, accessIDs: access }); lock.flags = publicLock ? 0x80 : 0;
  const tile = world.tileAt(2, 2), item = itemLookup.byID.get(id);
  applyBasicTileAction(tile, item, { world }); tile.bg = 14; tile.flags |= publicTile ? 0x80 : 0;
  if (area || builder) {
    Object.assign(world.tileAt(3, 2), { fg: builder ? 4994 : 202, bg: 0, flags: 0, parent: 0,
      extra: createWorldLockExtra({ ownerUserID: 2, accessIDs: access, settings }) });
    tile.parent = 83;
  }
  return { world, tile, item };
}
const punch = (f, previous, profile = {}, options = {}) => planRandomBlockPunch(f.world, f.tile, f.item, previous, profile, { random: () => 0.99, nowMs: 1000, ...options });
test('both random blocks roll on every surviving normal/Pickaxe hit without mutating live state', () => {
  for (const id of [456, 1300]) for (const damage of [6, 8]) {
    const f = fixture(id), before = f.world.toJSON(); let previous, calls = 0;
    const hits = Math.ceil(f.item.breakDamage / damage);
    for (let n = 1; n <= hits; n++) {
      const result = punch(f, previous, { blockDamage: damage - 6 }, { nowMs: 1000 + n, random: () => { calls++; return 0.99; } });
      assert.equal(result.accepted, true); assert.equal(result.damage, damage);
      assert.equal(result.breaks, n === hits); assert.equal(result.symbol, n === hits ? undefined : id === 456 ? 5 : 3);
      previous = result.progress;
    }
    assert.equal(calls, hits - 1, 'final destruction does not generate an intermediate roll');
    assert.deepEqual(f.world.toJSON(), before);
  }
});
test('uniform symbol intervals retain Dice 0–5 and Roshambo 1–3, with invalid entropy rejected', () => {
  for (const id of [456, 1300]) {
    const f = fixture(id), count = id === 456 ? 6 : 3, base = id === 456 ? 0 : 1;
    for (let n = 0; n < count; n++) for (const offset of [0, 0.5, 0.999]) {
      const result = punch(f, null, {}, { random: () => (n + offset) / count });
      assert.equal(result.symbol, base + n); assert.deepEqual(result.extra, { symbol: base + n });
    }
    for (const value of [-1, 1, Infinity, NaN]) assert.throws(() => punch(f, null, {}, { random: () => value }), RangeError);
  }
});
test('private and area locks deny rolls, while public use and Builder editing never grant damage', () => {
  for (const id of [456, 1300]) {
    for (const options of [{ owner: 2 }, { area: true }]) {
      const f = fixture(id, options), before = f.world.toJSON();
      assert.equal(punch(f, null, {}, { random: () => { throw Error('denied actions cannot roll'); } }).accepted, false);
      assert.deepEqual(f.world.toJSON(), before);
    }
    for (const options of [{ owner: 2, publicTile: true }, { area: true, publicTile: true }, { builder: true, access: [1], settings: 0xc0 }]) {
      const f = fixture(id, options);
      const result = punch(f, { damage: 54, lastHitAtMs: 1000 }, {}, { instantBreak: true });
      assert.equal(result.accepted, true); assert.equal(result.damage, 0); assert.equal(result.breaks, false); assert.equal(result.progress, null);
    }
    for (const options of [{ owner: 2, access: [1] }, { owner: 2, publicLock: true }, { area: true, access: [1] }, { builder: true, access: [1], settings: 0x80 }]) {
      assert.equal(punch(fixture(id, options)).damage, 6);
    }
  }
});
test('Restore heals at two seconds and Fire Hose permits rolling without damage even with instant break', () => {
  for (const id of [456, 1300]) {
    const f = fixture(id), previous = { damage: 54, lastHitAtMs: 1000 };
    assert.equal(punch(f, previous, {}, { nowMs: 2999 }).breaks, true);
    const restored = punch(f, previous, {}, { nowMs: 3000 });
    assert.equal(restored.breaks, false); assert.equal(restored.progress.damage, 6);
    const hose = punch(f, previous, { powers: [FIRE_HOSE_POWER], blockDamage: 999 }, { instantBreak: true });
    assert.equal(hose.damage, 0); assert.equal(hose.breaks, false); assert.deepEqual(hose.progress, previous);
    assert.equal(punch(f, null, {}, { instantBreak: true, random: () => { throw Error('instant break cannot roll'); } }).breaks, true);
  }
});
test('random block destruction shares atomic loot admission and preserves symbol on capacity failure', () => {
  for (const id of [456, 1300]) {
    const f = fixture(id), inventory = new Map([[18, 1], [32, 1], [id, 1]]);
    f.tile.extra = { symbol: id === 456 ? 5 : 3 }; f.world.lastDroppedObjectUID = MAX_DROPPED_OBJECT_UID;
    const before = f.world.toJSON();
    const blocked = stageOrdinaryFistBreak(f.world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory, sample: 0 });
    assert.equal(blocked.accepted, false); assert.deepEqual(f.world.toJSON(), before);
    f.world.lastDroppedObjectUID = 0;
    const result = stageOrdinaryFistBreak(f.world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory, sample: 0, gemBonusSample: 0.99 });
    assert.equal(result.accepted, true); assert.equal(result.afterWorld.tileAt(2, 2).fg, 0); assert.equal(result.afterWorld.tileAt(2, 2).bg, 14);
    assert.equal(result.afterWorld.tileAt(2, 2).extra, undefined);
    assert.equal(result.inventory, undefined); assert.deepEqual([...inventory], [[18, 1], [32, 1], [id, 1]]); assert.equal(result.objects.find(object => object.itemID === id).count, 1);
  }
});
test('random block planner rejects unrelated or mismatched tiles before consulting entropy', () => {
  const f = fixture();
  assert.equal(planRandomBlockPunch(f.world, f.tile, itemLookup.byID.get(1300)).accepted, false);
  assert.equal(planRandomBlockPunch(null, f.tile, f.item).accepted, false);
  assert.equal(planRandomBlockPunch(f.world, { fg: 2 }, itemLookup.byID.get(2)).accepted, false);
});
