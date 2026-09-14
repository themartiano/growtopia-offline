import assert from "node:assert/strict";
import test from "node:test";
import {
  createBulletinExtra,
  doorDisplayLabel,
  createDoorExtra,
  createDisplayBlockExtra,
  createMannequinExtra,
  createProviderExtra,
  createSeedExtra,
  createSignExtra,
  createWorldLockExtra,
  createXenoniteExtra,
  normalizeDoorDestination,
  normalizeDoorID,
  normalizeDoorLabel,
  normalizeSignText,
  normalizeTileExtra,
  PORTAL_ITEM_IDS,
  sanitizeDoorExtra,
  sanitizeWorldLockExtra,
  serializeDoorExtra,
  serializeBulletinExtra,
  serializeDisplayBlockExtra,
  serializeMannequinExtra,
  serializeProviderExtra,
  serializeSeedExtra,
  serializeSignExtra,
  serializeTileRecord,
  serializeTileExtra,
  serializeWorldLockExtra,
  serializeXenoniteExtra,
  TILE_EXTRA_DOOR_LOCKED,
  TILE_EXTRA_TYPE_DOOR,
  TILE_EXTRA_TYPE_BULLETIN,
  TILE_EXTRA_TYPE_DISPLAY_BLOCK,
  TILE_EXTRA_TYPE_LOCK,
  TILE_EXTRA_TYPE_MANNEQUIN,
  TILE_EXTRA_TYPE_PROVIDER,
  TILE_EXTRA_TYPE_SEED,
  TILE_EXTRA_TYPE_SIGN,
} from "../src/tile-extra.mjs";

test("distinguishes item type 2 from the Door TileExtra discriminator", () => {
  const extra = serializeDoorExtra({});
  assert.equal(TILE_EXTRA_TYPE_DOOR, 1);
  assert.equal(extra.toString("hex"), "01000000");
});

test("all seven type-26 portals use the complete Door-extra1 map record", () => {
  assert.equal(PORTAL_ITEM_IDS.size, 7);
  assert.deepEqual(normalizeTileExtra({}, 544), {
    label: "",
    destination: "",
    id: "",
    flags: 0,
  });
  assert.equal(
    serializeTileRecord({
      fg: 544,
      bg: 0,
      parent: 0,
      flags: 0,
      extra: {},
    }).toString("hex"),
    "200200000000010001000000",
  );
});

test("exports foreground-directed creation, normalization, and serialization helpers", () => {
  assert.deepEqual(createDoorExtra({ destination: "lab:entry" }), {
    label: "",
    destination: "LAB:ENTRY",
    id: "",
    flags: 0,
  });
  assert.deepEqual(createWorldLockExtra({ ownerUserID: 7 }).ownerUserID, 7);
  assert.equal(normalizeTileExtra({ label: "Door" }, 12).label, "Door");
  assert.equal(normalizeTileExtra({ ownerUserID: 7 }, 242).ownerUserID, 7);
  assert.equal(normalizeTileExtra({}, 2), null);
  assert.equal(serializeTileExtra({}, 12).toString("hex"), "01000000");
  assert.equal(serializeTileExtra({}, 6).toString("hex"), "0104004558495400");
  assert.equal(serializeTileExtra({}, 2), null);
});

test("serializes Door labels with their UTF-8 byte length", () => {
  const extra = serializeDoorExtra({ label: "é", flags: TILE_EXTRA_DOOR_LOCKED });
  assert.equal(extra.readUInt8(0), 1);
  assert.equal(extra.readUInt16LE(1), 2);
  assert.equal(extra.subarray(3, 5).toString("utf8"), "é");
  assert.equal(extra.readUInt8(5), 0x08);

  const limited = normalizeDoorLabel("é".repeat(60));
  assert.equal(Buffer.byteLength(limited), 100);
  assert.equal([...limited].length, 50);
});

test("serializes editable signs with byte-safe text and the mandatory tail", () => {
  assert.equal(TILE_EXTRA_TYPE_SIGN, 2);
  assert.deepEqual(createSignExtra({ text: "A|B\né" }), { text: "A B é" });
  assert.equal(Buffer.byteLength(normalizeSignText("é".repeat(80))), 128);
  assert.equal(serializeSignExtra({}).toString("hex"), "020000ffffffff");
  assert.equal(
    serializeSignExtra({ text: "`!WATER" }).toString("hex"),
    "02070060215741544552ffffffff",
  );
  assert.equal(
    serializeTileRecord({
      fg: 20,
      bg: 14,
      parent: 0,
      flags: 0,
      extra: { text: "" },
    }).toString("hex"),
    "14000e0000000100020000ffffffff",
  );
});

test("keeps Bulletin posts local while emitting the exact empty network schema", () => {
  assert.equal(TILE_EXTRA_TYPE_BULLETIN, 7);
  assert.deepEqual(
    createBulletinExtra({
      posts: [{ author: "Local|Player", message: "Hello\nworld" }],
    }),
    {
      posts: [{ author: "Local Player", message: "Hello world" }],
    },
  );
  assert.equal(
    serializeBulletinExtra().toString("hex"),
    "0700000000000000",
  );
  assert.equal(
    serializeTileRecord({
      fg: 658,
      bg: 14,
      parent: 0,
      flags: 0,
      extra: { posts: [] },
    }).toString("hex"),
    "92020e00000001000700000000000000",
  );
});

test("serializes the exact label-only Mannequin record", () => {
  assert.equal(TILE_EXTRA_TYPE_MANNEQUIN, 14);
  assert.deepEqual(createMannequinExtra({ label: "LOCAL|MODEL" }), {
    label: "LOCAL MODEL",
    flags: 0,
    hairColor: 0xffff_ffff,
    clothing: Array(9).fill(0),
  });
  assert.equal(
    serializeMannequinExtra({}).toString("hex"),
    "0e000000ffffffff000000000000000000000000000000000000",
  );
  assert.equal(
    serializeTileRecord({
      fg: 1420,
      bg: 14,
      parent: 0,
      flags: 0,
      extra: {},
    }).toString("hex"),
    "8c050e00000001000e000000ffffffff000000000000000000000000000000000000",
  );
});

test("uses the binary-confirmed destination fallback for an empty Door label", () => {
  assert.equal(doorDisplayLabel({ destination: "LAB:ENTRY" }), "LAB...");
  assert.equal(doorDisplayLabel({ destination: ":ENTRY" }), "...");
  assert.equal(
    serializeDoorExtra({ destination: "LAB:ENTRY" }).toString("hex"),
    "0106004c41422e2e2e00",
  );
});

test("normalizes identifiers and neutralizes dialog-command injection", () => {
  assert.equal(normalizeDoorDestination(" `4lab:entry "), "LAB:ENTRY");
  assert.equal(normalizeDoorDestination(":entry"), ":ENTRY");
  assert.equal(normalizeDoorDestination("LAB::ENTRY"), null);
  assert.equal(normalizeDoorDestination("LAB|embed_data|tilex|1"), null);
  assert.equal(normalizeDoorDestination("LAB\nOTHER"), null);
  assert.equal(normalizeDoorID(" entry "), "ENTRY");
  assert.equal(normalizeDoorID("TOO-LONG-ID"), null);
  assert.equal(normalizeDoorLabel("A|B\nC\0D"), "A B C D");
});

test("forces Main Door local metadata and exact EXIT payload", () => {
  const main = sanitizeDoorExtra(
    { label: "unsafe", destination: "LAB", id: "X", flags: 0xff },
    { mainDoor: true },
  );
  assert.deepEqual(main, { label: "", destination: "EXIT", id: "", flags: 0 });
  assert.equal(
    serializeDoorExtra({}, { mainDoor: true }).toString("hex"),
    "0104004558495400",
  );
});

test("serializes the mandatory v27 World Lock tail", () => {
  const extra = serializeWorldLockExtra({ ownerUserID: 1 });
  assert.equal(TILE_EXTRA_TYPE_LOCK, 3);
  assert.equal(extra.length, 18);
  assert.equal(
    extra.toString("hex"),
    "030001000000000000000000000000000000",
  );
});

test("serializes Xenonite as u8 flags plus u32 little-endian flags2", () => {
  assert.deepEqual(createXenoniteExtra({ flags: 0x141, flags2: -1 }), {
    flags: 0x41,
    flags2: 0xffff_ffff,
  });
  assert.equal(
    serializeXenoniteExtra({ flags: 0x41, flags2: 0x24 }).toString("hex"),
    "124124000000",
  );
  assert.equal(
    serializeTileRecord({
      fg: 2072,
      bg: 14,
      parent: 0,
      flags: 0,
      extra: { flags: 0, flags2: 0 },
    }).toString("hex"),
    "18080e0000000100120000000000",
  );
});

test("serializes seed age and structural flags from a persistent timestamp", () => {
  const placedAtMs = 1_000_000;
  assert.deepEqual(createSeedExtra({ nowMs: placedAtMs }), {
    kind: "seed",
    placedAtMs,
    fruitCount: 3,
    willSpawnSeed: false,
  });
  assert.deepEqual(
    createSeedExtra({
      nowMs: placedAtMs,
      placedAtMs: placedAtMs + 50_000,
      fruitCount: 999,
      seedDropped: true,
    }),
    {
      kind: "seed",
      placedAtMs,
      fruitCount: 4,
      willSpawnSeed: true,
    },
  );
  assert.equal(TILE_EXTRA_TYPE_SEED, 4);
  assert.equal(
    serializeSeedExtra(
      { kind: "seed", placedAtMs, fruitCount: 3 },
      { nowMs: placedAtMs + 31_000 },
    ).toString("hex"),
    "041f00000003",
  );
  assert.equal(
    serializeTileRecord(
      {
        fg: 3,
        bg: 14,
        parent: 0,
        flags: 0,
        extra: { kind: "seed", placedAtMs, fruitCount: 3 },
      },
      { nowMs: placedAtMs, itemType: 19 },
    ).toString("hex"),
    "03000e0000001100040000000003",
  );
  assert.equal(
    serializeTileRecord(
      {
        fg: 3,
        bg: 14,
        parent: 0,
        flags: 0,
        extra: {
          kind: "seed",
          placedAtMs,
          fruitCount: 3,
          willSpawnSeed: true,
        },
      },
      { nowMs: placedAtMs, itemType: 19 },
    ).toString("hex"),
    "03000e0000001900040000000003",
  );
  assert.equal(
    serializeSeedExtra(
      { kind: "seed", placedAtMs: 0, fruitCount: 3 },
      { nowMs: (0xffff_ffff + 10) * 1000 },
    ).toString("hex"),
    "04ffffffff03",
  );
});

test("fails closed when dynamic extra metadata disagrees with item family", () => {
  assert.equal(
    normalizeTileExtra(
      { kind: "seed", placedAtMs: 0, fruitCount: 3 },
      2,
      { itemType: 17 },
    ),
    null,
  );
  assert.equal(
    serializeTileExtra(
      { kind: "provider", placedAtMs: 0 },
      500,
      { itemType: 38, nowMs: 0 },
    ),
    null,
  );
  assert.equal(
    serializeTileRecord({
      fg: 2,
      bg: 14,
      parent: 0,
      flags: 0x19,
      extra: { kind: "seed", placedAtMs: 0, fruitCount: 3 },
    }).length,
    8,
  );
  assert.equal(
    serializeTileRecord({
      fg: 3,
      bg: 14,
      parent: 0,
      flags: 0x19,
      extra: { kind: "seed", placedAtMs: 0, fruitCount: 3 },
    }).length,
    8,
  );
  assert.equal(
    serializeTileRecord(
      {
        fg: 3,
        bg: 14,
        parent: 0,
        flags: 0,
        seed: { kind: "seed", placedAtMs: 0, fruitCount: 3 },
      },
      { itemType: 19, nowMs: 0 },
    ).length,
    8,
  );
});

test("serializes provider age with the exact discriminator-9 layout", () => {
  const placedAtMs = 5_000;
  assert.deepEqual(createProviderExtra({ nowMs: placedAtMs }), {
    kind: "provider",
    placedAtMs,
  });
  assert.equal(TILE_EXTRA_TYPE_PROVIDER, 9);
  assert.equal(
    serializeProviderExtra(
      { kind: "provider", placedAtMs },
      { nowMs: placedAtMs + 43_200_000 },
    ).toString("hex"),
    "09c0a80000",
  );
  assert.equal(
    serializeTileRecord(
      {
        fg: 928,
        bg: 14,
        parent: 0,
        flags: 0,
        extra: { kind: "provider", placedAtMs },
      },
      { nowMs: placedAtMs },
    ).toString("hex"),
    "a0030e00000001000900000000",
  );
});

test("serializes Display Block item metadata with discriminator 23", () => {
  assert.equal(TILE_EXTRA_TYPE_DISPLAY_BLOCK, 23);
  assert.deepEqual(createDisplayBlockExtra({ displayedItemID: 2 }), {
    displayedItemID: 2,
  });
  assert.equal(
    serializeDisplayBlockExtra({ displayedItemID: 2 }).toString("hex"),
    "1702000000",
  );
  assert.equal(
    serializeTileRecord({
      fg: 2946,
      bg: 14,
      parent: 0,
      flags: 0,
      extra: { displayedItemID: 0 },
    }).toString("hex"),
    "820b0e00000001001700000000",
  );
});

test("bounds and de-duplicates World Lock access entries", () => {
  const lock = sanitizeWorldLockExtra({
    settingsFlags: 0x110,
    ownerID: 1,
    accessList: [1, 2, 2, -100, -100, -19, -201, 3, 0],
    minEntryLevel: 999,
    worldTimer: -1,
  });
  assert.deepEqual(lock, {
    settings: 0x10,
    ownerUserID: 1,
    accessIDs: [2, -100, 3],
    minimumEntryLevel: 125,
    worldTimer: 0,
  });

  const extra = serializeWorldLockExtra(lock);
  assert.equal(extra.length, 30);
  assert.equal(extra.readUInt32LE(6), 3);
  assert.equal(extra.readInt32LE(10), 2);
  assert.equal(extra.readInt32LE(14), -100);
  assert.equal(extra.readInt32LE(18), 3);
  assert.equal(extra.readInt32LE(22), 125);
  assert.equal(extra.readInt32LE(26), 0);
});

test("serializes exact full Door, Main Door, and World Lock tile fixtures", () => {
  assert.equal(
    serializeTileRecord({ fg: 12, bg: 14, parent: 0, flags: 0, door: {} }).toString(
      "hex",
    ),
    "0c000e000000010001000000",
  );
  assert.equal(
    serializeTileRecord({ fg: 6, bg: 14, parent: 0, flags: 0 }).toString("hex"),
    "06000e00000001000104004558495400",
  );
  assert.equal(
    serializeTileRecord({ fg: 30, bg: 14, parent: 0, flags: 0 }).toString("hex"),
    "1e000e000000010001000000",
  );
  assert.equal(
    serializeTileRecord({
      fg: 242,
      bg: 14,
      parent: 99,
      flags: 2,
      lock: { ownerUserID: 1 },
    }).toString("hex"),
    "f2000e0000000100030001000000000000000000000000000000",
  );
});

test("writes the repeated parent before Door extra data", () => {
  assert.equal(
    serializeTileRecord({
      fg: 12,
      bg: 14,
      parent: 123,
      flags: 2,
      door: {},
    }).toString("hex"),
    "0c000e007b0003007b0001000000",
  );
});

test("clears an unsafe extra-data bit for unsupported foregrounds", () => {
  const tile = serializeTileRecord({ fg: 2, bg: 14, parent: 0, flags: 1 });
  assert.equal(tile.length, 8);
  assert.equal(tile.readUInt16LE(6), 0);
});
