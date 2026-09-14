import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { createWorldLockExtra, WORLD_LOCK_STYLE_ITEM_IDS } from "../src/tile-extra.mjs";
import { createStorageExtra, STORAGE_ITEM_IDS } from "../src/storage-extra.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import { stageOrdinaryFistBreak } from "../src/loot-transactions.mjs";
import { applyRectangleEdit, createWorldEditSnapshot, restoreWorldEditSnapshot, parseClearArguments, parseFillArguments } from "../src/world-edit.mjs";

const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function fixture(lockID = 242, contents = []) {
  const world = LocalWorld.create("BOXLOCK", 10, 10, { itemLookup });
  Object.assign(world.tileAt(1, 1), { fg: lockID, extra: createWorldLockExtra({ ownerUserID: 1 }) });
  Object.assign(world.tileAt(3, 2), { fg: 4516, extra: createStorageExtra({ contents }) });
  return world;
}
function act(world, id, x = 1, y = 1) {
  return applyBasicTileAction(world.tileAt(x, y), itemLookup.byID.get(id), { world });
}

test("Untrade-a-Box prevents every supported world lock from being broken or replaced, even when empty", () => {
  for (const id of WORLD_LOCK_STYLE_ITEM_IDS) for (const contents of [[], [{ itemID: 736, amount: 1 }]]) {
    const world = fixture(id, contents);
    const before = JSON.stringify(world.toJSON());
    for (const replacement of [18, 2, 20, 4516, 6286, 932]) {
      const result = act(world, replacement);
      assert.equal(result.changed, false);
      assert.equal(result.reason, "untrade-a-box-lock-protected");
      assert.equal(JSON.stringify(world.toJSON()), before);
    }
    const staged = stageOrdinaryFistBreak(world, 1, 1, itemLookup.byID.get(18), itemLookup, { sample: 0 });
    assert.equal(staged.accepted, false);
    assert.equal(staged.reason, "untrade-a-box-lock-protected");
    assert.equal(JSON.stringify(world.toJSON()), before, "denied removal cannot create loot or change the UID counter");
  }
});

test("every Untrade-a-Box must be removed before the world lock; area locks and backgrounds remain editable", () => {
  const world = fixture();
  Object.assign(world.tileAt(4, 2), { fg: 4516, extra: createStorageExtra() });
  assert.equal(act(world, 14).changed, true);
  assert.equal(world.tileAt(1, 1).fg, 242);
  assert.equal(act(world, 32).reason, "wrench");
  assert.equal(act(world, 18, 3, 2).changed, true);
  assert.equal(act(world, 18).reason, "untrade-a-box-lock-protected");
  assert.equal(act(world, 18, 4, 2).changed, true);
  assert.equal(act(world, 18).changed, true);
  assert.equal(world.tileAt(1, 1).fg, 0);
  for (const id of [202, 204, 206, 4994]) assert.equal(act(fixture(id), 18).changed, true);
  for (const id of [...STORAGE_ITEM_IDS].filter((id) => id !== 4516)) {
    const other = fixture();
    other.tileAt(3, 2).fg = id;
    assert.equal(act(other, 18).changed, true);
  }
});

test("nonempty or malformed storage cannot be erased by direct replacement, same-item reset or rectangle fills", () => {
  for (const id of STORAGE_ITEM_IDS) for (const extra of [createStorageExtra({ contents: [{ itemID: 2, amount: 7 }] }), undefined]) {
    const world = fixture();
    Object.assign(world.tileAt(3, 2), { fg: id, extra });
    const before = structuredClone(world.tileAt(3, 2));
    for (const replacement of [18, id, 2, 20, 932]) {
      assert.equal(act(world, replacement, 3, 2).reason, "storage-not-empty");
      assert.deepEqual(world.tileAt(3, 2), before);
    }
    const filled = applyRectangleEdit(world, parseFillArguments(world, "2 3 2 3 2"), itemLookup.byID.get(2));
    assert.deepEqual(filled.changedTileIndices, []);
    assert.equal(filled.unsupportedReasons.get("storage-not-empty"), 1);
    assert.deepEqual(world.tileAt(3, 2), before);
  }
});

test("rectangle clear/fill cannot bypass the box's World Lock protection; removing the box releases it", () => {
  const world = fixture();
  for (const clear of [false, true]) {
    const rectangle = clear ? parseClearArguments(world, "1 1 1 1") : parseFillArguments(world, "2 1 1 1 1");
    const result = applyRectangleEdit(world, rectangle, clear ? null : itemLookup.byID.get(2), { clear, fistItem: itemLookup.byID.get(18) });
    assert.deepEqual(result.changedTileIndices, []);
    assert.equal(result.unsupportedReasons.get("untrade-a-box-lock-protected"), 1);
  }
  assert.equal(act(world, 18, 3, 2).changed, true);
  const result = applyRectangleEdit(world, parseClearArguments(world, "1 1 1 1"), null, { clear: true, fistItem: itemLookup.byID.get(18) });
  assert.deepEqual(result.changedTileIndices, [11]);
});


test("undo validates all tiles before removing a protected lock and permits an empty box plus lock removal together", () => {
  const world = fixture();
  const snapshot = createWorldEditSnapshot(world);
  snapshot.tiles[11] = { fg: 0, bg: 0, parent: 0, flags: 0 };
  snapshot.tiles[12] = { fg: 2, bg: 0, parent: 0, flags: 0 };
  snapshot.tileIndices = [12, 11];
  const before = JSON.stringify(world.toJSON());
  assert.equal(restoreWorldEditSnapshot(world, snapshot).reason, "untrade-a-box-lock-protected");
  assert.equal(JSON.stringify(world.toJSON()), before, "a rejected later tile cannot leave an earlier tile changed");
  snapshot.tiles[23] = { fg: 0, bg: 0, parent: 0, flags: 0 };
  snapshot.tileIndices.push(23);
  assert.equal(restoreWorldEditSnapshot(world, snapshot).accepted, true);
  assert.equal(world.tileAt(1, 1).fg, 0);
  assert.equal(world.tileAt(3, 2).fg, 0);
});

test("undo cannot discard later deposits or duplicate already withdrawn storage contents", () => {
  for (const [oldAmount, currentAmount] of [[0, 7], [7, 0], [7, 4]]) {
    const world = fixture(242, oldAmount ? [{ itemID: 2, amount: oldAmount }] : []);
    const snapshot = createWorldEditSnapshot(world);
    snapshot.tileIndices = [23];
    world.tileAt(3, 2).extra = createStorageExtra({ contents: currentAmount ? [{ itemID: 2, amount: currentAmount }] : [] });
    const before = JSON.stringify(world.toJSON());
    assert.equal(restoreWorldEditSnapshot(world, snapshot).reason, "storage-not-empty");
    assert.equal(JSON.stringify(world.toJSON()), before);
  }
  const world = fixture(242, [{ itemID: 2, amount: 7 }]);
  const snapshot = createWorldEditSnapshot(world);
  snapshot.tileIndices = [23];
  world.tileAt(3, 2).bg = 14;
  assert.equal(restoreWorldEditSnapshot(world, snapshot).accepted, true, "unchanged stored items do not prevent undoing a background edit");
  assert.equal(world.tileAt(3, 2).bg, 0);
  assert.equal(world.tileAt(3, 2).extra.contents[0].amount, 7);
});
