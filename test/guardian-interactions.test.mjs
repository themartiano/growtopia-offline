import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { createWorldLockExtra } from '../src/tile-extra.mjs';
import { applyBasicTileAction } from '../src/sandbox-protocol.mjs';
import { planGuardianPunch } from '../src/guardian-interactions.mjs';
import { guardianBlocksConsumable } from '../src/player-consumables.mjs';
import { stageOrdinaryFistBreak } from '../src/loot-transactions.mjs';
import { FIRE_HOSE_POWER } from '../src/wearable-effects.mjs';
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat', import.meta.url))).items);
function fixture({ owner = 1, access = [], publicLock = false, publicTile = false, area = false, builder = false, settings = 0 } = {}) {
  const world = LocalWorld.create('GUARDIAN', 40, 24, { itemLookup });
  applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
  const lock = world.tileAt(30, 0); Object.assign(lock.extra, { ownerUserID: owner, accessIDs: access }); lock.flags = publicLock ? 0x80 : 0;
  const tile = world.tileAt(2, 2), item = itemLookup.byID.get(3616);
  applyBasicTileAction(tile, item, { world }); tile.bg = 14; tile.flags = 0x20 | 0x200 | (publicTile ? 0x80 : 0);
  if (area || builder) {
    Object.assign(world.tileAt(3, 2), { fg: builder ? 4994 : 202, bg: 0, parent: 0, flags: 0,
      extra: createWorldLockExtra({ ownerUserID: 2, accessIDs: access, settings }) }); tile.parent = 83;
  }
  return { world, tile, item };
}
const punch = (f, previous, profile = {}, options = {}) => planGuardianPunch(f.world, f.tile, f.item, previous, profile, { nowMs: 1000, ...options });
test('Guardian toggles once per healthy damage sequence and breaks in 30 Fist or 23 Pickaxe hits', () => {
  for (const damage of [6, 8]) {
    const f = fixture(); let previous;
    for (let n = 1; n <= Math.ceil(180 / damage); n++) {
      const before = f.world.toJSON(), hit = punch(f, previous, { blockDamage: damage - 6 }, { nowMs: 1000 + n });
      assert.equal(hit.accepted, true); assert.equal(hit.damage, damage); assert.equal(hit.breaks, n === Math.ceil(180 / damage));
      assert.equal(hit.toggles, n === 1); assert.deepEqual(f.world.toJSON(), before);
      assert.equal(hit.flags & ~0x40, f.tile.flags & ~0x40);
      previous = hit.progress; f.tile.flags = hit.flags;
      assert.equal(guardianBlocksConsumable(f.world, itemLookup.byID.get(616)), true, 'repeated damage cannot turn protection off');
    }
  }
});
test('Guardian resets its damage and can toggle at the exact four-second Restore boundary', () => {
  const f = fixture(), previous = { damage: 12, lastHitAtMs: 1000 }; f.tile.flags |= 0x40;
  const damaged = punch(f, previous, {}, { nowMs: 4999 }); assert.equal(damaged.toggles, false); assert.equal(damaged.progress.damage, 18);
  const restored = punch(f, previous, {}, { nowMs: 5000 }); assert.equal(restored.toggles, true); assert.equal(restored.progress.damage, 6); assert.equal(restored.flags & 0x40, 0);
});
test('private/area locks deny use, and public-use or Builder edit access never grants damage', () => {
  for (const options of [{ owner: 2 }, { area: true }]) assert.equal(punch(fixture(options)).accepted, false);
  for (const options of [{ owner: 2, publicTile: true }, { area: true, publicTile: true }, { builder: true, access: [1], settings: 0xc0 }]) {
    const f = fixture(options), hit = punch(f, { damage: 174, lastHitAtMs: 1000 }, {}, { instantBreak: true });
    assert.equal(hit.accepted, true); assert.equal(hit.damage, 0); assert.equal(hit.breaks, false); assert.equal(hit.toggles, true); assert.equal(hit.progress, null);
  }
  for (const options of [{ owner: 2, access: [1] }, { owner: 2, publicLock: true }, { area: true, access: [1] }, { builder: true, access: [1], settings: 0x80 }]) assert.equal(punch(fixture(options)).damage, 6);
});
test('Fire Hose never damages Guardian and damaged use waits for Restore; instant break skips toggling', () => {
  const f = fixture(), profile = { powers: [FIRE_HOSE_POWER], blockDamage: 999 }, previous = { damage: 12, lastHitAtMs: 1000 };
  const fresh = punch(f, null, profile, { instantBreak: true }); assert.equal(fresh.damage, 0); assert.equal(fresh.toggles, true); assert.equal(fresh.breaks, false);
  const damaged = punch(f, previous, profile, { nowMs: 4999, instantBreak: true }); assert.equal(damaged.toggles, false); assert.equal(damaged.breaks, false); assert.deepEqual(damaged.progress, previous);
  assert.equal(punch(f, previous, profile, { nowMs: 5000 }).toggles, true);
  const instant = punch(f, null, {}, { instantBreak: true }); assert.equal(instant.breaks, true); assert.equal(instant.toggles, false);
});
test('auto-pickup failure preserves Guardian protection; accepted removal returns exactly one and releases uniqueness', () => {
  const f = fixture(); f.tile.flags |= 0x40; const before = f.world.toJSON();
  const rejected = stageOrdinaryFistBreak(f.world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory: new Map([[3616, 200]]) });
  assert.equal(rejected.accepted, false); assert.equal(rejected.reason, 'break-inventory-full'); assert.deepEqual(f.world.toJSON(), before);
  assert.equal(guardianBlocksConsumable(f.world, itemLookup.byID.get(616)), true);
  const result = stageOrdinaryFistBreak(f.world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory: new Map([[3616, 199]]) });
  assert.equal(result.accepted, true); assert.equal(result.inventory.get(3616), 200); assert.deepEqual(result.objects, []);
  assert.equal(result.afterWorld.tileAt(2, 2).fg, 0); assert.equal(result.afterWorld.tileAt(2, 2).bg, 14);
  assert.equal(guardianBlocksConsumable(result.afterWorld, itemLookup.byID.get(616)), false);
  assert.equal(applyBasicTileAction(result.afterWorld.tileAt(4, 2), f.item, { world: result.afterWorld }).changed, true);
  assert.deepEqual(f.world.toJSON(), before);
});
test('Guardian planning rejects wrong/missing contexts without changing the world', () => {
  const f = fixture(), before = f.world.toJSON();
  assert.equal(planGuardianPunch(null, f.tile, f.item).accepted, false);
  assert.equal(planGuardianPunch(f.world, f.tile, itemLookup.byID.get(62)).accepted, false);
  assert.equal(planGuardianPunch(f.world, { fg: 62 }, itemLookup.byID.get(62)).accepted, false);
  assert.deepEqual(f.world.toJSON(), before);
});
