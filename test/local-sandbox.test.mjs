import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  LocalSandboxStore,
  LocalWorld,
  normalizeWorldName,
} from "../src/local-sandbox.mjs";
import {
  createWorldLockExtra,
  MAIN_DOOR_ITEM_ID,
  TILE_FLAG_IS_ON,
} from "../src/tile-extra.mjs";
import { BEDROCK_ITEM_ID } from "../src/strong-tiles.mjs";

const droppedItemLookup = {
  byID: new Map([
    [2, { id: 2, name: "Dirt", maxAmount: 200 }],
    [12, { id: 12, name: "Door", maxAmount: 200 }],
  ]),
};

test("serializes the minimal v27 world and exact footer", () => {
  const world = LocalWorld.create("lab");
  const data = world.serialize();
  assert.equal(data.readUInt16LE(0), 27);
  assert.equal(data.readUInt16LE(6), 3);
  assert.equal(data.toString("utf8", 8, 11), "LAB");
  assert.equal(data.readUInt32LE(11), 40);
  assert.equal(data.readUInt32LE(15), 24);
  assert.equal(data.readUInt32LE(19), 960);
  // The generated Main Door is an eight-byte tile followed by its exact
  // eight-byte discriminator-1 EXIT payload.
  assert.equal(data.length, 20 + 3 + 5 + 960 * 8 + 8 + 36);
  assert.equal(
    world.serializeTile(2, 11).toString("hex"),
    "06000000000001000104004558495400",
  );
  assert.ok(data.subarray(-36).equals(Buffer.alloc(36)));
});

test("appends exact one- and two-record object footers after the tile stream", () => {
  const world = LocalWorld.create("DROPS", 10, 10, {
    itemLookup: droppedItemLookup,
  });
  const footerStart = 20 + Buffer.byteLength(world.name) + 5 + 100 * 8 + 8;
  world.lastDroppedObjectUID = 7;
  world.droppedObjects = [
    { uid: 3, itemID: 2, count: 17, x: 64.5, y: 96.25, flags: 0 },
  ];
  const one = world.serialize();
  assert.equal(one.length, footerStart + 36 + 16);
  assert.equal(one.readUInt32LE(footerStart + 12), 1);
  assert.equal(one.readUInt32LE(footerStart + 16), 7);
  assert.equal(one.readUInt16LE(footerStart + 20), 2);
  assert.equal(one.readFloatLE(footerStart + 22), 64.5);
  assert.equal(one.readFloatLE(footerStart + 26), 96.25);
  assert.equal(one.readUInt8(footerStart + 30), 17);
  assert.equal(one.readUInt32LE(footerStart + 32), 3);
  assert.deepEqual(one.subarray(-16), Buffer.alloc(16));

  world.lastDroppedObjectUID = 9;
  world.droppedObjects.push({
    uid: 9,
    itemID: 12,
    count: 1,
    x: 128,
    y: 160,
    flags: 0,
  });
  const two = world.serialize();
  assert.equal(two.length, footerStart + 36 + 32);
  assert.equal(two.readUInt32LE(footerStart + 12), 2);
  assert.equal(two.readUInt16LE(footerStart + 36), 12);
  assert.equal(two.readUInt32LE(footerStart + 48), 9);
  assert.deepEqual(two.subarray(-16), Buffer.alloc(16));
});

test("creates half-air terrain with one Main Door, its Bedrock footing, and a permanent final row", () => {
  const world = LocalWorld.create("terrain");
  assert.equal(world.width, 40);
  assert.equal(world.height, 24);
  assert.equal(world.surfaceY, 12);
  assert.deepEqual(world.defaultSpawn(), { x: 2, y: 11 });

  const counts = world.tiles.reduce(
    (result, tile) => {
      result.foregrounds.set(tile.fg, (result.foregrounds.get(tile.fg) ?? 0) + 1);
      result.backgrounds.set(tile.bg, (result.backgrounds.get(tile.bg) ?? 0) + 1);
      return result;
    },
    { foregrounds: new Map(), backgrounds: new Map() },
  );
  assert.deepEqual([...counts.foregrounds], [
    [0, 479],
    [MAIN_DOOR_ITEM_ID, 1],
    [2, 439],
    [BEDROCK_ITEM_ID, 41],
  ]);
  assert.deepEqual([...counts.backgrounds], [
    [0, 480],
    [14, 480],
  ]);

  for (let y = 0; y < world.height; y += 1) {
    for (let x = 0; x < world.width; x += 1) {
      const tile = world.tileAt(x, y);
      if (x === 2 && y === 11) {
        assert.deepEqual([tile.fg, tile.bg], [MAIN_DOOR_ITEM_ID, 0]);
        assert.deepEqual(tile.extra, {
          label: "",
          destination: "EXIT",
          id: "",
          flags: 0,
        });
      } else if (x === 2 && y === 12) {
        assert.deepEqual([tile.fg, tile.bg], [BEDROCK_ITEM_ID, 14]);
      } else if (y < world.surfaceY) {
        assert.deepEqual([tile.fg, tile.bg], [0, 0]);
      } else if (y < world.height - 1) {
        assert.deepEqual([tile.fg, tile.bg], [2, 14]);
      } else {
        assert.deepEqual([tile.fg, tile.bg], [BEDROCK_ITEM_ID, 14]);
      }
    }
  }
  assert.deepEqual(
    [world.tileAt(2, 10).fg, world.tileAt(2, 11).fg, world.tileAt(2, 12).fg],
    [0, MAIN_DOOR_ITEM_ID, BEDROCK_ITEM_ID],
  );
});

test("persists local world tiles and creative inventory", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-test-"));
  try {
    const store = new LocalSandboxStore(directory);
    const world = store.loadWorld("science42");
    world.tileAt(4, 5).fg = 10;
    store.saveWorld(world);
    store.savePlayerState(
      new Map([
        [2, 200],
        [242, 20],
      ]),
      { back: 156 },
      { cameraZoom: 1_750, instantBreak: false },
    );

    const reloaded = new LocalSandboxStore(directory);
    assert.equal(reloaded.loadWorld("SCIENCE42").tileAt(4, 5).fg, 10);
    assert.deepEqual([...reloaded.loadInventory([])], [
      [2, 200],
      [242, 20],
    ]);
    assert.equal(reloaded.loadClothing().back, 156);
    assert.equal(reloaded.loadControls().cameraZoom, 1_750);
    assert.equal(reloaded.loadControls().instantBreak, false);
    assert.equal(
      JSON.parse(readFileSync(join(directory, "player.json"))).schema,
      7,
    );
    const savedWorld = JSON.parse(
      readFileSync(join(directory, "worlds/SCIENCE42.json")),
    );
    assert.equal(savedWorld.schema, 4);
    assert.equal(savedWorld.lastDroppedObjectUID, 0);
    assert.deepEqual(savedWorld.droppedObjects, []);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("persists a generated Main Door and restores its exact spawn footing", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-door-persist-"));
  try {
    const firstStore = new LocalSandboxStore(directory);
    const created = firstStore.loadWorld("DOORWORLD");
    const spawn = created.defaultSpawn();
    assert.deepEqual(spawn, { x: 2, y: 11 });
    assert.equal(created.tileAt(spawn.x, spawn.y).fg, MAIN_DOOR_ITEM_ID);
    assert.equal(created.tileAt(spawn.x, spawn.y + 1).fg, BEDROCK_ITEM_ID);

    const restored = new LocalSandboxStore(directory).loadWorld("DOORWORLD");
    assert.equal(restored.tileAt(spawn.x, spawn.y).fg, MAIN_DOOR_ITEM_ID);
    assert.deepEqual(restored.tileAt(spawn.x, spawn.y).extra, {
      label: "",
      destination: "EXIT",
      id: "",
      flags: 0,
    });
    assert.equal(restored.tileAt(spawn.x, spawn.y + 1).fg, BEDROCK_ITEM_ID);
    assert.equal(
      restored.tiles.filter((tile) => tile.fg === MAIN_DOOR_ITEM_ID).length,
      1,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("loads existing user-built worlds without injecting or repairing a Main Door", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-door-preserve-"));
  try {
    const store = new LocalSandboxStore(directory);
    const source = LocalWorld.create("BUILT", 10, 10).toJSON();
    const spawn = { x: 2, y: 3 };
    Object.assign(source.tiles[spawn.y * source.width + spawn.x], {
      fg: 10,
      bg: 14,
      parent: 0,
      flags: 0,
    });
    delete source.tiles[spawn.y * source.width + spawn.x].extra;
    Object.assign(source.tiles[(spawn.y + 1) * source.width + spawn.x], {
      fg: 4,
      bg: 14,
      parent: 0,
      flags: 0,
    });
    const path = join(directory, "worlds", "BUILT.json");
    writeFileSync(path, `${JSON.stringify(source)}\n`);

    const restored = store.loadWorld("BUILT");
    assert.deepEqual(
      [
        restored.tileAt(spawn.x, spawn.y).fg,
        restored.tileAt(spawn.x, spawn.y).bg,
        restored.tileAt(spawn.x, spawn.y + 1).fg,
        restored.tileAt(spawn.x, spawn.y + 1).bg,
      ],
      [10, 14, 4, 14],
    );
    assert.equal(
      restored.tiles.filter((tile) => tile.fg === MAIN_DOOR_ITEM_ID).length,
      0,
    );
    assert.equal(restored.repairedOnLoad, false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("reset replaces arbitrary builds with exactly one generated Main Door", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-door-reset-"));
  try {
    const store = new LocalSandboxStore(directory);
    const built = store.loadWorld("RESETDOOR");
    const spawn = built.defaultSpawn();
    Object.assign(built.tileAt(spawn.x, spawn.y), { fg: 10, bg: 14 });
    delete built.tileAt(spawn.x, spawn.y).extra;
    built.tileAt(spawn.x, spawn.y + 1).fg = 4;
    Object.assign(built.tileAt(9, 8), {
      fg: MAIN_DOOR_ITEM_ID,
      extra: { label: "", destination: "EXIT", id: "", flags: 0 },
    });
    store.saveWorld(built);

    const reset = store.resetWorld("RESETDOOR");
    assert.equal(reset, built, "reset retains the world object held by connected peers");
    assert.equal(store.loadWorld("RESETDOOR"), built);
    assert.equal(reset.tileAt(spawn.x, spawn.y).fg, MAIN_DOOR_ITEM_ID);
    assert.equal(reset.tileAt(spawn.x, spawn.y + 1).fg, BEDROCK_ITEM_ID);
    assert.equal(
      reset.tiles.filter((tile) => tile.fg === MAIN_DOOR_ITEM_ID).length,
      1,
    );

    const backup = JSON.parse(
      readFileSync(
        join(directory, "worlds", "RESETDOOR.json.pre-reset.json"),
        "utf8",
      ),
    );
    assert.equal(backup.tiles[spawn.y * backup.width + spawn.x].fg, 10);
    assert.equal(backup.tiles[(spawn.y + 1) * backup.width + spawn.x].fg, 4);
    assert.equal(backup.tiles[8 * backup.width + 9].fg, MAIN_DOOR_ITEM_ID);

    const reloaded = new LocalSandboxStore(directory).loadWorld("RESETDOOR");
    assert.equal(reloaded.tileAt(spawn.x, spawn.y).fg, MAIN_DOOR_ITEM_ID);
    assert.equal(reloaded.tileAt(spawn.x, spawn.y + 1).fg, BEDROCK_ITEM_ID);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("accepts only client-safe local world names", () => {
  assert.equal(normalizeWorldName(" lab42 "), "LAB42");
  assert.equal(normalizeWorldName("../../outside"), null);
  assert.equal(normalizeWorldName("has spaces"), null);
  assert.equal(normalizeWorldName("A".repeat(25)), null);
});

test("lists cached and disk worlds once in stable alphabetical order", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-list-test-"));
  try {
    const store = new LocalSandboxStore(directory);
    store.loadWorld("zeta"); // Present in both the in-memory cache and on disk.
    store.loadWorld("cacheonly");
    rmSync(join(directory, "worlds/CACHEONLY.json"));
    writeFileSync(join(directory, "worlds/ALPHA.json"), "{}\n");

    assert.deepEqual(store.listWorldNames(), ["ALPHA", "CACHEONLY", "ZETA"]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("world listing strictly ignores backups, temporary files, and invalid names", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-list-filter-test-"));
  try {
    const store = new LocalSandboxStore(directory);
    const worlds = join(directory, "worlds");
    const ignoredFiles = [
      "lower.json",
      "HAS-HYPHEN.json",
      `${"A".repeat(25)}.json`,
      "VALID1.json.pre-reset.json",
      "VALID1.json.pre-schema3.json",
      "VALID1.json.pre-schema4.json",
      "VALID1.json.tmp",
      "TRAILING.json.bak",
    ];
    writeFileSync(join(worlds, "VALID1.json"), "{}\n");
    for (const filename of ignoredFiles) {
      writeFileSync(join(worlds, filename), "{}\n");
    }
    mkdirSync(join(worlds, "DIRECTORY.json"));

    assert.deepEqual(store.listWorldNames(), ["VALID1"]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("migrates schema-1 player inventory with empty clothing slots", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-player-test-"));
  try {
    writeFileSync(
      join(directory, "player.json"),
      JSON.stringify({ schema: 1, inventory: [[2, 50]] }),
    );
    const store = new LocalSandboxStore(directory);
    const player = store.loadPlayerState([]);
    assert.deepEqual([...player.inventory], [[2, 50]]);
    assert.ok(Object.values(player.clothing).every((itemID) => itemID === 0));
    assert.equal(player.controls.cameraZoom, 10_000);
    assert.equal(player.controls.instantBreak, false);
    assert.deepEqual(player.profile, {
      displayName: "OfflineScientist",
      level: 125,
      skinColor: 0x8295c3ff,
    });
    assert.equal(
      JSON.parse(readFileSync(join(directory, "player.json.pre-schema4.json"))).schema,
      1,
    );
    store.savePlayerState(
      player.inventory,
      player.clothing,
      player.controls,
      player.respawn,
      player.profile,
    );
    assert.equal(
      JSON.parse(readFileSync(join(directory, "player.json"))).schema,
      7,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("migrates schema-3 player state to a persistent default local profile", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-profile-migration-"));
  try {
    const legacy = {
      schema: 3,
      inventory: [[2, 50]],
      clothing: {},
      controls: { instantBreak: true, cameraZoom: 2_500 },
      respawn: null,
    };
    writeFileSync(join(directory, "player.json"), JSON.stringify(legacy));
    const firstStore = new LocalSandboxStore(directory);
    const migrated = firstStore.loadPlayerState([]);
    assert.equal(migrated.controls.cameraZoom, 2_500);
    assert.equal(migrated.controls.instantBreak, false);
    assert.deepEqual(migrated.profile, {
      displayName: "OfflineScientist",
      level: 125,
      skinColor: 0x8295c3ff,
    });
    assert.deepEqual(
      JSON.parse(readFileSync(join(directory, "player.json.pre-schema4.json"))),
      legacy,
    );

    firstStore.savePlayerState(
      migrated.inventory,
      migrated.clothing,
      migrated.controls,
      migrated.respawn,
      { displayName: "Persistent Lab", level: 42, skinColor: 0x112233ff },
    );
    const reloaded = new LocalSandboxStore(directory).loadPlayerState([]);
    assert.deepEqual(reloaded.profile, {
      displayName: "Persistent Lab",
      level: 42,
      skinColor: 0x112233ff,
    });
    assert.equal(reloaded.controls.instantBreak, false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("schema-4 player profiles fail closed when missing or malformed", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-profile-strict-"));
  const base = {
    schema: 4,
    inventory: [[2, 50]],
    clothing: {},
    controls: {},
    respawn: null,
    profile: {
      displayName: "Safe Player",
      level: 42,
      skinColor: 0x8295c3ff,
    },
  };
  try {
    for (const malformed of [
      { ...base, profile: undefined },
      { ...base, profile: { ...base.profile, displayName: "bad|name" } },
      { ...base, profile: { ...base.profile, level: 126 } },
      { ...base, profile: { ...base.profile, skinColor: -1 } },
      { ...base, profile: { ...base.profile, unexpected: true } },
    ]) {
      writeFileSync(join(directory, "player.json"), JSON.stringify(malformed));
      assert.throws(
        () => new LocalSandboxStore(directory).loadPlayerState([]),
        /schema-4 local player profile/i,
      );
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("schema-1 worlds migrate while clearing unsupported framing bits", () => {
  const source = LocalWorld.create("FLAGS", 10, 10).toJSON();
  source.schema = 1;
  source.tiles[0].parent = 123;
  source.tiles[0].flags = 3;
  source.tiles[0].extra = { label: "must not survive" };
  const restored = LocalWorld.fromJSON(source);
  assert.equal(restored.tiles[0].parent, 0);
  assert.equal(restored.tiles[0].flags & 3, 0);
  assert.equal(restored.tiles[0].extra, undefined);
  assert.equal(restored.serializeTile(0, 0).readUInt16LE(6) & 3, 0);
});

test("migrates schema-2 world repairs to schema 4 instead of repeating them", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-repair-test-"));
  try {
    const source = LocalWorld.create("REPAIR", 10, 10).toJSON();
    source.schema = 2;
    source.tiles[0].flags = 0x19;
    source.tiles[0].extra = {
      kind: "seed",
      placedAtMs: 0,
      fruitCount: 3,
    };
    const path = join(directory, "worlds", "REPAIR.json");
    const store = new LocalSandboxStore(directory);
    writeFileSync(path, JSON.stringify(source));
    const restored = store.loadWorld("REPAIR");
    assert.equal(restored.tiles[0].flags, 0);
    assert.equal(restored.tiles[0].extra, undefined);
    const persisted = JSON.parse(readFileSync(path, "utf8"));
    assert.equal(persisted.schema, 4);
    assert.equal(persisted.lastDroppedObjectUID, 0);
    assert.deepEqual(persisted.droppedObjects, []);
    assert.equal(persisted.tiles[0].flags, 0);
    assert.equal(persisted.tiles[0].extra, undefined);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("migrates schema-3 worlds to empty schema-4 object state with a backup", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-v4-migration-"));
  try {
    const source = LocalWorld.create("MIGRATE", 10, 10).toJSON();
    source.schema = 3;
    delete source.lastDroppedObjectUID;
    delete source.droppedObjects;
    const path = join(directory, "worlds", "MIGRATE.json");
    const store = new LocalSandboxStore(directory, {
      itemLookup: droppedItemLookup,
    });
    writeFileSync(path, JSON.stringify(source));

    const restored = store.loadWorld("MIGRATE");
    assert.equal(restored.lastDroppedObjectUID, 0);
    assert.deepEqual(restored.droppedObjects, []);
    const persisted = JSON.parse(readFileSync(path, "utf8"));
    assert.equal(persisted.schema, 4);
    assert.equal(persisted.lastDroppedObjectUID, 0);
    assert.deepEqual(persisted.droppedObjects, []);
    const backup = JSON.parse(readFileSync(`${path}.pre-schema4.json`, "utf8"));
    assert.equal(backup.schema, 3);
    assert.equal(Object.hasOwn(backup, "droppedObjects"), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("persists and reloads schema-4 dropped objects and their UID counter", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-drops-"));
  try {
    const firstStore = new LocalSandboxStore(directory, {
      itemLookup: droppedItemLookup,
    });
    const world = firstStore.loadWorld("PERSISTDROP");
    world.lastDroppedObjectUID = 11;
    world.droppedObjects = [
      { uid: 4, itemID: 2, count: 20, x: 96, y: 128, flags: 0 },
      { uid: 11, itemID: 12, count: 1, x: 160.5, y: 128, flags: 0 },
    ];
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, {
      itemLookup: droppedItemLookup,
    });
    const restored = secondStore.loadWorld("PERSISTDROP");
    assert.equal(restored.lastDroppedObjectUID, 11);
    assert.deepEqual(restored.droppedObjects, world.droppedObjects);
    const stream = restored.serialize();
    assert.equal(stream.readUInt32LE(stream.length - 16 - 32 - 8), 2);
    assert.equal(stream.readUInt32LE(stream.length - 16 - 32 - 4), 11);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("publishes saved after-images through the cached world identity", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-publish-test-"));
  try {
    const store = new LocalSandboxStore(directory, {
      itemLookup: droppedItemLookup,
    });
    const firstPeerWorld = store.loadWorld("SHARED");
    const secondPeerWorld = store.loadWorld("SHARED");
    assert.strictEqual(secondPeerWorld, firstPeerWorld);

    const afterWorld = LocalWorld.fromJSON(
      JSON.parse(JSON.stringify(firstPeerWorld.toJSON())),
      { itemLookup: droppedItemLookup },
    );
    afterWorld.tileAt(1, 1).fg = 2;
    afterWorld.lastDroppedObjectUID = 1;
    afterWorld.droppedObjects = [
      { uid: 1, itemID: 2, count: 7, x: 96, y: 128, flags: 0 },
    ];

    const published = store.saveWorld(afterWorld);
    assert.strictEqual(published, firstPeerWorld);
    assert.strictEqual(store.loadWorld("SHARED"), firstPeerWorld);
    assert.equal(secondPeerWorld.tileAt(1, 1).fg, 2);
    assert.deepEqual(secondPeerWorld.droppedObjects, afterWorld.droppedObjects);
    assert.equal(
      JSON.parse(readFileSync(store.worldPath("SHARED"), "utf8"))
        .lastDroppedObjectUID,
      1,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("schema-4 dropped-object state fails closed when missing or malformed", () => {
  const source = LocalWorld.create("STRICT", 10, 10, {
    itemLookup: droppedItemLookup,
  }).toJSON();
  const missing = structuredClone(source);
  delete missing.droppedObjects;
  assert.throws(
    () => LocalWorld.fromJSON(missing, { itemLookup: droppedItemLookup }),
    /missing dropped-object state/i,
  );

  const malformed = [
    {
      ...structuredClone(source),
      lastDroppedObjectUID: 0,
      droppedObjects: [
        { uid: 1, itemID: 2, count: 1, x: 64, y: 64, flags: 0 },
      ],
    },
    {
      ...structuredClone(source),
      lastDroppedObjectUID: 1,
      droppedObjects: [
        { uid: 1, itemID: 2, count: 201, x: 64, y: 64, flags: 0 },
      ],
    },
    {
      ...structuredClone(source),
      lastDroppedObjectUID: 2,
      droppedObjects: [
        { uid: 2, itemID: 2, count: 1, x: 64, y: 64, flags: 0 },
        { uid: 2, itemID: 12, count: 1, x: 96, y: 64, flags: 0 },
      ],
    },
  ];
  for (const value of malformed) {
    assert.throws(
      () => LocalWorld.fromJSON(value, { itemLookup: droppedItemLookup }),
      /dropped-object/i,
    );
  }
});

test("schema-4 persists area ownership, active weather, and creative controls", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-v3-test-"));
  const controls = {
    cameraZoom: 1_750,
    lockCameraZoom: false,
    speed: 2_100,
    acceleration: 333,
    gravity: 700,
    punchPower: 555,
    buildRange: 180,
    punchRange: 190,
    instantBreak: false,
    adminMode: true,
    feedbackSounds: false,
    developerState: false,
  };
  try {
    const firstStore = new LocalSandboxStore(directory);
    const world = firstStore.loadWorld("STATEFUL");
    const lockIndex = 5 + 4 * world.width;
    const childIndex = lockIndex + 1;
    const weatherIndex = 8 + 4 * world.width;
    Object.assign(world.tiles[lockIndex], {
      fg: 202,
      bg: 0,
      parent: 0,
      flags: 0,
      extra: createWorldLockExtra({ ownerUserID: 1 }),
    });
    world.tiles[childIndex].parent = lockIndex;
    Object.assign(world.tiles[weatherIndex], {
      fg: 934,
      bg: 0,
      parent: 0,
      flags: TILE_FLAG_IS_ON,
    });
    world.weatherID = 2;
    world.weatherSourceIndex = weatherIndex;
    firstStore.saveWorld(world);
    firstStore.savePlayerState(
      new Map([[2, 200]]),
      { back: 156 },
      controls,
      { worldName: "stateful", x: 7, y: 4 },
      {
        displayName: "Local Builder",
        level: 73,
        skinColor: 0xa1b2c3ff,
      },
    );

    const secondStore = new LocalSandboxStore(directory);
    const restored = secondStore.loadWorld("stateful");
    const restoredPlayer = secondStore.loadPlayerState([]);
    assert.equal(restored.tiles[childIndex].parent, lockIndex);
    assert.equal(restored.tiles[lockIndex].extra.ownerUserID, 1);
    assert.equal(restored.weatherID, 2);
    assert.equal(restored.weatherSourceIndex, weatherIndex);
    assert.equal(restored.tiles[weatherIndex].flags & TILE_FLAG_IS_ON, TILE_FLAG_IS_ON);
    assert.deepEqual(restoredPlayer.controls, { accountTier: 0, ...controls });
    assert.deepEqual(restoredPlayer.respawn, {
      worldName: "STATEFUL",
      x: 7,
      y: 4,
    });
    assert.deepEqual(restoredPlayer.profile, {
      displayName: "Local Builder",
      level: 73,
      skinColor: 0xa1b2c3ff,
    });

    const worldJSON = JSON.parse(
      readFileSync(join(directory, "worlds/STATEFUL.json"), "utf8"),
    );
    const playerJSON = JSON.parse(readFileSync(join(directory, "player.json"), "utf8"));
    assert.equal(worldJSON.schema, 4);
    assert.equal(worldJSON.tiles[childIndex].parent, lockIndex);
    assert.equal(worldJSON.weatherID, 2);
    assert.equal(worldJSON.weatherSourceIndex, weatherIndex);
    assert.equal(playerJSON.schema, 7);
    assert.deepEqual(playerJSON.controls, { accountTier: 0, ...controls });
    assert.deepEqual(playerJSON.profile, restoredPlayer.profile);
    assert.deepEqual(playerJSON.respawn, {
      worldName: "STATEFUL",
      x: 7,
      y: 4,
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("round-trips Door metadata and keeps following variable tiles aligned", () => {
  const world = LocalWorld.create("EXTRAS", 10, 10);
  Object.assign(world.tiles[0], {
    fg: 12,
    extra: {
      label: "LAB",
      destination: "SCIENCE42:ENTRY",
      id: "HOME",
      flags: 8,
    },
  });
  world.tiles[1].fg = 2;

  const restored = LocalWorld.fromJSON(world.toJSON());
  assert.deepEqual(restored.tiles[0].extra, {
    label: "LAB",
    destination: "SCIENCE42:ENTRY",
    id: "HOME",
    flags: 8,
  });

  const door = restored.serializeTile(0, 0);
  assert.equal(door.toString("hex"), "0c000000000001000103004c414208");
  const stream = restored.serialize();
  const firstTileOffset = 20 + Buffer.byteLength(restored.name) + 5;
  assert.ok(stream.subarray(firstTileOffset, firstTileOffset + door.length).equals(door));
  assert.ok(
    stream
      .subarray(firstTileOffset + door.length, firstTileOffset + door.length + 8)
      .equals(restored.serializeTile(1, 0)),
  );
});

test("serializes the exact minimal World Lock record", () => {
  const world = LocalWorld.create("LOCKED", 10, 10);
  Object.assign(world.tiles[0], {
    fg: 242,
    bg: 14,
    extra: {
      settings: 0,
      ownerUserID: 1,
      accessIDs: [],
      minimumEntryLevel: 0,
      worldTimer: 0,
    },
  });
  assert.equal(
    world.serializeTile(0, 0).toString("hex"),
    "f2000e0000000100030001000000000000000000000000000000",
  );
});

test("keeps the tile after a six-byte Xenonite extra aligned", () => {
  const world = LocalWorld.create("XENO", 10, 10);
  Object.assign(world.tiles[0], {
    fg: 2072,
    bg: 14,
    extra: { flags: 0x41, flags2: 0x54 },
  });
  Object.assign(world.tiles[1], { fg: 2, bg: 14 });
  const xenonite = world.serializeTile(0, 0);
  assert.equal(
    xenonite.toString("hex"),
    "18080e0000000100124154000000",
  );
  const stream = world.serialize();
  const firstTileOffset = 20 + Buffer.byteLength(world.name) + 5;
  assert.ok(
    stream
      .subarray(firstTileOffset + xenonite.length, firstTileOffset + xenonite.length + 8)
      .equals(world.serializeTile(1, 0)),
  );
});

test("round-trips offline seed/provider timers and derives their wire flags", () => {
  const itemLookup = {
    byID: new Map([
      [3, { id: 3, type: 19 }],
      [928, { id: 928, type: 38 }],
    ]),
  };
  const world = LocalWorld.create("GROWTH", 10, 10, { itemLookup });
  Object.assign(world.tiles[0], {
    fg: 3,
    bg: 14,
    flags: 0x19,
    extra: {
      kind: "seed",
      placedAtMs: 1_000,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  });
  Object.assign(world.tiles[1], {
    fg: 928,
    bg: 14,
    extra: { kind: "provider", placedAtMs: 2_000 },
  });

  const restored = LocalWorld.fromJSON(world.toJSON(), { itemLookup });
  assert.equal(restored.tiles[0].flags & 0x19, 0);
  assert.deepEqual(restored.tiles[0].extra, {
    kind: "seed",
    placedAtMs: 1_000,
    fruitCount: 3,
    willSpawnSeed: false,
  });
  assert.equal(
    restored.serializeTile(0, 0, { nowMs: 32_000 }).toString("hex"),
    "03000e0000001100041f00000003",
  );
  assert.equal(
    restored.serializeTile(1, 0, { nowMs: 43_202_000 }).toString("hex"),
    "a0030e000000010009c0a80000",
  );
});

test("persists seed and provider timers across a real Store reload", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-growth-test-"));
  const itemLookup = {
    byID: new Map([
      [3, { id: 3, type: 19 }],
      [928, { id: 928, type: 38 }],
    ]),
  };
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("TIMERS");
    Object.assign(world.tileAt(1, 1), {
      fg: 3,
      extra: {
        kind: "seed",
        placedAtMs: 1_000,
        fruitCount: 3,
        willSpawnSeed: false,
      },
    });
    Object.assign(world.tileAt(2, 1), {
      fg: 928,
      extra: { kind: "provider", placedAtMs: 2_000 },
    });
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup });
    const restored = secondStore.loadWorld("TIMERS");
    assert.equal(restored.tileAt(1, 1).extra.placedAtMs, 1_000);
    assert.equal(
      restored.serializeTile(1, 1, { nowMs: 32_000 }).subarray(-6).toString("hex"),
      "041f00000003",
    );
    assert.equal(restored.tileAt(2, 1).extra.placedAtMs, 2_000);
    assert.equal(
      restored
        .serializeTile(2, 1, { nowMs: 43_202_000 })
        .subarray(-5)
        .toString("hex"),
      "09c0a80000",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
