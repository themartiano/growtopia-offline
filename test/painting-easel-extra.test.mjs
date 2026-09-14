import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import {
  createPaintingEaselExtra,
  isPaintingEaselItem,
  PAINTING_EASEL_ITEM_ID,
  PAINTING_EASEL_ITEM_TYPE,
  sanitizePaintingEaselExtra,
  serializePaintingEaselExtra,
  setPaintingEaselDisplayItem,
  TILE_EXTRA_TYPE_PAINTING_EASEL,
} from "../src/painting-easel-extra.mjs";
import {
  applyInteractiveDialogReturn,
  buildPaintingEaselDialog,
} from "../src/interactive-tiles.mjs";
import {
  applyBasicTileAction,
  sanitizeBasicWorld,
} from "../src/sandbox-protocol.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));
const itemLookup = { byID };

test("Painting Easel is the complete pinned type-76 family", () => {
  const family = catalogue.items.filter(
    (item) => item.type === PAINTING_EASEL_ITEM_TYPE,
  );
  assert.deepEqual(family.map((item) => item.id), [PAINTING_EASEL_ITEM_ID]);
  assert.equal(family[0].name, "Painting Easel");
  assert.match(family[0].description, /Wrench this to paint your favorite item/);
  assert.equal(isPaintingEaselItem(family[0]), true);
  assert.equal(TILE_EXTRA_TYPE_PAINTING_EASEL, 35);
});

test("Painting Easel emits discriminator 35, its u32, and the mandatory empty string", () => {
  assert.deepEqual(createPaintingEaselExtra(), { displayedItemID: 0 });
  assert.equal(serializePaintingEaselExtra().toString("hex"), "23000000000000");
  assert.equal(
    serializePaintingEaselExtra({ displayedItemID: 242 }).toString("hex"),
    "23f20000000000",
  );
  assert.equal(
    serializePaintingEaselExtra({ displayedItemID: 15_795 }).toString("hex"),
    "23b33d00000000",
  );
});

test("Painting Easel selection is catalogue-bounded and stale-context safe", () => {
  const tile = {
    fg: PAINTING_EASEL_ITEM_ID,
    extra: createPaintingEaselExtra(),
  };
  const painted = setPaintingEaselDisplayItem(tile, 2, { itemLookup });
  assert.deepEqual(painted, {
    accepted: true,
    changed: true,
    reason: "painting-easel-painted",
  });
  assert.deepEqual(tile.extra, { displayedItemID: 2 });

  assert.equal(
    setPaintingEaselDisplayItem(tile, 15_796, { itemLookup }).accepted,
    false,
  );
  assert.deepEqual(tile.extra, { displayedItemID: 2 });
  assert.deepEqual(
    sanitizePaintingEaselExtra({ displayedItemID: 15_796 }, { itemLookup }),
    { displayedItemID: 0 },
  );

  tile.fg = 2;
  assert.deepEqual(setPaintingEaselDisplayItem(tile, 14, { itemLookup }), {
    accepted: false,
    changed: false,
    reason: "painting-easel-gone",
  });
  assert.deepEqual(tile.extra, { displayedItemID: 2 });
});

test("Painting Easel wrench dialog revalidates, persists, and emits its exact update", () => {
  const world = LocalWorld.create("EASELUI", 10, 10, { itemLookup });
  const tile = world.tileAt(2, 2);
  Object.assign(tile, {
    fg: PAINTING_EASEL_ITEM_ID,
    extra: createPaintingEaselExtra({ displayedItemID: 2 }, { itemLookup }),
  });

  const dialog = buildPaintingEaselDialog(
    tile,
    2,
    2,
    "Dirt|embed_data|tilex|9\né",
    { itemLookup },
  );
  assert.match(dialog, /end_dialog\|painting_easel_edit\|Cancel\|Paint\|/);
  assert.match(dialog, /Favorite item ID\|2\|5\|/);
  assert.doesNotMatch(dialog, /embed_data\|tilex\|9/);

  const painted = applyInteractiveDialogReturn(
    world,
    {
      dialog_name: "painting_easel_edit",
      tilex: "2|",
      tiley: "2|",
      painting_item_id: "14|",
    },
    { itemLookup },
  );
  assert.deepEqual(painted, {
    accepted: true,
    changed: true,
    reason: "painting-easel-painted",
    x: 2,
    y: 2,
  });
  assert.deepEqual(tile.extra, { displayedItemID: 14 });
  assert.equal(
    world.serializeTile(2, 2).toString("hex"),
    "c80d000000000100230e0000000000",
  );

  for (const paintingItemID of ["14|embed_data|tilex|9", "15796", "-1"]) {
    const rejected = applyInteractiveDialogReturn(
      world,
      {
        dialog_name: "painting_easel_edit",
        tilex: "2",
        tiley: "2",
        painting_item_id: paintingItemID,
      },
      { itemLookup },
    );
    assert.equal(rejected.accepted, false);
    assert.deepEqual(tile.extra, { displayedItemID: 14 });
  }

  assert.equal(
    applyInteractiveDialogReturn(
      world,
      {
        dialog_name: "painting_easel_edit",
        tilex: "2",
        tiley: "2",
        painting_item_id: "242",
      },
      { itemLookup: { byID: new Map() } },
    ).reason,
    "invalid-painting-item",
  );
  assert.deepEqual(tile.extra, { displayedItemID: 14 });

  tile.fg = 2;
  assert.equal(
    applyInteractiveDialogReturn(
      world,
      {
        dialog_name: "painting_easel_edit",
        tilex: "2",
        tiley: "2",
        painting_item_id: "242",
      },
      { itemLookup },
    ).reason,
    "painting-easel-gone",
  );
  assert.deepEqual(tile.extra, { displayedItemID: 14 });
});

test("Painting Easel placement, sanitization, and sentinel alignment are exact", () => {
  const world = LocalWorld.create("EASEL", 10, 10, { itemLookup });
  const easel = world.tileAt(0, 0);
  assert.equal(
    applyBasicTileAction(easel, byID.get(PAINTING_EASEL_ITEM_ID), { world })
      .reason,
    "painting-easel",
  );
  assert.equal(
    world.serializeTile(0, 0).toString("hex"),
    "c80d00000000010023000000000000",
  );

  assert.equal(
    setPaintingEaselDisplayItem(easel, 14, { itemLookup }).accepted,
    true,
  );
  assert.equal(sanitizeBasicWorld(world, itemLookup), 0);
  const sentinel = world.tileAt(1, 0);
  Object.assign(sentinel, { fg: 2, bg: 0, parent: 0, flags: 0 });
  delete sentinel.extra;
  const stream = Buffer.concat([
    world.serializeTile(0, 0),
    world.serializeTile(1, 0),
  ]);
  assert.equal(stream.toString("hex"), "c80d000000000100230e00000000000200000000000000");
  assert.equal(stream.readUInt16LE(15), 2, "sentinel starts after 15-byte easel");
});

test("Painting Easel configuration survives a real local-store reload", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-easel-test-"));
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("EASELRELOAD");
    Object.assign(world.tileAt(2, 2), {
      fg: PAINTING_EASEL_ITEM_ID,
      extra: { displayedItemID: 14 },
    });
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup });
    const restored = secondStore.loadWorld("EASELRELOAD");
    assert.deepEqual(restored.tileAt(2, 2).extra, { displayedItemID: 14 });
    assert.equal(
      restored.serializeTile(2, 2).subarray(8).toString("hex"),
      "230e0000000000",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
