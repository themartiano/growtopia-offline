import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import {
  createVendingExtra,
  serializeVendingExtra,
  VENDING_ITEM_IDS,
} from "../src/vending-extra.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));

test("Vending and DigiVend use the exact discriminator-24 four-u32 record", () => {
  assert.deepEqual([...VENDING_ITEM_IDS], [2978, 9268]);
  for (const id of VENDING_ITEM_IDS) assert.equal(byID.get(id)?.type, 62);
  assert.deepEqual(createVendingExtra(), {
    itemID: 0,
    price: 0,
    stock: 0,
    worldLockCount: 0,
  });
  assert.equal(
    serializeVendingExtra({
      itemID: 2,
      price: 3,
      stock: 4,
      worldLockCount: 5,
    }).toString("hex"),
    "1802000000030000000400000005000000",
  );
});

test("empty vending placement round-trips with complete v27 framing", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("VENDING", 10, 10, { itemLookup });
  const tile = world.tileAt(1, 1);
  assert.equal(
    applyBasicTileAction(tile, byID.get(2978), { world }).reason,
    "vending-machine",
  );
  const wire = world.serializeTile(1, 1);
  assert.equal(wire.length, 25);
  assert.equal(
    wire.toString("hex"),
    "a20b0000000001001800000000000000000000000000000000",
  );
  const restored = LocalWorld.fromJSON(world.toJSON(), { itemLookup });
  assert.deepEqual(restored.tileAt(1, 1).extra, createVendingExtra());
});

test("vending prices serialize signed inverse rates and retain private warm-up deadlines", () => {
  const value = { itemID: 2, price: -200, stock: 201, worldLockCount: 5, readyAt: 123456 };
  const wire = serializeVendingExtra(value);
  assert.equal(wire.length, 17);
  assert.equal(wire.readInt32LE(5), -200);
  assert.deepEqual(createVendingExtra(value), value);
  assert.equal(createVendingExtra({price: 0xffffff38}).price, -200);
  const world = LocalWorld.create("VENDSAVE", 10, 10, {itemLookup:{byID}});
  Object.assign(world.tileAt(2,2), {fg:2978, extra:value});
  const restored = LocalWorld.fromJSON(world.toJSON(), {itemLookup:{byID}});
  assert.deepEqual(restored.tileAt(2,2).extra, value);
  assert.equal(restored.serializeTile(2,2).length, 25);
});
