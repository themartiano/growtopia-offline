import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import {
  LocalSandboxStore,
  LocalWorld,
} from "../src/local-sandbox.mjs";
import {
  applyBasicTileAction,
  sanitizeBasicWorld,
} from "../src/sandbox-protocol.mjs";
import {
  activateCheckpointTile,
  AUDIOVISUAL_ACTION_DEFERRED_BEHAVIOR_ITEM_IDS,
  AUDIOVISUAL_ACTION_ITEM_IDS,
  AUDIOVISUAL_ACTION_ITEM_TYPE,
  CATALOG_ITEM_FLAG_FLIPPABLE,
  CHECKPOINT_ITEM_IDS,
  CHECKPOINT_ITEM_TYPE,
  createRandomBlockExtra,
  DICE_BLOCK_ITEM_ID,
  GAME_PACKET_FLAG_FACING_LEFT,
  GATEWAY_ITEM_IDS,
  GATEWAY_ITEM_TYPE,
  initialMechanicalTileFlags,
  isAudiovisualActionItem,
  isWindItem,
  RANDOM_BLOCK_ITEM_IDS,
  RANDOM_BLOCK_ITEM_TYPE,
  resolveCheckpointRespawn,
  rollRandomBlock,
  ROSHAMBO_BLOCK_ITEM_ID,
  serializeRandomBlockExtra,
  SWITCHEROO_ITEM_IDS,
  SWITCHEROO_ITEM_TYPE,
  TILE_EXTRA_TYPE_RANDOM_BLOCK,
  TILE_FLAG_FLIPPED_X,
  TILE_FLAG_IS_ON,
  TILE_FLAG_OPEN_TO_PUBLIC,
  TOGGLEABLE_ANIMATED_ITEM_TYPE,
  TOGGLEABLE_ANIMATED_ITEM_IDS,
  toggleAudiovisualActionTile,
  toggleAnimatedTile,
  toggleGatewayPublic,
  toggleSwitcheroo,
  WIND_ITEM_IDS,
  WIND_ITEM_TYPE,
} from "../src/mechanical-tiles.mjs";

const itemData = fs.readFileSync(
  new URL("../runtime/items-v5.33-osx.dat", import.meta.url),
);
const catalogue = decodeItemCatalog(itemData);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));

const TYPE_122_CATALOGUE_ITEMS = [
  [6772, "Gravity Well"],
  [7282, "Weather Vane"],
  [7694, "Incense Urn"],
  [8244, "Ceiling Fan"],
  [9240, "Coin: 7th Anniversary Block"],
  [9242, "Rave Haze Light"],
  [9614, "Burrito Broncho Chair"],
  [9630, "Mexican Spinning Top"],
  [9708, "Space Junk Block"],
  [10152, "Mystic Record Player"],
  [10316, "Spooky Window"],
  [10444, "Gavle Goat"],
  [10508, "Winterfest Lantern"],
  [10518, "Windup Musical Box"],
  [10544, "8th Anniversary Block"],
  [10546, "Roobux Cube"],
  [10682, "Green Fountain"],
  [10736, "Fancy Birdbath"],
  [10814, "Mysterious Color TV"],
  [11252, "Firewood Cradle"],
  [11342, "Halloween Lantern"],
  [11346, "Organ Piano"],
  [11372, "Vintage Jukebox"],
  [11512, "Dancing Snow Globe"],
  [11520, "Frozen Fountain"],
  [11568, "Polka-Dot Ball"],
  [11692, "Dancing Candle"],
  [11900, "Harmonipan"],
  [12012, "Pineapple Fountain"],
  [12196, "Blender Bop"],
  [12440, "WOTD Coin"],
  [12770, "Mary's Mirror"],
  [12778, "Dancing Zombie"],
  [12998, "10th Anniversary Block"],
  [13014, "Dancing Reindeer"],
  [13038, "Buddy Balloons"],
  [13056, "The Monster Nian"],
  [13146, "Fountain of Love"],
  [13364, "Neon Live Sign"],
  [13446, "Cactus Pot Block"],
  [13954, "Tornado Block"],
  [14162, "11th Anniversary Block"],
  [14424, "Stage Fog"],
  [14922, "Grow Studios Globe"],
  [15388, "Karaoke Machine"],
  [15484, "Portals"],
  [15492, "Crystal Turret"],
];

const AUDIOVISUAL_ACTION_FLIPPABLE_IDS = new Set([
  7694, 9614, 10152, 10518, 10736, 11346, 11900, 12196, 13056,
  13446, 14424, 15388,
]);

test("pins every audited mechanical family to its catalogue item type", () => {
  const assertFamily = (ids, expectedType) => {
    for (const itemID of ids) {
      assert.equal(byID.get(itemID)?.type, expectedType, `item ${itemID}`);
    }
  };
  assertFamily(GATEWAY_ITEM_IDS, GATEWAY_ITEM_TYPE);
  assertFamily(CHECKPOINT_ITEM_IDS, CHECKPOINT_ITEM_TYPE);
  assertFamily(SWITCHEROO_ITEM_IDS, SWITCHEROO_ITEM_TYPE);
  assertFamily(RANDOM_BLOCK_ITEM_IDS, RANDOM_BLOCK_ITEM_TYPE);
  assertFamily(WIND_ITEM_IDS, WIND_ITEM_TYPE);
  assertFamily(AUDIOVISUAL_ACTION_ITEM_IDS, AUDIOVISUAL_ACTION_ITEM_TYPE);
  assert.equal(GATEWAY_ITEM_IDS.size, 16);
  assert.equal(CHECKPOINT_ITEM_IDS.size, 27);
  assert.equal(SWITCHEROO_ITEM_IDS.size, 23);
  assert.equal(RANDOM_BLOCK_ITEM_IDS.size, 2);
  assert.equal(WIND_ITEM_IDS.size, 7);
  assert.equal(AUDIOVISUAL_ACTION_ITEM_IDS.size, 47);
  for (const itemID of WIND_ITEM_IDS) {
    assert.equal(byID.get(itemID).flags & 0x0001, 0x0001, `item ${itemID}`);
  }
  assert.equal(byID.get(15486)?.type, 144);
  assert.equal(isWindItem(byID.get(15486)), false);
});

test("pins the complete type-122 audiovisual-action catalogue by ID and name", () => {
  const family = catalogue.items
    .filter((item) => item.type === AUDIOVISUAL_ACTION_ITEM_TYPE)
    .map(({ id, name }) => [id, name]);
  assert.deepEqual(family, TYPE_122_CATALOGUE_ITEMS);
  assert.deepEqual(
    [...AUDIOVISUAL_ACTION_ITEM_IDS],
    TYPE_122_CATALOGUE_ITEMS.map(([itemID]) => itemID),
  );
  for (const itemID of [6772, 10152, 10518, 12770]) {
    assert.equal(
      byID.get(itemID).flags & 0x0200,
      0x0200,
      `item ${itemID} primary flags retain their unrelated bit 9`,
    );
    assert.equal(
      byID.get(itemID).flags2 & 0x0200,
      0,
      `item ${itemID} flags2 bit 9 must not trigger discriminator 65`,
    );
    assert.equal(isAudiovisualActionItem(byID.get(itemID)), true);
  }
  assert.ok(
    TYPE_122_CATALOGUE_ITEMS.every(
      ([itemID]) => (byID.get(itemID).flags2 & 0x0200) === 0,
    ),
  );
  assert.deepEqual(
    new Set(
      family
        .filter(([itemID]) =>
          (byID.get(itemID).flags & CATALOG_ITEM_FLAG_FLIPPABLE) !== 0)
        .map(([itemID]) => itemID),
    ),
    AUDIOVISUAL_ACTION_FLIPPABLE_IDS,
  );
});

test("all 47 type-122 members place without TileExtra, preserve water, and copy facing only when flippable", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("AUDIOVISUAL", 10, 10, { itemLookup });
  const tile = world.tileAt(2, 2);

  for (const [itemID, name] of TYPE_122_CATALOGUE_ITEMS) {
    const item = byID.get(itemID);
    Object.assign(tile, {
      fg: 2,
      bg: 14,
      parent: 0,
      flags: 0xffff,
      extra: { guessed: "payload" },
    });
    const unflipped = applyBasicTileAction(tile, item, { world });
    assert.equal(unflipped.reason, "audiovisual-action", name);
    assert.equal(
      tile.flags,
      AUDIOVISUAL_ACTION_FLIPPABLE_IDS.has(itemID)
        ? 0x400
        : TILE_FLAG_FLIPPED_X | 0x400,
      `${name}: only a flippable replacement rewrites prior facing`,
    );
    assert.equal("extra" in tile, false, name);
    assert.equal(world.serializeTile(2, 2).length, 8, name);

    Object.assign(tile, {
      fg: 2,
      parent: 0,
      flags: TILE_FLAG_IS_ON,
      extra: { guessed: "payload" },
    });
    const facingLeft = applyBasicTileAction(tile, item, {
      world,
      tankState: GAME_PACKET_FLAG_FACING_LEFT,
    });
    assert.equal(facingLeft.reason, "audiovisual-action", name);
    assert.equal(
      tile.flags,
      AUDIOVISUAL_ACTION_FLIPPABLE_IDS.has(itemID)
        ? TILE_FLAG_FLIPPED_X
        : 0,
      name,
    );
    assert.equal("extra" in tile, false, name);
  }
});

test("every type-122 punch XORs only IS_ON and preserves the remaining flags", () => {
  const preservedFlags = 0x8120;
  for (const [itemID, name] of TYPE_122_CATALOGUE_ITEMS) {
    const item = byID.get(itemID);
    const tile = {
      fg: itemID,
      bg: 14,
      parent: 0,
      flags: preservedFlags,
      extra: { guessed: "payload" },
    };
    assert.equal(
      toggleAudiovisualActionTile(tile, item).reason,
      "audiovisual-action-on",
      name,
    );
    assert.equal(tile.flags, preservedFlags | TILE_FLAG_IS_ON, name);
    assert.equal("extra" in tile, false, name);
    assert.equal(
      toggleAudiovisualActionTile(tile, item).reason,
      "audiovisual-action-off",
      name,
    );
    assert.equal(tile.flags, preservedFlags, name);
  }
});

test("event-heavy type-122 members stay admitted without guessed encounter state", () => {
  assert.deepEqual(
    [...AUDIOVISUAL_ACTION_DEFERRED_BEHAVIOR_ITEM_IDS],
    [12440, 13056, 13446, 15484],
  );
  for (const itemID of AUDIOVISUAL_ACTION_DEFERRED_BEHAVIOR_ITEM_IDS) {
    const item = byID.get(itemID);
    assert.equal(isAudiovisualActionItem(item), true);
    const tile = { fg: itemID, bg: 0, parent: 0, flags: 0 };
    assert.equal(
      toggleAudiovisualActionTile(tile, item).reason,
      "audiovisual-action-on",
    );
    assert.equal("extra" in tile, false);
  }
});

test("type-122 orientation and on-state survive an atomic world reload", () => {
  const directory = fs.mkdtempSync(join(tmpdir(), "growtopia-type122-test-"));
  const itemLookup = { byID };
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("PERSISTTYPE122");
    const tile = world.tileAt(2, 2);
    const harmonipan = byID.get(11900);
    assert.equal(
      applyBasicTileAction(tile, harmonipan, {
        world,
        tankState: GAME_PACKET_FLAG_FACING_LEFT,
      }).reason,
      "audiovisual-action",
    );
    assert.equal(
      toggleAudiovisualActionTile(tile, harmonipan).reason,
      "audiovisual-action-on",
    );
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup });
    const reloaded = secondStore.loadWorld("PERSISTTYPE122");
    const restored = reloaded.tileAt(2, 2);
    assert.equal(restored.flags, TILE_FLAG_FLIPPED_X | TILE_FLAG_IS_ON);
    assert.equal("extra" in restored, false);
    assert.equal(sanitizeBasicWorld(reloaded, itemLookup), 0);
    assert.equal(
      reloaded.serializeTile(2, 2).toString("hex"),
      "7c2e000000006000",
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("type-60 wind placement maps Tank facing into exact eight-byte tiles", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("WINDFRAMES", 10, 10, { itemLookup });
  const winterWind = byID.get(3232);
  const unflipped = world.tileAt(1, 1);
  const flipped = world.tileAt(2, 1);
  unflipped.bg = 14;
  flipped.bg = 14;

  assert.equal(
    initialMechanicalTileFlags(winterWind),
    0,
    "direct and mass placement default unflipped",
  );
  assert.equal(
    initialMechanicalTileFlags(winterWind, {
      tankState: GAME_PACKET_FLAG_FACING_LEFT,
    }),
    TILE_FLAG_FLIPPED_X,
  );
  assert.equal(
    applyBasicTileAction(unflipped, winterWind, { world }).reason,
    "wind",
  );
  assert.equal(
    applyBasicTileAction(flipped, winterWind, {
      world,
      tankState: 0x0008 | GAME_PACKET_FLAG_FACING_LEFT,
    }).reason,
    "wind",
  );
  assert.equal("extra" in unflipped, false);
  assert.equal("extra" in flipped, false);
  assert.equal(unflipped.flags, 0);
  assert.equal(flipped.flags, TILE_FLAG_FLIPPED_X);
  assert.equal(
    world.serializeTile(1, 1).toString("hex"),
    "a00c0e0000000000",
  );
  assert.equal(
    world.serializeTile(2, 1).toString("hex"),
    "a00c0e0000002000",
  );
});

test("wind sanitization preserves facing and finishes and keeps type 144 excluded", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("WINDSANITIZE", 10, 10, { itemLookup });
  const wind = world.tileAt(2, 1);
  Object.assign(wind, {
    fg: 3232,
    bg: 14,
    parent: 0,
    flags: 0xffff,
    extra: { guessed: "payload" },
  });
  assert.equal(sanitizeBasicWorld(world, itemLookup), 1);
  assert.deepEqual(wind, {
    fg: 3232,
    bg: 14,
    parent: 0,
    flags: TILE_FLAG_FLIPPED_X | 0xec00,
  });

  const provisional = world.tileAt(3, 1);
  const before = structuredClone(provisional);
  const rejected = applyBasicTileAction(provisional, byID.get(15486), { world });
  assert.deepEqual(rejected, {
    changed: false,
    supported: false,
    reason: "needs-extra-data",
  });
  assert.deepEqual(provisional, before);
});

test("flipped wind orientation persists across an atomic world reload", () => {
  const directory = fs.mkdtempSync(join(tmpdir(), "growtopia-wind-test-"));
  const itemLookup = { byID };
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("PERSISTWIND");
    const tile = world.tileAt(2, 2);
    assert.equal(
      applyBasicTileAction(tile, byID.get(3232), {
        world,
        tankState: GAME_PACKET_FLAG_FACING_LEFT,
      }).reason,
      "wind",
    );
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup });
    const reloaded = secondStore.loadWorld("PERSISTWIND");
    assert.equal(reloaded.tileAt(2, 2).flags, TILE_FLAG_FLIPPED_X);
    assert.equal("extra" in reloaded.tileAt(2, 2), false);
    assert.equal(sanitizeBasicWorld(reloaded, itemLookup), 0);
    assert.equal(
      reloaded.serializeTile(2, 2).toString("hex"),
      "a00c000000002000",
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("serializes the complete two-byte random-block TileExtra", () => {
  assert.equal(TILE_EXTRA_TYPE_RANDOM_BLOCK, 8);
  assert.deepEqual(createRandomBlockExtra(DICE_BLOCK_ITEM_ID), { symbol: 0 });
  assert.deepEqual(createRandomBlockExtra(ROSHAMBO_BLOCK_ITEM_ID), {
    symbol: 1,
  });
  assert.equal(
    serializeRandomBlockExtra({ symbol: 5 }, DICE_BLOCK_ITEM_ID).toString(
      "hex",
    ),
    "0805",
  );
  assert.equal(
    serializeRandomBlockExtra(
      { symbol: 3 },
      ROSHAMBO_BLOCK_ITEM_ID,
    ).toString("hex"),
    "0803",
  );
  assert.equal(serializeRandomBlockExtra({}, 2), null);
});

test("rolls Dice over 0..5 and Roshambo over 1..3 deterministically", () => {
  const diceItem = byID.get(DICE_BLOCK_ITEM_ID);
  const dice = { fg: DICE_BLOCK_ITEM_ID, flags: 0, extra: { symbol: 0 } };
  assert.deepEqual(rollRandomBlock(dice, diceItem, { random: () => 0.999 }), {
    changed: true,
    supported: true,
    reason: "dice-rolled",
    symbol: 5,
  });
  assert.deepEqual(dice.extra, { symbol: 5 });

  const roshamboItem = byID.get(ROSHAMBO_BLOCK_ITEM_ID);
  const roshambo = {
    fg: ROSHAMBO_BLOCK_ITEM_ID,
    flags: 0,
    extra: { symbol: 3 },
  };
  assert.equal(
    rollRandomBlock(roshambo, roshamboItem, { random: () => 0 }).symbol,
    1,
  );
  assert.throws(
    () => rollRandomBlock(dice, diceItem, { random: () => 1 }),
    RangeError,
  );
});

test("toggles SwitcherROO state without adding TileExtra framing", () => {
  const item = byID.get(598);
  const tile = { fg: item.id, bg: 14, parent: 0, flags: 0 };
  assert.equal(toggleSwitcheroo(tile, item).reason, "switcheroo-on");
  assert.equal(tile.flags, TILE_FLAG_IS_ON);
  assert.equal("extra" in tile, false);
  assert.equal(toggleSwitcheroo(tile, item).reason, "switcheroo-off");
  assert.equal(tile.flags, 0);
});

test("the conservative type-12 audiovisual subset toggles ON in eight-byte tiles", () => {
  const family = catalogue.items.filter(
    (item) => item.type === TOGGLEABLE_ANIMATED_ITEM_TYPE,
  );
  assert.equal(family.length, 72);
  assert.equal(TOGGLEABLE_ANIMATED_ITEM_IDS.size, 61);
  for (const itemID of TOGGLEABLE_ANIMATED_ITEM_IDS) {
    assert.equal(byID.get(itemID)?.type, TOGGLEABLE_ANIMATED_ITEM_TYPE);
  }
  const item = byID.get(62);
  const tile = { fg: item.id, bg: 14, parent: 0, flags: 0x20 };
  assert.equal(toggleAnimatedTile(tile, item).reason, "toggleable-animated-on");
  assert.equal(tile.flags, 0x20 | TILE_FLAG_IS_ON);
  assert.equal("extra" in tile, false);
  assert.equal(toggleAnimatedTile(tile, item).reason, "toggleable-animated-off");
  assert.equal(tile.flags, 0x20);

  const itemLookup = { byID };
  const world = LocalWorld.create("TOGGLEABLE", 10, 10, { itemLookup });
  const placed = world.tileAt(2, 2);
  assert.equal(applyBasicTileAction(placed, item, { world }).reason, "foreground");
  toggleAnimatedTile(placed, item);
  assert.equal(sanitizeBasicWorld(world, itemLookup), 0);
  assert.equal(world.serializeTile(2, 2).length, 8);
  assert.equal(
    world.serializeTile(2, 2).readUInt16LE(6) & TILE_FLAG_IS_ON,
    TILE_FLAG_IS_ON,
  );
});

test("gateways default public and toggle only their public state bit", () => {
  const item = byID.get(60);
  assert.equal(initialMechanicalTileFlags(item), TILE_FLAG_OPEN_TO_PUBLIC);
  const tile = {
    fg: item.id,
    bg: 14,
    parent: 0,
    flags: TILE_FLAG_OPEN_TO_PUBLIC | 0x20,
  };
  assert.equal(toggleGatewayPublic(tile, item).reason, "gateway-private");
  assert.equal(tile.flags, 0x20);
  assert.equal(toggleGatewayPublic(tile, item).reason, "gateway-public");
  assert.equal(tile.flags, 0x20 | TILE_FLAG_OPEN_TO_PUBLIC);
});

test("mechanical families survive placement, sanitization, and full tile framing", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("MECHANICAL", 10, 10, { itemLookup });
  const gateway = world.tileAt(1, 1);
  assert.equal(
    applyBasicTileAction(gateway, byID.get(60), { world }).reason,
    "gateway",
  );
  assert.equal(world.serializeTile(1, 1).toString("hex"), "3c00000000008000");

  const random = world.tileAt(2, 1);
  assert.equal(
    applyBasicTileAction(random, byID.get(DICE_BLOCK_ITEM_ID), { world }).reason,
    "random-block",
  );
  assert.deepEqual(random.extra, { symbol: 0 });
  assert.equal(
    world.serializeTile(2, 1).toString("hex"),
    "c8010000000001000800",
  );

  const switcheroo = world.tileAt(3, 1);
  assert.equal(
    applyBasicTileAction(switcheroo, byID.get(598), { world }).reason,
    "switcheroo",
  );
  toggleSwitcheroo(switcheroo, byID.get(598));
  assert.equal(switcheroo.flags, TILE_FLAG_IS_ON);
  assert.equal(sanitizeBasicWorld(world, itemLookup), 0);
  assert.equal(switcheroo.flags, TILE_FLAG_IS_ON);
  assert.deepEqual(random.extra, { symbol: 0 });
});

test("checkpoint activation selects one persistent on-state tile", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("CHECKPOINTS", 10, 10, { itemLookup });
  Object.assign(world.tileAt(1, 1), { fg: 410, flags: TILE_FLAG_IS_ON });
  Object.assign(world.tileAt(4, 2), { fg: 1770, flags: 0 });
  const activated = activateCheckpointTile(world, 4, 2, itemLookup);
  assert.equal(activated.accepted, true);
  assert.equal(activated.activeIndex, 24);
  assert.deepEqual(activated.changedTileIndices, [11, 24]);
  assert.equal(world.tileAt(1, 1).flags & TILE_FLAG_IS_ON, 0);
  assert.equal(world.tileAt(4, 2).flags & TILE_FLAG_IS_ON, TILE_FLAG_IS_ON);
  assert.equal(activateCheckpointTile(world, 0, 0, itemLookup).accepted, false);
});

test("checkpoint respawn resolves valid, stale, foreign, and absent saves", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("CHECKPOINT", 10, 10, { itemLookup });
  world.tileAt(4, 3).fg = 410;
  assert.deepEqual(
    resolveCheckpointRespawn(
      world,
      { worldName: "CHECKPOINT", x: 4, y: 3 },
      itemLookup,
    ),
    {
      accepted: true,
      x: 4,
      y: 3,
      usesCheckpoint: true,
      clearSavedRespawn: false,
      reason: "checkpoint-respawn",
    },
  );

  world.tileAt(4, 3).fg = 2;
  assert.deepEqual(
    resolveCheckpointRespawn(
      world,
      { worldName: "CHECKPOINT", x: 4, y: 3 },
      itemLookup,
    ),
    {
      accepted: true,
      ...world.defaultSpawn(),
      usesCheckpoint: false,
      clearSavedRespawn: true,
      reason: "stale-checkpoint",
    },
  );
  assert.equal(
    resolveCheckpointRespawn(
      world,
      { worldName: "CHECKPOINT", x: 999, y: 999 },
      itemLookup,
    ).clearSavedRespawn,
    true,
  );
  const foreign = resolveCheckpointRespawn(
    world,
    { worldName: "OTHER", x: 4, y: 3 },
    itemLookup,
  );
  assert.equal(foreign.clearSavedRespawn, false);
  assert.deepEqual({ x: foreign.x, y: foreign.y }, world.defaultSpawn());
  const mainDoorFallback = resolveCheckpointRespawn(
    world,
    null,
    itemLookup,
    { fallback: { x: 7, y: 2 } },
  );
  assert.deepEqual({ x: mainDoorFallback.x, y: mainDoorFallback.y }, {
    x: 7,
    y: 2,
  });
  const invalidFallback = resolveCheckpointRespawn(
    world,
    null,
    itemLookup,
    { fallback: { x: 999, y: 999 } },
  );
  assert.deepEqual(
    { x: invalidFallback.x, y: invalidFallback.y },
    world.defaultSpawn(),
  );
  assert.deepEqual(resolveCheckpointRespawn(world, null, itemLookup), {
    accepted: true,
    ...world.defaultSpawn(),
    usesCheckpoint: false,
    clearSavedRespawn: false,
    reason: "default-spawn",
  });
});
