import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
  BEDROCK_ITEM_ID,
  DATA_BEDROCK_ITEM_IDS,
  isDataBedrockItem,
  isPermanentBedrockBoundaryTile,
  isPlainStrongItem,
  PLAIN_STRONG_ITEM_IDS,
  STRONG_ITEM_TYPE,
} from "../src/strong-tiles.mjs";

const itemData = readFileSync(
  new URL("../runtime/items-v5.33-osx.dat", import.meta.url),
);
const catalog = decodeItemCatalog(itemData);
const lookup = buildItemLookup(catalog.items);

function evenIDs(first, last) {
  const result = [];
  for (let id = first; id <= last; id += 2) result.push(id);
  return result;
}

const expectedPlainIDs = [
  BEDROCK_ITEM_ID,
  ...evenIDs(6550, 6664),
  ...evenIDs(6698, 6730),
  6736,
  6738,
  6740,
  6742,
  6746,
  7372,
  ...evenIDs(11912, 11948),
  ...evenIDs(11952, 11984),
  ...evenIDs(12032, 12040),
  12334,
  12336,
  12338,
  12340,
  14908,
];
const expectedDataIDs = [3760, 6546, 14910];

test("pins the exact type-15 catalogue partition without inferring future IDs", () => {
  const type15 = catalog.items.filter((item) => item.type === STRONG_ITEM_TYPE);
  assert.equal(type15.length, 131);
  assert.equal(PLAIN_STRONG_ITEM_IDS.size, 128);
  assert.equal(DATA_BEDROCK_ITEM_IDS.size, 3);
  assert.deepEqual([...PLAIN_STRONG_ITEM_IDS], expectedPlainIDs);
  assert.deepEqual([...DATA_BEDROCK_ITEM_IDS], expectedDataIDs);
  assert.deepEqual(
    type15.filter(isPlainStrongItem).map((item) => item.id),
    expectedPlainIDs,
  );
  assert.deepEqual(
    type15.filter(isDataBedrockItem).map((item) => item.id),
    expectedDataIDs,
  );
  assert.equal(
    type15.filter(
      (item) => !isPlainStrongItem(item) && !isDataBedrockItem(item),
    ).length,
    0,
  );
  assert.equal(PLAIN_STRONG_ITEM_IDS.has(16208), false);
  assert.equal(DATA_BEDROCK_ITEM_IDS.has(16208), false);
});

test("all 128 plain strong items place as base-eight records with sentinel alignment", () => {
  const world = LocalWorld.create("STRONGWIRE", 20, 10, { itemLookup: lookup });
  for (let index = 0; index < expectedPlainIDs.length; index += 1) {
    const item = lookup.byID.get(expectedPlainIDs[index]);
    const tile = world.tiles[index];
    const result = applyBasicTileAction(tile, item, { world, allowProtectedEdits: true });
    assert.equal(result.reason, "foreground", item.name);
    assert.equal(result.supported, true, item.name);
    assert.equal(tile.extra, undefined, item.name);
    const record = world.serializeTile(index % world.width, Math.floor(index / world.width));
    assert.equal(record.length, 8, item.name);
    assert.equal(record.readUInt16LE(0), item.id, item.name);
    assert.equal(record.readUInt16LE(6) & 1, 0, item.name);
  }

  const sentinelIndex = expectedPlainIDs.length;
  Object.assign(world.tiles[sentinelIndex], {
    fg: 2,
    bg: 14,
    parent: 0,
    flags: 0,
  });
  assert.equal(sanitizeBasicWorld(world, lookup), 0);

  const stream = world.serialize();
  const firstTileOffset = 20 + Buffer.byteLength(world.name) + 5;
  for (let index = 0; index < expectedPlainIDs.length; index += 1) {
    const offset = firstTileOffset + index * 8;
    assert.equal(stream.readUInt16LE(offset), expectedPlainIDs[index]);
    assert.equal(stream.readUInt16LE(offset + 6) & 1, 0);
  }
  const sentinelOffset = firstTileOffset + sentinelIndex * 8;
  assert.ok(
    stream
      .subarray(sentinelOffset, sentinelOffset + 8)
      .equals(world.serializeTile(8, 6)),
  );
});

test("Data Bedrock carriers fail closed without mutating a tile and sanitize away", () => {
  const target = {
    fg: 12,
    bg: 14,
    parent: 0,
    flags: 0x80,
    extra: { label: "safe", destination: "EXIT", id: "D", flags: 0 },
  };
  for (const itemID of expectedDataIDs) {
    const before = structuredClone(target);
    assert.deepEqual(
      applyBasicTileAction(target, lookup.byID.get(itemID)),
      {
        changed: false,
        supported: false,
        reason: "internal-data-bedrock",
      },
    );
    assert.deepEqual(target, before);
  }

  const world = LocalWorld.create("DATACLEAN", 10, 10, { itemLookup: lookup });
  for (let index = 0; index < expectedDataIDs.length; index += 1) {
    Object.assign(world.tiles[index], {
      fg: expectedDataIDs[index],
      bg: 14,
      parent: 0,
      flags: 0xffff,
      extra: { unsafe: true },
    });
  }
  assert.ok(sanitizeBasicWorld(world, lookup) >= expectedDataIDs.length);
  for (let index = 0; index < expectedDataIDs.length; index += 1) {
    assert.deepEqual(world.tiles[index], {
      fg: 0,
      bg: 14,
      parent: 0,
      flags: 0x400,
    });
  }
});

test("strong tiles persist and require admin mode to erase", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-strong-test-"));
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup: lookup });
    const world = firstStore.loadWorld("STRONGSAVE");
    const bottom = world.tileAt(2, world.height - 1);
    const above = world.tileAt(2, 2);
    assert.equal(isPermanentBedrockBoundaryTile(world, bottom), true);
    assert.equal(isPermanentBedrockBoundaryTile(world, above), false);

    const hull = lookup.byID.get(6550);
    assert.equal(applyBasicTileAction(above, hull, { world }).reason, "foreground");
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup: lookup });
    const restored = secondStore.loadWorld("STRONGSAVE");
    assert.equal(restored.tileAt(2, 2).fg, 6550);
    assert.equal(restored.serializeTile(2, 2).length, 8);
    assert.deepEqual(
      applyBasicTileAction(
        restored.tileAt(2, restored.height - 1),
        lookup.byID.get(18),
        { world: restored },
      ),
      {
        changed: false,
        supported: false,
        reason: "bedrock-permanent",
      },
    );
    assert.equal(applyBasicTileAction(restored.tileAt(2, 2), lookup.byID.get(18), {
      world: restored,
    }).reason, "strong-block-protected");
    assert.equal(restored.tileAt(2, 2).fg, 6550);
    assert.equal(applyBasicTileAction(restored.tileAt(2, 2), lookup.byID.get(18), {
      world: restored,
      allowProtectedEdits: true,
    }).reason, "fist");
    secondStore.saveWorld(restored);

    const thirdStore = new LocalSandboxStore(directory, { itemLookup: lookup });
    assert.equal(thirdStore.loadWorld("STRONGSAVE").tileAt(2, 2).fg, 0);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
