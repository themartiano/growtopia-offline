import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld } from '../src/sandbox-protocol.mjs';
import { stageInteractiveDialogReturn } from '../src/interactive-transactions.mjs';
import { buildMechanicalDialog, isPunchToggleItem, mechanicalDialogName, planMechanicalPunch } from '../src/mechanical-interactions.mjs';
import { FIRE_HOSE_POWER } from '../src/wearable-effects.mjs';
const items = decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat', import.meta.url))).items;
const itemLookup = buildItemLookup(items);
function fixture(id = 62, { owner = 1, access = [], publicLock = false, publicTile = false, builder = false, settings = 0 } = {}) {
  const world = LocalWorld.create('TOGGLES', 40, 24, { itemLookup });
  applyBasicTileAction(world.tileAt(30, 0), itemLookup.byID.get(builder ? 4994 : 242), { world });
  const lock = world.tileAt(30, 0);
  Object.assign(lock.extra, { ownerUserID: owner, accessIDs: access, settings });
  lock.flags = publicLock ? 0x80 : 0;
  const tile = world.tileAt(2, 2), item = itemLookup.byID.get(id);
  Object.assign(tile, { fg: id, bg: 14, parent: builder ? 30 : 0, flags: (item.flags & 1 ? 0x20 : 0) | (publicTile ? 0x80 : 0) });
  delete tile.extra;
  return { world, tile, item, lock };
}
const fields = (item, values = {}) => ({ dialog_name: mechanicalDialogName(item), tilex: '2', tiley: '2', buttonClicked: 'OK', checkbox_public: '1', ...(item.type === 12 || item.type === 122 ? { checkbox_silence: '1' } : {}), ...values });

test('every audited toggle family accumulates catalogue damage while preserving other flags', () => {
  const family = items.filter(isPunchToggleItem); assert.equal(family.length, 133);
  for (const item of family) for (const damage of [6, 8]) {
    const f = fixture(item.id); let previous;
    const hits = Math.ceil(item.breakDamage / damage);
    for (let hit = 1; hit <= hits; hit++) {
      const result = planMechanicalPunch(f.world, f.tile, item, previous, { blockDamage: damage - 6 }, { nowMs: 1000 + hit * 10 });
      assert.equal(result.accepted, true, item.name); assert.equal(result.damage, damage);
      assert.equal(result.breaks, hit === hits, `${item.name} hit ${hit}/${hits}`);
      assert.equal(result.flags & ~0x40, f.tile.flags & ~0x40);
      previous = result.progress; f.tile.flags = result.flags;
    }
  }
});

test('public use and Builder edit access never grant break damage', () => {
  for (const id of [598, 1446, 62, 6772, 226]) {
    for (const options of [{ owner: 2, publicTile: true }, { owner: 2, access: [1], builder: true, settings: 0xc0 }]) {
      const f = fixture(id, options);
      for (let n = 0; n < 30; n++) {
        const result = planMechanicalPunch(f.world, f.tile, f.item, { damage: 100, lastHitAtMs: 1000 }, {}, { nowMs: 1001, instantBreak: true });
        assert.equal(result.accepted, true); assert.equal(result.damage, 0); assert.equal(result.breaks, false); assert.equal(result.progress, null);
        f.tile.flags = result.flags;
      }
    }
    const denied = fixture(id, { owner: 2 });
    assert.equal(planMechanicalPunch(denied.world, denied.tile, denied.item).accepted, false);
    for (const options of [{ owner: 2, access: [1] }, { owner: 2, publicLock: true }]) {
      const f = fixture(id, options); assert.equal(planMechanicalPunch(f.world, f.tile, f.item, null, {}).damage, 6);
    }
  }
});

test('toggle damage heals after Restore and Fire Hose overrides instant breaking', () => {
  const f = fixture(1446), old = { damage: 18, lastHitAtMs: 1000 };
  assert.equal(planMechanicalPunch(f.world, f.tile, f.item, old, {}, { nowMs: 1001 }).breaks, true);
  const healed = planMechanicalPunch(f.world, f.tile, f.item, old, {}, { nowMs: 5000 });
  assert.equal(healed.breaks, false); assert.equal(healed.progress.damage, 6);
  const hose = planMechanicalPunch(f.world, f.tile, f.item, old, { powers: [FIRE_HOSE_POWER], blockDamage: 99 }, { nowMs: 1001, instantBreak: true });
  assert.equal(hose.damage, 0); assert.equal(hose.breaks, false); assert.deepEqual(hose.progress, old);
});

test('all 143 editable mechanical items round-trip owned public/audio settings without inventory changes', () => {
  const family = items.filter(item => mechanicalDialogName(item)); assert.equal(family.length, 143);
  for (const item of family) {
    const f = fixture(item.id); f.tile.flags |= 0x40;
    const before = f.world.toJSON();
    const result = stageInteractiveDialogReturn(f.world, fields(item), { itemLookup, inventory: new Map([[18, 1], [32, 1]]) });
    assert.equal(result.accepted, true, item.name); assert.equal(result.changed, true, item.name);
    assert.deepEqual(f.world.toJSON(), before);
    const updated = result.world.tileAt(2, 2);
    assert.equal(updated.flags & 0x80, 0x80);
    assert.equal(updated.flags & 0x200, item.type === 12 || item.type === 122 ? 0x200 : 0);
    assert.equal(updated.flags & 0x40, f.tile.flags & 0x40);
    assert.equal(updated.bg, 14); assert.deepEqual(result.inventory, new Map([[18, 1], [32, 1]]));
    const flags = updated.flags; sanitizeBasicWorld(result.world, itemLookup);
    // Gateways have no ON state; random blocks use it only for client animation.
    // Neither persists that flag as a setting.
    assert.equal(result.world.tileAt(2, 2).flags, item.type === 9 || item.type === 36 ? flags & ~0x40 : flags);
    assert.match(buildMechanicalDialog(result.world, result.world.tileAt(2, 2), item, 2, 2), /checkbox_public\|(?:Usable by public|Is open to public)\|1/);
  }
});

test('Wrench settings reject private visitors, public-switch privilege escalation and malformed fields', () => {
  for (const id of [60, 1446, 62, 6772, 456, 1300, 3616]) {
    const f = fixture(id, { owner: 2, publicTile: true });
    assert.match(buildMechanicalDialog(f.world, f.tile, f.item, 2, 2), /need lock access/);
    assert.equal(stageInteractiveDialogReturn(f.world, fields(f.item), { itemLookup }).accepted, false);
    f.lock.extra.accessIDs = [1];
    assert.equal(stageInteractiveDialogReturn(f.world, fields(f.item), { itemLookup }).accepted, true);
    assert.equal(stageInteractiveDialogReturn(f.world, fields(f.item, { buttonClicked: '' }), { itemLookup }).accepted, true);
    for (const override of [{ buttonClicked: 'Cancel' }, { buttonClicked: 'Close' }, { checkbox_public: '2' }, { checkbox_public: '1junk' }, { tilex: '-1' }, { dialog_name: id === 62 || id === 6772 || id === 3616 ? 'switcheroo_edit' : 'boombox_edit' }, { checkbox_silence: 'bogus' }]) {
      const before = f.world.toJSON();
      assert.equal(stageInteractiveDialogReturn(f.world, fields(f.item, override), { itemLookup }).accepted, false);
      assert.deepEqual(f.world.toJSON(), before);
    }
  }
});

test('unlocked editors explain lock requirement and do not adopt forged settings', () => {
  const f = fixture(); f.lock.fg = 0; delete f.lock.extra;
  const dialog = buildMechanicalDialog(f.world, f.tile, f.item, 2, 2);
  assert.match(dialog, /additional properties/); assert.equal(dialog.includes('add_checkbox'), false);
  const result = stageInteractiveDialogReturn(f.world, fields(f.item), { itemLookup });
  assert.equal(result.changed, false); assert.deepEqual(result.world.toJSON(), f.world.toJSON());
});

test('breaking flipped foreground keeps facing only for a surviving flippable background', () => {
  for (const bg of [0, 14, 1872]) {
    const f = fixture(62); f.tile.bg = bg;
    assert.equal(applyBasicTileAction(f.tile, itemLookup.byID.get(18), { world: f.world }).changed, true);
    assert.equal(f.tile.flags, bg === 1872 ? 0x20 : 0);
    const before = f.world.toJSON(); sanitizeBasicWorld(f.world, itemLookup);
    assert.deepEqual(f.world.toJSON(), before);
  }
});
