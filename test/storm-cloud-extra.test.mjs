import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import {
  applyBasicTileAction,
  sanitizeBasicWorld,
} from "../src/sandbox-protocol.mjs";
import {
  createStormCloudExtra,
  isStormCloudItem,
  sanitizeStormCloudExtra,
  serializeStormCloudExtra,
  STORM_CLOUD_ITEM_ID,
  STORM_CLOUD_ITEM_TYPE,
  TILE_EXTRA_TYPE_STORM_CLOUD,
} from "../src/storm-cloud-extra.mjs";
import { serializeTileRecord } from "../src/tile-extra.mjs";
import { applyRectangleEdit, parseFillArguments } from "../src/world-edit.mjs";

const catalogue = decodeItemCatalog(
  fs.readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const itemLookup = buildItemLookup(catalogue.items);

test("pins Storm Cloud as the complete type-126 catalogue family", () => {
  const family = catalogue.items.filter(
    (item) => item.type === STORM_CLOUD_ITEM_TYPE,
  );
  assert.deepEqual(family.map(({ id, name }) => ({ id, name })), [
    { id: STORM_CLOUD_ITEM_ID, name: "Storm Cloud" },
  ]);
  assert.equal(isStormCloudItem(family[0]), true);
  assert.equal(isStormCloudItem({ id: STORM_CLOUD_ITEM_ID, type: 17 }), false);
  assert.doesNotMatch(family[0].description, /wrench/iu);
  assert.match(family[0].description, /shocking sense of humor/iu);
});

test("serializes the exact immutable discriminator-72 constructor record", () => {
  assert.equal(TILE_EXTRA_TYPE_STORM_CLOUD, 72);
  assert.deepEqual(createStormCloudExtra(), { kind: "storm-cloud" });
  assert.deepEqual(
    sanitizeStormCloudExtra({ state: 0xffff_ffff, timer: "invented" }),
    { kind: "storm-cloud" },
    "persisted input cannot invent unproven runtime state",
  );
  assert.equal(
    serializeStormCloudExtra().toString("hex"),
    "48000000000100000000000000",
  );
  assert.equal(
    serializeTileRecord({
      fg: STORM_CLOUD_ITEM_ID,
      bg: 14,
      parent: 0,
      flags: 0,
      extra: { state: 7 },
    }).toString("hex"),
    "221c0e000000010048000000000100000000000000",
  );
});

test("normal and rectangle placement use the fixed Storm Cloud record", () => {
  const world = LocalWorld.create("STORMCLOUD", 10, 10, { itemLookup });
  const item = itemLookup.byID.get(STORM_CLOUD_ITEM_ID);
  const tile = world.tileAt(2, 2);
  Object.assign(tile, { fg: 0, bg: 14, parent: 0, flags: 0 });

  const placed = applyBasicTileAction(tile, item, { world });
  assert.equal(placed.reason, "storm-cloud");
  assert.equal(placed.changed, true);
  assert.deepEqual(tile.extra, { kind: "storm-cloud" });
  assert.equal(sanitizeBasicWorld(world, itemLookup), 0);
  assert.equal(
    world.serializeTile(2, 2).toString("hex"),
    "221c0e000000010048000000000100000000000000",
  );

  const rectangle = parseFillArguments(world, `${STORM_CLOUD_ITEM_ID} 3 2 4 2`);
  const filled = applyRectangleEdit(world, rectangle, item);
  assert.deepEqual(filled.changedTileIndices, [23, 24]);
  assert.deepEqual(world.tileAt(3, 2).extra, { kind: "storm-cloud" });
  assert.deepEqual(world.tileAt(4, 2).extra, { kind: "storm-cloud" });
});

test("Storm Cloud framing survives a real local-store reload", () => {
  const directory = fs.mkdtempSync(join(tmpdir(), "growtopia-storm-cloud-test-"));
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("STORMRELOAD");
    Object.assign(world.tileAt(2, 2), {
      fg: STORM_CLOUD_ITEM_ID,
      bg: 14,
      parent: 0,
      flags: 0,
      extra: { state: 123, unsafeTail: [1, 2, 3] },
    });
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup });
    const restored = secondStore.loadWorld("STORMRELOAD").tileAt(2, 2);
    assert.deepEqual(restored.extra, { kind: "storm-cloud" });
    assert.equal(
      serializeTileRecord(restored).toString("hex"),
      "221c0e000000010048000000000100000000000000",
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
