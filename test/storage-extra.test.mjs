import { createWorldLockExtra } from "../src/tile-extra.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import {
  applyBasicTileAction,
  isClientInventorySafeItem,
  sanitizeBasicWorld,
} from "../src/sandbox-protocol.mjs";
import {
  applyStorageDialogReturn,
  buildStorageDialog,
} from "../src/interactive-tiles.mjs";
import {
  createStorageExtra,
  sanitizeStorageExtra,
  serializeStorageExtra,
  storageTileHasProtectedContents,
  STORAGE_ITEM_IDS,
} from "../src/storage-extra.mjs";
import {
  applyRectangleEdit,
  parseClearArguments,
} from "../src/world-edit.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));

test("the five audited storage variants use the exact empty string tail", () => {
  assert.equal(STORAGE_ITEM_IDS.size, 5);
  for (const id of STORAGE_ITEM_IDS) assert.equal(byID.get(id)?.type, 97);
  assert.deepEqual(createStorageExtra(), { data: "", contents: [] });
  assert.equal(serializeStorageExtra().toString("hex"), "360000");
});

test("storage contents stay local while the map always emits the proven empty record", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("STORAGE", 10, 10, { itemLookup });
  const tile = world.tileAt(1, 1);
  assert.equal(
    applyBasicTileAction(tile, byID.get(6286), { world }).reason,
    "empty-storage",
  );
  assert.deepEqual(tile.extra, { data: "", contents: [] });
  assert.equal(
    world.serializeTile(1, 1).toString("hex"),
    "8e18000000000100360000",
  );
  tile.extra = {
    data: "untrusted-client-blob",
    contents: [{ itemID: 2, amount: 25 }],
  };
  const restored = LocalWorld.fromJSON(world.toJSON(), { itemLookup });
  assert.deepEqual(restored.tileAt(1, 1).extra, {
    data: "",
    contents: [{ itemID: 2, amount: 25 }],
  });
  assert.equal(
    restored.serializeTile(1, 1).toString("hex"),
    "8e18000000000100360000",
  );
});

test("nonempty or malformed local storage sidecars are break-protected", () => {
  const empty = { fg: 6286, extra: createStorageExtra() };
  const full = {
    fg: 6286,
    extra: createStorageExtra({ contents: [{ itemID: 2, amount: 1 }] }),
  };
  assert.equal(storageTileHasProtectedContents(empty), false);
  assert.equal(storageTileHasProtectedContents(full), true);
  assert.equal(storageTileHasProtectedContents({ fg: 6286 }), true);
  assert.equal(storageTileHasProtectedContents({ fg: 2 }), false);

  const before = structuredClone(full);
  assert.deepEqual(
    applyBasicTileAction(full, byID.get(18)),
    { changed: false, supported: false, reason: "storage-not-empty" },
  );
  assert.deepEqual(full, before);

  const itemLookup = { byID };
  const world = LocalWorld.create("STORAGECLEAR", 10, 10, { itemLookup });
  Object.assign(world.tileAt(2, 2), structuredClone(full));
  const clear = applyRectangleEdit(
    world,
    parseClearArguments(world, "2 2 2 2"),
    null,
    { clear: true, fistItem: byID.get(18) },
  );
  assert.deepEqual(clear.changedTileIndices, []);
  assert.equal(clear.unsupportedReasons.get("storage-not-empty"), 1);
  assert.deepEqual(world.tileAt(2, 2).extra.contents, [
    { itemID: 2, amount: 1 },
  ]);
});

test("world repair preserves patched valid items and removes protected records", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("STORAGEREPAIR", 10, 10, { itemLookup });
  const tile = world.tileAt(1, 1);
  Object.assign(tile, {
    fg: 6286,
    extra: {
      data: "ignored",
      contents: [
        { itemID: 2, amount: 20 },
        { itemID: 9, amount: 1 },
        { itemID: 18, amount: 1 },
        { itemID: 65_535, amount: 1 },
      ],
    },
  });

  assert.equal(sanitizeBasicWorld(world, itemLookup), 1);
  assert.deepEqual(tile.extra, {
    data: "",
    contents: [
      { itemID: 2, amount: 20 },
      { itemID: 9, amount: 1 },
    ],
  });
});

test("local storage dialog deposits and withdraws inventory with admission checks", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("STORAGEUI", 10, 10, { itemLookup });
  Object.assign(world.tileAt(1, 1), { fg: 242, extra: createWorldLockExtra({ ownerUserID: 1 }) });
  const tile = world.tileAt(2, 2);
  Object.assign(tile, { fg: 6286, extra: createStorageExtra() });
  const inventory = new Map([
    [2, 20],
    [18, 1],
  ]);
  const options = {
    inventory,
    itemLookup,
    isInventorySafeItem: isClientInventorySafeItem,
  };

  assert.match(
    buildStorageDialog(
      tile,
      2,
      2,
      "Storage Box Xtreme - Level 1",
      (itemID) => byID.get(itemID)?.name ?? "unknown",
    ),
    /local storage box is empty/,
  );
  const deposited = applyStorageDialogReturn(
    world,
    {
      tilex: "2|",
      tiley: "2|",
      buttonClicked: "storage_deposit|",
      storage_item_id: "2|",
      storage_amount: "7|",
    },
    options,
  );
  assert.equal(deposited.accepted, true);
  assert.equal(deposited.inventoryChanged, true);
  assert.equal(inventory.get(2), 13);
  assert.deepEqual(tile.extra.contents, [{ itemID: 2, amount: 7 }]);

  const withdrawn = applyStorageDialogReturn(
    world,
    {
      tilex: "2",
      tiley: "2",
      buttonClicked: "storage_withdraw",
      storage_item_id: "2",
      storage_amount: "3",
    },
    options,
  );
  assert.equal(withdrawn.accepted, true);
  assert.equal(inventory.get(2), 16);
  assert.deepEqual(tile.extra.contents, [{ itemID: 2, amount: 4 }]);
  assert.equal(world.serializeTile(2, 2).subarray(-3).toString("hex"), "360000");

  const before = sanitizeStorageExtra(tile.extra);
  const protectedTool = applyStorageDialogReturn(
    world,
    {
      tilex: "2",
      tiley: "2",
      buttonClicked: "storage_deposit",
      storage_item_id: "18",
      storage_amount: "1",
    },
    options,
  );
  assert.equal(protectedTool.accepted, false);
  assert.equal(protectedTool.reason, "storage-protected-item");
  assert.deepEqual(tile.extra, before);
  assert.equal(inventory.get(18), 1);
});

test("storage withdrawal respects the item's legal client stack size", () => {
  const itemLookup = { byID };
  const singleStackItem = [...byID.values()].find(
    (item) =>
      item.id !== 18 &&
      item.id !== 32 &&
      item.maxAmount === 1 &&
      isClientInventorySafeItem(item),
  );
  assert.ok(singleStackItem);
  const world = LocalWorld.create("STORAGESTACK", 10, 10, { itemLookup });
  Object.assign(world.tileAt(1, 1), { fg: 242, extra: createWorldLockExtra({ ownerUserID: 1 }) });
  const tile = world.tileAt(2, 2);
  Object.assign(tile, {
    fg: 6286,
    extra: createStorageExtra({
      contents: [{ itemID: singleStackItem.id, amount: 2 }],
    }),
  });
  const inventory = new Map([[singleStackItem.id, 1]]);
  const result = applyStorageDialogReturn(
    world,
    {
      tilex: "2",
      tiley: "2",
      buttonClicked: "storage_withdraw",
      storage_item_id: String(singleStackItem.id),
      storage_amount: "1",
    },
    {
      inventory,
      itemLookup,
      isInventorySafeItem: isClientInventorySafeItem,
    },
  );
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "storage-inventory-stack-full");
  assert.equal(inventory.get(singleStackItem.id), 1);
  assert.equal(tile.extra.contents[0].amount, 2);
});
