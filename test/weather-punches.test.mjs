import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { createWorldLockExtra } from '../src/tile-extra.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction } from '../src/sandbox-protocol.mjs';
import { stageOrdinaryFistBreak } from '../src/loot-transactions.mjs';
import { FIRE_HOSE_POWER } from '../src/wearable-effects.mjs';
import { planWeatherMachinePunch } from '../src/weather-punches.mjs';
import { DEFAULT_WEATHER_ID, setWorldWeather, toggleWeatherMachine, WEATHER_MACHINE_WEATHER_BY_ITEM_ID } from '../src/weather.mjs';
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat', import.meta.url))).items);
function fixture(id = 934, { owner = 1, access = [], publicLock = false, area = false, builder = false, settings = 0 } = {}) {
  const world = LocalWorld.create('WEATHER', 40, 24, { itemLookup });
  applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(242), { world });
  const worldLock = world.tileAt(30, 0);
  Object.assign(worldLock.extra, { ownerUserID: owner, accessIDs: access }); worldLock.flags = publicLock ? 0x80 : 0;
  const tile = world.tileAt(2, 2), item = itemLookup.byID.get(id);
  assert.equal(applyBasicTileAction(tile, item, { world }).changed, true);
  tile.bg = 14;
  let lock = worldLock;
  if (area || builder) {
    lock = world.tileAt(3, 2); Object.assign(lock, { fg: builder ? 4994 : 202, flags: 0, parent: 0, extra: createWorldLockExtra({ ownerUserID: 2, accessIDs: access, settings }) });
    tile.parent = 3 + 2 * world.width;
  }
  return { world, tile, item, lock, worldLock };
}

test('all 44 machines activate only on a healthy surviving hit and use catalogue/tool durability', () => {
  for (const id of WEATHER_MACHINE_WEATHER_BY_ITEM_ID.keys()) for (const damage of [6, 8]) {
    const f = fixture(id); const before = f.world.toJSON(); let previous;
    const hits = Math.ceil(f.item.breakDamage / damage);
    for (let n = 1; n <= hits; n++) {
      const result = planWeatherMachinePunch(f.world, f.tile, f.item, previous, { blockDamage: damage - 6 }, { nowMs: 1000 + n * 10 });
      assert.equal(result.accepted, true); assert.equal(result.damage, damage);
      assert.equal(result.breaks, n === hits, `${f.item.name} ${n}/${hits}`);
      assert.equal(result.activate, n === 1);
      previous = result.progress;
    }
    assert.deepEqual(f.world.toJSON(), before, 'planning cannot mutate weather or tiles');
  }
});

test('activation becomes available at the exact catalogue Restore boundary', () => {
  for (const id of [934, 14598, 15150, 15240]) {
    const f = fixture(id), previous = { damage: 12, lastHitAtMs: 1000 }, boundary = 1000 + f.item.restoreTime * 1000;
    assert.equal(planWeatherMachinePunch(f.world, f.tile, f.item, previous, {}, { nowMs: boundary - 1 }).activate, false);
    const healed = planWeatherMachinePunch(f.world, f.tile, f.item, previous, {}, { nowMs: boundary });
    assert.equal(healed.activate, true); assert.equal(healed.progress.damage, 6);
  }
});

test('weather use follows covering locks and Builder rules; a tile public flag cannot override them', () => {
  for (const options of [{ owner: 2 }, { area: true }, { owner: 1, builder: true, access: [1], settings: 0xc0 }]) {
    const f = fixture(934, options); f.tile.flags |= 0x80;
    const before = f.world.toJSON(); assert.equal(planWeatherMachinePunch(f.world, f.tile, f.item).accepted, false);
    assert.deepEqual(f.world.toJSON(), before);
  }
  for (const options of [{ owner: 2, access: [1] }, { owner: 2, publicLock: true }, { area: true, access: [1] }, { builder: true, access: [1], settings: 0x80 }]) {
    const f = fixture(934, options); assert.equal(planWeatherMachinePunch(f.world, f.tile, f.item).accepted, true);
  }
});

test('Fire Hose cannot damage weather machines; damaged machines still wait for Restore', () => {
  const f = fixture(), profile = { powers: [FIRE_HOSE_POWER], blockDamage: 1000 };
  const fresh = planWeatherMachinePunch(f.world, f.tile, f.item, null, profile, { instantBreak: true, nowMs: 1000 });
  assert.equal(fresh.activate, true); assert.equal(fresh.breaks, false); assert.equal(fresh.damage, 0); assert.equal(fresh.progress, null);
  const previous = { damage: 12, lastHitAtMs: 1000 };
  const damaged = planWeatherMachinePunch(f.world, f.tile, f.item, previous, profile, { instantBreak: true, nowMs: 2000 });
  assert.equal(damaged.activate, false); assert.deepEqual(damaged.progress, previous);
  assert.equal(planWeatherMachinePunch(f.world, f.tile, f.item, previous, profile, { nowMs: 3000 }).activate, true);
  const instant = planWeatherMachinePunch(f.world, f.tile, f.item, null, {}, { instantBreak: true });
  assert.equal(instant.breaks, true); assert.equal(instant.activate, false);
});

test('matching weather toggles off regardless of which identical machine or command enabled it', () => {
  const f = fixture(); applyBasicTileAction(f.world.tileAt(4, 2), f.item, { world: f.world });
  toggleWeatherMachine(f.world, 2, 2);
  const result = toggleWeatherMachine(f.world, 4, 2);
  assert.equal(result.reason, 'weather-disabled'); assert.equal(f.world.weatherID, DEFAULT_WEATHER_ID);
  assert.equal(f.world.weatherSourceIndex, null); assert.equal(f.tile.flags & 0x40, 0); assert.equal(f.world.tileAt(4, 2).flags & 0x40, 0);
  setWorldWeather(f.world, 2);
  assert.equal(toggleWeatherMachine(f.world, 4, 2).reason, 'weather-disabled');
});

test('all machine recoveries conserve inventory and source weather, including full-stack rejection', () => {
  for (const id of WEATHER_MACHINE_WEATHER_BY_ITEM_ID.keys()) {
    const f = fixture(id); toggleWeatherMachine(f.world, 2, 2);
    const before = f.world.toJSON();
    const blocked = stageOrdinaryFistBreak(f.world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory: new Map([[id, 200]]) });
    assert.equal(blocked.accepted, false); assert.equal(blocked.reason, 'break-inventory-full'); assert.deepEqual(f.world.toJSON(), before);
    const result = stageOrdinaryFistBreak(f.world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory: new Map([[id, 199]]) });
    assert.equal(result.accepted, true); assert.equal(result.inventory.get(id), 200);
    assert.equal(result.afterWorld.weatherID, DEFAULT_WEATHER_ID); assert.equal(result.afterWorld.weatherSourceIndex, null);
    assert.equal(result.afterWorld.tileAt(2, 2).fg, 0); assert.equal(result.afterWorld.tileAt(2, 2).bg, 14);
    assert.deepEqual(result.objects, []); assert.deepEqual(f.world.toJSON(), before);
  }
});

test('breaking an inactive machine preserves another source and configurable extra data', () => {
  const f = fixture(5000); f.tile.extra.value = 14;
  applyBasicTileAction(f.world.tileAt(4, 2), itemLookup.byID.get(934), { world: f.world });
  toggleWeatherMachine(f.world, 4, 2);
  const active = f.world.tileAt(4, 2);
  const result = stageOrdinaryFistBreak(f.world, 2, 2, itemLookup.byID.get(18), itemLookup, { inventory: new Map() });
  assert.equal(result.accepted, true); assert.equal(result.afterWorld.weatherID, 2);
  assert.equal(result.afterWorld.weatherSourceIndex, 84); assert.deepEqual(result.afterWorld.tileAt(4, 2), active);
  assert.equal(f.tile.extra.value, 14);
});
