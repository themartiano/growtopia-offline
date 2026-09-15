import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld, LocalSandboxStore } from '../src/local-sandbox.mjs';
import { CHECKPOINT_ITEM_IDS } from '../src/mechanical-tiles.mjs';
import { planCheckpointActivation, removesSavedCheckpoint } from '../src/checkpoint-interactions.mjs';
import { applyBasicTileAction, applyLocalBreakHit } from '../src/sandbox-protocol.mjs';
import { stageOrdinaryFistBreak } from '../src/loot-transactions.mjs';
const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat', import.meta.url))).items);
function fixture(id = 410) {
  const world = LocalWorld.create('CHECKPOINTS', 40, 24, { itemLookup: lookup });
  assert.equal(applyBasicTileAction(world.tileAt(2, 2), lookup.byID.get(id), { world }).changed, true);
  return world;
}
const activate = (world, x = 2, y = 2, playerX = x * 32, playerY = y * 32) => planCheckpointActivation(world, x, y, { playerX, playerY, itemLookup: lookup });
test('all 27 checkpoints stage contact activation without mutating the live world', () => {
  assert.equal(CHECKPOINT_ITEM_IDS.size, 27);
  for (const id of CHECKPOINT_ITEM_IDS) {
    const world = fixture(id), before = world.toJSON();
    const result = activate(world); assert.equal(result.accepted, true);
    assert.deepEqual(world.toJSON(), before);
    assert.equal(result.world.tileAt(2, 2).flags & 0x40, 0x40);
    assert.deepEqual(result.respawn, { worldName: world.name, x: 2, y: 2 });
    assert.equal(result.activeIndex, 82);
    assert.deepEqual(activate(result.world).changedTileIndices, []);
  }
});
test('contact activation is public but bounded by valid position and reference activation reach', () => {
  const world = fixture(); applyBasicTileAction(world.tileAt(30, 0), lookup.byID.get(242), { world });
  world.tileAt(30, 0).extra.ownerUserID = 2;
  assert.equal(activate(world).accepted, true);
  assert.equal(activate(world, 2, 2, 7 * 32, 2 * 32).accepted, true);
  for (const [px, py] of [[8 * 32, 2 * 32], [-1, 0], [Infinity, 64], [0, NaN], [40 * 32, 64]]) assert.equal(activate(world, 2, 2, px, py).reason, 'checkpoint-too-far');
  for (const [x, y] of [[-1, 2], [2.5, 2], [40, 2], [2, 24], [3, 2]]) assert.equal(activate(world, x, y).accepted, false);
});
test('checkpoint switching keeps exactly one source, including at the world origin', () => {
  const world = fixture(); applyBasicTileAction(world.tileAt(0, 0), lookup.byID.get(1770), { world });
  const first = activate(world).world, second = activate(first, 0, 0);
  assert.equal(second.accepted, true); assert.deepEqual(second.changedTileIndices, [0, 82]);
  assert.equal(second.world.tileAt(2, 2).flags & 0x40, 0); assert.equal(second.world.tileAt(0, 0).flags & 0x40, 0x40);
});
test('all checkpoint durability and Restore values drive ordinary Fist and Pickaxe damage', () => {
  for (const id of CHECKPOINT_ITEM_IDS) for (const damage of [6, 8]) {
    const item = lookup.byID.get(id), count = Math.ceil(item.breakDamage / damage); let progress;
    assert.equal(item.restoreTime, 4);
    for (let n = 1; n <= count; n++) {
      const hit = applyLocalBreakHit(progress, item, { blockDamage: damage - 6 }, { nowMs: 1000 + n });
      assert.equal(hit.breaks, n === count); progress = hit.progress;
    }
    assert.equal(applyLocalBreakHit({ damage: 12, lastHitAtMs: 1000 }, item, {}, { nowMs: 4999 }).progress.damage, 18);
    assert.equal(applyLocalBreakHit({ damage: 12, lastHitAtMs: 1000 }, item, {}, { nowMs: 5000 }).progress.damage, 6);
  }
});
test('removal only clears the saved checkpoint that was actually removed', () => {
  const world = fixture(), saved = activate(world).respawn;
  assert.equal(removesSavedCheckpoint(world, 2, 2, saved, lookup), true);
  for (const value of [null, { ...saved, worldName: 'ELSEWHERE' }, { ...saved, x: 3 }]) assert.equal(removesSavedCheckpoint(world, 2, 2, value, lookup), false);
  const result = stageOrdinaryFistBreak(world, 2, 2, lookup.byID.get(18), lookup, { sample: 0.99, inventory: new Map([[410, 1]]) });
  assert.equal(result.changed, true); assert.equal(result.afterWorld.tileAt(2, 2).fg, 0);
  assert.equal(removesSavedCheckpoint(result.afterWorld, 2, 2, saved, lookup), false);
});
test('checkpoint activation and removal recover together with respawn through write failures', () => {
  for (const removing of [false, true]) for (const phase of ['journal', 'world', 'player']) {
    const directory = mkdtempSync(join(tmpdir(), 'growtopia-checkpoint-journal-'));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup: lookup });
      let world = fixture(), respawn = null;
      if (removing) { const activation = activate(world); world = activation.world; respawn = activation.respawn; }
      store.saveWorldAndPlayerState(world, { inventory: new Map([[410, 1]]), respawn, gems: 123 });
      const before = world.toJSON();
      const action = removing ? stageOrdinaryFistBreak(world, 2, 2, lookup.byID.get(18), lookup, { sample: 0.99, inventory: new Map([[410, 1]]) }) : activate(world);
      const after = removing ? action.afterWorld : action.world, nextRespawn = removing ? null : action.respawn;
      const blocked = (phase === 'journal' ? store.transactionJournalPath() : phase === 'world' ? store.worldPath(world.name) : join(directory, 'player.json')) + '.tmp';
      mkdirSync(blocked);
      assert.throws(() => store.saveWorldAndPlayerState(after, { inventory: new Map([[410, 1]]), respawn: nextRespawn, gems: 123 }));
      assert.deepEqual(world.toJSON(), before); rmSync(blocked, { recursive: true });
      const recovered = new LocalSandboxStore(directory, { itemLookup: lookup });
      assert.equal(recovered.recoverPendingTransaction().recovered, phase !== 'journal');
      assert.deepEqual(recovered.loadPlayerState().respawn, phase === 'journal' ? respawn : nextRespawn);
      assert.deepEqual(recovered.loadWorld(world.name).toJSON(), phase === 'journal' ? before : after.toJSON());
      assert.equal(recovered.loadPlayerState().gems, 123); assert.equal(existsSync(recovered.transactionJournalPath()), false);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
