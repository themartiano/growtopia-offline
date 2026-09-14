import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import {
  applyInteractiveDialogReturn,
  applyPathMarkerDialogReturn,
  buildPathMarkerDialog,
  findDoorArrival,
} from "../src/interactive-tiles.mjs";
import {
  PATH_MARKER_ITEM_IDS,
  PATH_MARKER_ITEM_TYPE,
  createPathMarkerExtra,
  normalizePathMarkerID,
  serializePathMarkerExtra,
} from "../src/path-marker-extra.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));
const itemLookup = { byID };

test("the four destination-only markers are pinned type-10 items", () => {
  assert.deepEqual([...PATH_MARKER_ITEM_IDS], [1684, 1912, 4446, 4482]);
  for (const itemID of PATH_MARKER_ITEM_IDS) {
    assert.equal(byID.get(itemID)?.type, PATH_MARKER_ITEM_TYPE);
  }
  assert.equal(normalizePathMarkerID(" `2entry "), "ENTRY");
  assert.equal(normalizePathMarkerID("A|B"), null);
  assert.equal(normalizePathMarkerID("A".repeat(12)), null);
});

test("configured marker IDs stay local while the exact wire is always empty", () => {
  assert.deepEqual(createPathMarkerExtra({ id: "entry" }), {
    kind: "path-marker",
    id: "ENTRY",
  });
  assert.equal(serializePathMarkerExtra().toString("hex"), "020000ffffffff");
  const world = LocalWorld.create("MARKERS", 10, 10, { itemLookup });
  const tile = world.tileAt(1, 5);
  tile.bg = 14;
  assert.equal(
    applyBasicTileAction(tile, byID.get(1684), { world }).reason,
    "path-marker",
  );
  assert.equal(
    world.serializeTile(1, 5).toString("hex"),
    "94060e0000000100020000ffffffff",
  );
  tile.extra = createPathMarkerExtra({ id: "ENTRY" });
  assert.equal(
    world.serializeTile(1, 5).toString("hex"),
    "94060e0000000100020000ffffffff",
  );
  assert.equal(sanitizeBasicWorld(world, itemLookup), 0);
});

test("marker wrenching persists a destination-only ID and Doors resolve it", () => {
  const world = LocalWorld.create("MARKERROUTE", 10, 10, { itemLookup });
  Object.assign(world.tileAt(2, 2), {
    fg: 1684,
    extra: createPathMarkerExtra(),
  });
  assert.match(buildPathMarkerDialog(world.tileAt(2, 2), 2, 2), /marker_id/);
  const edited = applyPathMarkerDialogReturn(world, {
    tilex: "2|",
    tiley: "2|",
    marker_id: "entry|",
  });
  assert.equal(edited.accepted, true);
  assert.deepEqual(world.tileAt(2, 2).extra, {
    kind: "path-marker",
    id: "ENTRY",
  });
  assert.deepEqual(findDoorArrival(world, "ENTRY"), {
    x: 2,
    y: 2,
    source: "path-marker",
  });

  Object.assign(world.tileAt(1, 1), {
    fg: 12,
    extra: { label: "", destination: "", id: "", flags: 0 },
  });
  const duplicateDoor = applyInteractiveDialogReturn(world, {
    dialog_name: "door_edit",
    tilex: "1",
    tiley: "1",
    door_name: "",
    door_target: "",
    door_id: "ENTRY",
    checkbox_locked: "1",
  });
  assert.equal(duplicateDoor.accepted, false);
  assert.equal(duplicateDoor.reason, "duplicate-door-id");
});

test("path-marker local IDs survive a real Store reload", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-marker-test-"));
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("MARKERRELOAD");
    Object.assign(world.tileAt(3, 3), {
      fg: 1912,
      extra: createPathMarkerExtra({ id: "LANDING" }),
    });
    firstStore.saveWorld(world);
    const restored = new LocalSandboxStore(directory, { itemLookup })
      .loadWorld("MARKERRELOAD");
    assert.deepEqual(restored.tileAt(3, 3).extra, {
      kind: "path-marker",
      id: "LANDING",
    });
    assert.equal(
      restored.serializeTile(3, 3).subarray(8).toString("hex"),
      "020000ffffffff",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
