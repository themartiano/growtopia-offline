import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { createWorldLockExtra } from "../src/tile-extra.mjs";
import { createStorageExtra, sanitizeStorageExtra, STORAGE_STACK_CAPACITIES } from "../src/storage-extra.mjs";
import { isClientInventorySafeItem } from "../src/sandbox-protocol.mjs";
import { stageInteractiveDialogReturn } from "../src/interactive-transactions.mjs";
import { buildStorageDialog } from "../src/interactive-tiles.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function fixture(id, contents = []) {
  const world = LocalWorld.create("CAPACITY", 10, 10, { itemLookup });
  Object.assign(world.tileAt(1, 1), { fg: 242, extra: createWorldLockExtra() });
  Object.assign(world.tileAt(2, 2), { fg: id, extra: createStorageExtra({ contents }) });
  return world;
}
function transfer(world, inventory, itemID, amount, action = "deposit") {
  return stageInteractiveDialogReturn(world, {
    dialog_name: "storage_edit", tilex: "2", tiley: "2", buttonClicked: `storage_${action}`, storage_item_id: String(itemID), storage_amount: String(amount),
  }, { inventory, itemLookup, isInventorySafeItem: isClientInventorySafeItem });
}

test("storage uses 20/40/90 stack capacities and can fill an existing stack when all slots are occupied", () => {
  assert.deepEqual([...STORAGE_STACK_CAPACITIES], [[4516, 20], [6286, 20], [6288, 40], [6290, 90], [10584, 20]]);
  for (const [id, capacity] of STORAGE_STACK_CAPACITIES) {
    const itemID = id === 4516 ? 736 : 2;
    const world = fixture(id, Array.from({ length: capacity - 1 }, () => ({ itemID, amount: 200 })));
    const deposited = transfer(world, new Map([[itemID, 200]]), itemID, 200);
    assert.equal(deposited.accepted, true);
    assert.equal(deposited.world.tileAt(2, 2).extra.contents.length, capacity);
    assert.match(buildStorageDialog(deposited.world.tileAt(2, 2), 2, 2), new RegExp(`${capacity}/${capacity} stacks used`));
    assert.equal(transfer(deposited.world, new Map([[itemID, 1]]), itemID, 1).reason, "storage-slots-full");
    const partial = transfer(deposited.world, new Map(), itemID, 190, "withdraw");
    assert.equal(partial.accepted, true);
    const refill = transfer(partial.world, partial.inventory, itemID, 190);
    assert.equal(refill.accepted, true);
    assert.equal(refill.world.tileAt(2, 2).extra.contents.length, capacity);
    assert.equal(refill.world.tileAt(2, 2).extra.contents.reduce((n, entry) => n + entry.amount, 0), capacity * 200);
  }
});

test("repeated item stacks retain their count, order and partial amounts across normalization and restart", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-storage-capacity-"));
  try {
    const contents = Array.from({ length: 90 }, (_, index) => ({ itemID: 2, amount: index === 0 ? 195 : 200 }));
    assert.deepEqual(sanitizeStorageExtra({ contents }).contents, contents);
    const store = new LocalSandboxStore(directory, { itemLookup });
    const world = fixture(6290, contents);
    store.saveWorldAndPlayerState(world, { inventory: new Map([[2, 5]]) });
    const reloaded = new LocalSandboxStore(directory, { itemLookup });
    assert.deepEqual(reloaded.loadWorld("CAPACITY").tileAt(2, 2).extra.contents, contents);
    const filled = transfer(reloaded.loadWorld("CAPACITY"), reloaded.loadPlayerState().inventory, 2, 5);
    assert.equal(filled.accepted, true);
    assert.equal(filled.world.tileAt(2, 2).extra.contents[0].amount, 200);
    const smallBox = fixture(6286, contents);
    assert.equal(transfer(smallBox, new Map([[2, 200]]), 2, 200).reason, "storage-slots-full");
    assert.equal(transfer(smallBox, new Map(), 2, 200, "withdraw").accepted, true, "older oversized saves stay recoverable");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("deposits start a separate stack when no existing stack fits the whole transfer", () => {
  const world = fixture(6286, [{ itemID: 2, amount: 195 }]);
  const result = transfer(world, new Map([[2, 10]]), 2, 10);
  assert.deepEqual(result.world.tileAt(2, 2).extra.contents, [{ itemID: 2, amount: 195 }, { itemID: 2, amount: 10 }]);
  const withdrawn = transfer(result.world, new Map(), 2, 195, "withdraw");
  assert.deepEqual(withdrawn.world.tileAt(2, 2).extra.contents, [{ itemID: 2, amount: 10 }]);
});

test("Untrade-a-Box rejects tradeable deposits but releases legacy contents; fish recover only as whole weights", () => {
  const world = fixture(4516, [{ itemID: 2, amount: 7 }]);
  assert.equal(transfer(world, new Map([[2, 10]]), 2, 10).reason, "storage-tradeable-item");
  assert.equal(transfer(world, new Map(), 2, 7, "withdraw").inventory.get(2), 7);
  const fishID = 3000;
  assert.equal(itemLookup.byID.get(fishID).type, 64);
  const fishWorld = fixture(6286, [{ itemID: fishID, amount: 12 }]);
  assert.equal(transfer(fishWorld, new Map([[fishID, 12]]), fishID, 12).reason, "storage-live-fish");
  assert.equal(transfer(fishWorld, new Map(), fishID, 6, "withdraw").reason, "storage-whole-fish-required");
  assert.equal(transfer(fishWorld, new Map([[fishID, 3]]), fishID, 12, "withdraw").reason, "storage-fish-already-held");
  assert.equal(transfer(fishWorld, new Map(), fishID, 12, "withdraw").inventory.get(fishID), 12);
  assert.deepEqual(fishWorld.tileAt(2, 2).extra.contents, [{ itemID: fishID, amount: 12 }]);
});
