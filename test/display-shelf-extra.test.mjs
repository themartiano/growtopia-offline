import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  createDisplayShelfExtra,
  DISPLAY_SHELF_ITEM_IDS,
  serializeDisplayShelfExtra,
} from "../src/display-shelf-extra.mjs";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import {
  applyDisplayShelfDialogReturn,
  buildDisplayShelfDialog,
} from "../src/interactive-tiles.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));

test("all four Display Shelf variants use discriminator 43 plus four u32 IDs", () => {
  assert.equal(DISPLAY_SHELF_ITEM_IDS.size, 4);
  for (const id of DISPLAY_SHELF_ITEM_IDS) assert.equal(byID.get(id)?.type, 83);
  assert.deepEqual(createDisplayShelfExtra(), { itemIDs: [0, 0, 0, 0] });
  assert.equal(
    serializeDisplayShelfExtra({ itemIDs: [2, 14, 156, 242] }).toString("hex"),
    "2b020000000e0000009c000000f2000000",
  );
});

test("Display Shelf placement emits a complete 25-byte tile record", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("SHELVES", 10, 10, { itemLookup });
  const tile = world.tileAt(1, 1);
  assert.equal(
    applyBasicTileAction(tile, byID.get(3794), { world }).reason,
    "display-shelf",
  );
  assert.equal(
    world.serializeTile(1, 1).toString("hex"),
    "d20e0000000001002b00000000000000000000000000000000",
  );
});

test("Display Shelf dialog validates and persists four local display slots", () => {
  const world = LocalWorld.create("SHELFUI", 10, 10);
  Object.assign(world.tileAt(2, 2), {
    fg: 3794,
    extra: createDisplayShelfExtra(),
  });
  assert.match(
    buildDisplayShelfDialog(
      world.tileAt(2, 2),
      2,
      2,
      "Display Shelf",
      ["Dirt", "Cave Background"],
    ),
    /Slot 1 \(Dirt\)/,
  );
  const result = applyDisplayShelfDialogReturn(world, {
    tilex: "2|",
    tiley: "2|",
    shelf_item_1: "2|",
    shelf_item_2: "14",
    shelf_item_3: "156",
    shelf_item_4: "0",
  });
  assert.equal(result.accepted, true);
  assert.deepEqual(world.tileAt(2, 2).extra, {
    itemIDs: [2, 14, 156, 0],
  });
  assert.equal(
    applyDisplayShelfDialogReturn(world, {
      tilex: "2|",
      tiley: "2|",
      shelf_item_1: "99999",
      shelf_item_2: "14",
      shelf_item_3: "156",
      shelf_item_4: "0",
    }).accepted,
    false,
  );
});

