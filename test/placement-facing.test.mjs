import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import {
  applyBasicTileAction,
  applyTimedTilePunch,
  sanitizeBasicWorld,
  toggleClassicChest,
} from "../src/sandbox-protocol.mjs";
import {
  activateCheckpointTile,
  TILE_FLAG_IS_ON,
  TILE_FLAG_OPEN_TO_PUBLIC,
} from "../src/mechanical-tiles.mjs";
import {
  applyPlacementFacingFlag,
  CATALOG_ITEM_FLAG_FLIPPABLE,
  GAME_PACKET_FLAG_FACING_LEFT,
  isFlippableItem,
  TILE_FLAG_FLIPPED_X,
} from "../src/placement-facing.mjs";
import {
  applyRectangleEdit,
  parseFillArguments,
} from "../src/world-edit.mjs";

const catalogue = decodeItemCatalog(
  fs.readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const itemLookup = {
  byID: new Map(catalogue.items.map((item) => [item.id, item])),
};

function freshPlacement(item, { tankState = 0, flags = 0 } = {}) {
  const world = LocalWorld.create("FACING", 10, 10, { itemLookup });
  const tile = world.tileAt(2, 2);
  Object.assign(tile, { fg: 0, bg: 0, parent: 0, flags });
  delete tile.extra;
  const result = applyBasicTileAction(tile, item, { world, tankState });
  return { result, tile, world };
}

const placementCensus = catalogue.items.map((item) => {
  const { result, tile } = freshPlacement(item);
  const layer =
    item.id !== 0 && result.supported && result.changed && tile.fg === item.id
      ? "foreground"
      : item.id !== 0 && result.supported && result.changed && tile.bg === item.id
        ? "background"
        : null;
  return { item, layer };
});
const supportedForegrounds = placementCensus
  .filter(({ layer }) => layer === "foreground")
  .map(({ item }) => item);
const supportedBackgrounds = placementCensus
  .filter(({ layer }) => layer === "background")
  .map(({ item }) => item);
const flippableForegrounds = supportedForegrounds.filter(isFlippableItem);
const flippableBackgrounds = supportedBackgrounds.filter(isFlippableItem);

function countsByType(items) {
  const counts = {};
  for (const item of items) counts[item.type] = (counts[item.type] ?? 0) + 1;
  return counts;
}

test("pins the universal facing catalogue census to already-supported paths", () => {
  // Magic Egg uses owned placement into Bunny Egg, never an ordinary seed tile.
  assert.equal(supportedForegrounds.length, 10_295); // Includes Acid, Evil Eye, Silkworm Gorilla and the two audited treasures.
  assert.equal(flippableForegrounds.length, 614);
  assert.equal(supportedBackgrounds.length, 326);
  assert.equal(flippableBackgrounds.length, 43);
  assert.deepEqual(countsByType(flippableForegrounds), {
    2: 6,
    5: 1,
    6: 6,
    7: 18,
    9: 7,
    10: 8,
    11: 10,
    12: 35,
    14: 20,
    15: 62,
    16: 2,
    17: 340,
    21: 7,
    24: 1,
    25: 7,
    27: 12,
    31: 4,
    32: 7,
    34: 1,
    38: 13,
    46: 1,
    49: 10,
    55: 2,
    59: 1,
    60: 7,
    69: 4,
    74: 1,
    88: 2,
    93: 1,
    97: 5,
    122: 12,
    134: 1,
  });
  assert.deepEqual(countsByType(flippableBackgrounds), { 18: 43 });
});

test("the centralized helper changes only FLIPPED_X for flippable items", () => {
  const flippable = { flags: CATALOG_ITEM_FLAG_FLIPPABLE };
  const fixed = { flags: 0 };
  assert.equal(
    applyPlacementFacingFlag(0x81e0, flippable),
    0x81c0,
    "facing right clears only tile bit 5",
  );
  assert.equal(
    applyPlacementFacingFlag(0x81c0, flippable, {
      tankState: 0x0008 | GAME_PACKET_FLAG_FACING_LEFT,
    }),
    0x81e0,
    "Tank bit 4 sets only tile bit 5",
  );
  assert.equal(
    applyPlacementFacingFlag(0x81e0, fixed),
    0x81e0,
    "a nonflippable placement leaves prior facing untouched",
  );
});

test("all supported catalogue placements apply facing without false positives", () => {
  for (const item of [...flippableForegrounds, ...flippableBackgrounds]) {
    const right = freshPlacement(item);
    assert.equal(
      right.tile.flags & TILE_FLAG_FLIPPED_X,
      0,
      `${item.id} ${item.name}: right/default`,
    );
    const left = freshPlacement(item, {
      tankState: GAME_PACKET_FLAG_FACING_LEFT,
    });
    assert.equal(
      left.tile.flags & TILE_FLAG_FLIPPED_X,
      TILE_FLAG_FLIPPED_X,
      `${item.id} ${item.name}: left`,
    );
  }

  for (const item of [
    ...supportedForegrounds.filter((candidate) => !isFlippableItem(candidate)),
    ...supportedBackgrounds.filter((candidate) => !isFlippableItem(candidate)),
  ]) {
    const left = freshPlacement(item, {
      tankState: GAME_PACKET_FLAG_FACING_LEFT,
    });
    assert.equal(
      left.tile.flags & TILE_FLAG_FLIPPED_X,
      0,
      `${item.id} ${item.name}: nonflippable placement must not invent facing`,
    );
    const preserved = freshPlacement(item, {
      flags: TILE_FLAG_FLIPPED_X,
    });
    assert.equal(
      preserved.tile.flags & TILE_FLAG_FLIPPED_X,
      TILE_FLAG_FLIPPED_X,
      `${item.id} ${item.name}: nonflippable replacement preserves facing`,
    );
  }
});

test("foreground TileExtra families and ordinary type 15/17 share facing", () => {
  const representatives = [
    [886, "door"],
    [24, "sign"],
    [1684, "path-marker"],
    [866, "provider"],
    [1420, "mannequin"],
    [2208, "phone-booth"],
    [2646, "spotlight"],
    [3394, "country-flag"],
    [6286, "empty-storage"],
    [10058, "special-weather-controller"],
    [6554, "foreground"],
    [218, "foreground"],
  ];
  for (const [itemID, reason] of representatives) {
    const item = itemLookup.byID.get(itemID);
    assert.equal(isFlippableItem(item), true, `${itemID} catalogue flag`);
    const { result, tile, world } = freshPlacement(item, {
      tankState: GAME_PACKET_FLAG_FACING_LEFT,
    });
    assert.equal(result.reason, reason, `${itemID} reason`);
    assert.equal(tile.flags & TILE_FLAG_FLIPPED_X, TILE_FLAG_FLIPPED_X);
    assert.ok(world.serializeTile(2, 2).length >= 8, `${itemID} framing`);
    assert.equal(sanitizeBasicWorld(world, itemLookup), 0, `${itemID} sanitize`);
  }
});

test("facing composes with Gateway, Checkpoint, and classic chest state", () => {
  const gateway = freshPlacement(itemLookup.byID.get(224), {
    tankState: GAME_PACKET_FLAG_FACING_LEFT,
  });
  assert.equal(
    gateway.tile.flags,
    TILE_FLAG_FLIPPED_X | TILE_FLAG_OPEN_TO_PUBLIC,
  );
  assert.equal(sanitizeBasicWorld(gateway.world, itemLookup), 0);

  const checkpoint = freshPlacement(itemLookup.byID.get(1770), {
    tankState: GAME_PACKET_FLAG_FACING_LEFT,
  });
  assert.equal(
    activateCheckpointTile(checkpoint.world, 2, 2, itemLookup).accepted,
    true,
  );
  assert.equal(
    checkpoint.tile.flags,
    TILE_FLAG_FLIPPED_X | TILE_FLAG_IS_ON,
  );
  assert.equal(sanitizeBasicWorld(checkpoint.world, itemLookup), 0);

  const chestItem = itemLookup.byID.get(596);
  const chest = freshPlacement(chestItem, {
    tankState: GAME_PACKET_FLAG_FACING_LEFT,
  });
  assert.equal(toggleClassicChest(chest.tile, chestItem).reason, "chest-opened");
  assert.equal(chest.tile.flags, TILE_FLAG_FLIPPED_X | TILE_FLAG_IS_ON);
  assert.equal(sanitizeBasicWorld(chest.world, itemLookup), 0);
  assert.equal(toggleClassicChest(chest.tile, chestItem).reason, "chest-closed");
  assert.equal(chest.tile.flags, TILE_FLAG_FLIPPED_X);
});

test("background facing survives a nonflippable foreground, fist, and reload", () => {
  const directory = fs.mkdtempSync(join(tmpdir(), "growtopia-facing-test-"));
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("PERSISTFACING");
    const tile = world.tileAt(2, 2);
    Object.assign(tile, { fg: 0, bg: 0, parent: 0, flags: 0 });

    assert.equal(
      applyBasicTileAction(tile, itemLookup.byID.get(1872), {
        world,
        tankState: GAME_PACKET_FLAG_FACING_LEFT,
      }).reason,
      "background",
    );
    assert.equal(
      applyBasicTileAction(tile, itemLookup.byID.get(2), { world }).reason,
      "foreground",
    );
    assert.equal(tile.flags, TILE_FLAG_FLIPPED_X);
    assert.equal(sanitizeBasicWorld(world, itemLookup), 0);
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup });
    const reloaded = secondStore.loadWorld("PERSISTFACING");
    const restored = reloaded.tileAt(2, 2);
    assert.equal(restored.flags, TILE_FLAG_FLIPPED_X);
    assert.equal(sanitizeBasicWorld(reloaded, itemLookup), 0);
    assert.equal(
      applyBasicTileAction(restored, itemLookup.byID.get(18), {
        world: reloaded,
      }).reason,
      "fist",
    );
    assert.equal(restored.fg, 0);
    assert.equal(restored.bg, 1872);
    assert.equal(restored.flags, TILE_FLAG_FLIPPED_X);
    assert.equal(sanitizeBasicWorld(reloaded, itemLookup), 0);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("harvesting a foreground tree also preserves flippable background facing", () => {
  const world = LocalWorld.create("HARVESTFACING", 10, 10, { itemLookup });
  const tile = world.tileAt(2, 2);
  Object.assign(tile, {
    fg: 3,
    bg: 1872,
    parent: 0,
    flags: TILE_FLAG_FLIPPED_X,
    extra: {
      kind: "seed",
      placedAtMs: 0,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  });
  const harvested = applyTimedTilePunch(tile, itemLookup.byID.get(3), {
    nowMs: 31_000,
    acceptSeedReward: () => ({ accepted: true, changed: true }),
  });
  assert.equal(harvested.reason, "seed-harvested");
  assert.equal(tile.fg, 0);
  assert.equal(tile.bg, 1872);
  assert.equal(tile.flags, TILE_FLAG_FLIPPED_X);
  assert.equal(sanitizeBasicWorld(world, itemLookup), 0);
});

test("sanitizer keeps facing only for a validated flippable layer", () => {
  const world = LocalWorld.create("SANITIZEFACING", 10, 10, { itemLookup });
  Object.assign(world.tileAt(1, 1), {
    fg: 2,
    bg: 14,
    parent: 0,
    flags: 0xffff,
  });
  Object.assign(world.tileAt(2, 1), {
    fg: 2,
    bg: 1872,
    parent: 0,
    flags: 0xffff,
  });
  Object.assign(world.tileAt(3, 1), {
    fg: 886,
    bg: 14,
    parent: 0,
    flags: 0xffff,
    extra: { label: "", destination: "", id: "", flags: 0 },
  });
  Object.assign(world.tileAt(4, 1), {
    fg: 1770,
    bg: 14,
    parent: 0,
    flags: 0xffff,
  });

  assert.equal(sanitizeBasicWorld(world, itemLookup), 4);
  assert.equal(world.tileAt(1, 1).flags, 0xec00);
  assert.equal(world.tileAt(2, 1).flags, TILE_FLAG_FLIPPED_X | 0xec00);
  assert.equal(
    world.tileAt(3, 1).flags,
    TILE_FLAG_FLIPPED_X | TILE_FLAG_OPEN_TO_PUBLIC | 0xec00,
  );
  assert.equal(
    world.tileAt(4, 1).flags,
    TILE_FLAG_FLIPPED_X | TILE_FLAG_IS_ON | 0xec00,
  );
});

test("direct and rectangle placement default every flippable target right", () => {
  const world = LocalWorld.create("RECTFACING", 10, 10, { itemLookup });
  const foreground = itemLookup.byID.get(218);
  const background = itemLookup.byID.get(1872);
  const rectangle = parseFillArguments(world, "218 1 1 3 2");
  for (let y = 1; y <= 2; y += 1) {
    for (let x = 1; x <= 3; x += 1) {
      Object.assign(world.tileAt(x, y), {
        fg: foreground.id,
        bg: background.id,
        parent: 0,
        flags: TILE_FLAG_FLIPPED_X,
      });
    }
  }
  const foregroundFill = applyRectangleEdit(world, rectangle, foreground);
  assert.equal(foregroundFill.changedTileIndices.length, 6);
  assert.ok(
    foregroundFill.changedTileIndices.every(
      (index) => world.tiles[index].flags === 0,
    ),
  );

  for (const index of foregroundFill.changedTileIndices) {
    world.tiles[index].flags = TILE_FLAG_FLIPPED_X;
  }
  const backgroundRectangle = parseFillArguments(world, "1872 1 1 3 2");
  const backgroundFill = applyRectangleEdit(
    world,
    backgroundRectangle,
    background,
  );
  assert.equal(
    backgroundFill.changedTileIndices.length,
    6,
    "orientation-only background changes must be reported",
  );
  assert.ok(
    backgroundFill.changedTileIndices.every(
      (index) => world.tiles[index].flags === 0,
    ),
  );
});

test("unframed Data carriers stay rejected even though facing is universal", () => {
  for (const itemID of [3760, 6546, 14910]) {
    const item = itemLookup.byID.get(itemID);
    const { result, tile } = freshPlacement(item, {
      flags: TILE_FLAG_FLIPPED_X,
      tankState: GAME_PACKET_FLAG_FACING_LEFT,
    });
    assert.deepEqual(result, {
      changed: false,
      supported: false,
      reason: "internal-data-bedrock",
    });
    assert.deepEqual(tile, {
      fg: 0,
      bg: 0,
      parent: 0,
      flags: TILE_FLAG_FLIPPED_X,
    });
  }
});
