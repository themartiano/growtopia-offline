import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildItemLookup,
  decodeItemCatalog,
  findItem,
} from "../src/item-catalog.mjs";
import {
  BULLETIN_ITEM_IDS,
  DISPLAY_BLOCK_ITEM_ID,
  DOOR_ITEM_IDS,
  LOCK_ITEM_IDS,
  MAIN_DOOR_ITEM_IDS,
  MANNEQUIN_ITEM_IDS,
  PORTAL_ITEM_IDS,
  SAFE_PROVIDER_ITEM_IDS,
  SIGN_ITEM_IDS,
  XENONITE_ITEM_ID,
} from "../src/tile-extra.mjs";
import {
  AUDIO_GEAR_ITEM_IDS,
  AUDIO_GEAR_ITEM_TYPE,
} from "../src/audio-gear-extra.mjs";
import {
  PATH_MARKER_ITEM_IDS,
  PATH_MARKER_ITEM_TYPE,
} from "../src/path-marker-extra.mjs";
import {
  DRESSUP_ITEM_IDS,
  DRESSUP_ITEM_TYPE,
} from "../src/phone-booth-extra.mjs";
import {
  COUNTRY_FLAG_ITEM_ID,
  COUNTRY_FLAG_ITEM_TYPE,
} from "../src/country-flag-extra.mjs";
import {
  STORM_CLOUD_ITEM_ID,
  STORM_CLOUD_ITEM_TYPE,
} from "../src/storm-cloud-extra.mjs";

const itemData = readFileSync(
  new URL("../runtime/items-v5.33-osx.dat", import.meta.url),
);

test("decodes the pinned v22 Mac item catalogue through its final record", () => {
  const catalog = decodeItemCatalog(itemData);
  assert.equal(catalog.version, 22);
  assert.equal(catalog.itemCount, 15_796);
  assert.equal(catalog.items.length, 15_796);
  assert.deepEqual(
    catalog.items.slice(0, 4).map(({ id, name }) => ({ id, name })),
    [
      { id: 0, name: "Blank" },
      { id: 1, name: "Blank Seed" },
      { id: 2, name: "Dirt" },
      { id: 3, name: "Dirt Seed" },
    ],
  );
  assert.match(catalog.items[5984].description, /high jump/i);
  assert.match(catalog.items[12152].description, /speedy/i);
  assert.match(catalog.items[12156].description, /punch damage/i);
  assert.equal(catalog.items[228].name, "Grow Spray Fertilizer");
  assert.equal(catalog.items[228].type, 8);
  assert.match(catalog.items[228].description, /grow it an hour faster/i);
  assert.match(catalog.items[1062].description, /instantly grow it to full size/i);
  assert.match(catalog.items[1062].description, /30 day/i);
  assert.match(catalog.items[1778].description, /24 hours/i);
  assert.match(catalog.items[10_672].description, /grow it an hour faster/i);
  assert.match(catalog.items[12_600].description, /all trees to full size/i);
  assert.match(catalog.items[12_600].description, /30 days/i);
  assert.match(catalog.items[13_574].description, /all trees by 24 hours/i);
  assert.equal(catalog.items[250].name, "Asbestos Boots");
  assert.equal(catalog.items[250].type, 20);
  assert.equal(catalog.items[250].bodyPart, 3);
  assert.match(catalog.items[250].description, /damage by 50%/i);
});

test("decodes flags2 at the audited v9+ catalogue offset", () => {
  const items = decodeItemCatalog(itemData).items;
  assert.equal(items[9].name, "Bedrock Seed");
  assert.equal(items[9].flags2, 0);
  assert.equal(items[156].name, "Fairy Wings");
  assert.equal(items[156].flags2, 1 << 18);
  assert.equal(items[5814].name, "Guild Lock");
  assert.equal(items[5814].flags2, 1 << 9);
});

test("separates legacy ingredient, post-grow fx flags, and schema recipe fields", () => {
  const pinned = decodeItemCatalog(itemData).items;
  assert.equal(pinned.filter((item) => item.legacyIngredient !== 0).length, 0);
  assert.equal(pinned.filter((item) => item.fxFlags !== 0).length, 360);
  assert.equal(
    pinned.filter((item) => item.recipeSeed1 !== 0 || item.recipeSeed2 !== 0)
      .length,
    0,
  );

  const number = (size, write, value) => {
    const buffer = Buffer.alloc(size);
    buffer[write](value, 0);
    return buffer;
  };
  const u8 = (value) => number(1, "writeUInt8", value);
  const i8 = (value) => number(1, "writeInt8", value);
  const u16 = (value) => number(2, "writeUInt16LE", value);
  const i16 = (value) => number(2, "writeInt16LE", value);
  const u32 = (value) => number(4, "writeUInt32LE", value);
  const i32 = (value) => number(4, "writeInt32LE", value);
  const string = (value = "") => {
    const bytes = Buffer.from(value, "utf8");
    return Buffer.concat([u16(bytes.length), bytes]);
  };

  const schema23 = Buffer.concat([
    u16(23),
    u32(1),
    i32(777),
    u16(0x1234),
    u8(19),
    u8(2),
    string(), // encoded item name; empty needs no XOR transform
    string(), // texture
    u32(0),
    u8(0),
    i32(-1),
    u8(1),
    u8(2),
    u8(3),
    i8(0),
    u8(0),
    u8(18),
    i32(8),
    u8(0),
    i16(2),
    u8(200),
    string(),
    Buffer.alloc(8),
    string(),
    string(),
    string(),
    string(),
    Buffer.from([1, 2, 3, 4]),
    Buffer.alloc(8),
    i32(-123_456),
    u32(68),
    u32(0x8000_0001),
    string(),
    string(),
    string(),
    Buffer.alloc(8),
    Buffer.alloc(64),
    Buffer.alloc(8),
    string(),
    Buffer.alloc(13),
    Buffer.alloc(4),
    Buffer.alloc(4),
    Buffer.alloc(25),
    string(),
    string(),
    Buffer.alloc(4),
    Buffer.alloc(4),
    Buffer.alloc(9),
    Buffer.alloc(1),
    Buffer.alloc(1),
    string("schema-23 recipe"),
    u16(3),
    u16(15),
  ]);
  const decoded = decodeItemCatalog(schema23).items[0];
  assert.equal(decoded.legacyIngredient, -123_456);
  assert.equal(decoded.growTime, 68);
  assert.equal(decoded.fxFlags, 0x8000_0001);
  assert.equal(decoded.description, "schema-23 recipe");
  assert.equal(decoded.recipeSeed1, 3);
  assert.equal(decoded.recipeSeed2, 15);
});

test("decodes block durability in normal fist hits while retaining raw damage", () => {
  const items = decodeItemCatalog(itemData).items;
  assert.equal(items[2].breakDamage, 18);
  assert.equal(items[2].breakHits, 3);
  assert.equal(items[2].restoreTime, 8);
  assert.equal(items[10].breakDamage, 60);
  assert.equal(items[10].breakHits, 10);
  assert.equal(items[10].restoreTime, 5);
  assert.equal(items[14].restoreTime, 4);
});

test("finds creative items by ID, exact name, or unique prefix", () => {
  const lookup = buildItemLookup(decodeItemCatalog(itemData).items);
  assert.equal(findItem("2", lookup)?.name, "Dirt");
  assert.equal(findItem("cave background", lookup)?.id, 14);
  assert.equal(findItem("dirt se", lookup)?.id, 3);
  assert.equal(findItem("door", lookup)?.id, 12);
  assert.equal(findItem("a", lookup), null); // deliberately ambiguous
});

test("keeps every static TileExtra family bound to the pinned catalogue type", () => {
  const items = decodeItemCatalog(itemData).items;
  const lookup = buildItemLookup(items);
  const assertFamily = (ids, type) => {
    for (const itemID of ids) {
      assert.equal(
        lookup.byID.get(itemID)?.type,
        type,
        `item ${itemID} must remain type ${type}`,
      );
    }
  };
  assertFamily(DOOR_ITEM_IDS, 2);
  assertFamily(MAIN_DOOR_ITEM_IDS, 13);
  assertFamily(PORTAL_ITEM_IDS, 26);
  assert.equal(PORTAL_ITEM_IDS.size, 7);
  assertFamily(LOCK_ITEM_IDS, 3);
  assert.equal(LOCK_ITEM_IDS.size, 25);
  assertFamily(SIGN_ITEM_IDS, 10);
  assertFamily(BULLETIN_ITEM_IDS, 34);
  assertFamily(MANNEQUIN_ITEM_IDS, 49);
  assertFamily(SAFE_PROVIDER_ITEM_IDS, 38);
  assert.equal(SAFE_PROVIDER_ITEM_IDS.size, 23);
  assert.equal(items.filter((item) => item.type === 38).length, 41);
  assert.equal(items.filter((item) => item.type === 32).length, 8);
  assert.equal(lookup.byID.get(DISPLAY_BLOCK_ITEM_ID)?.type, 61);
  assert.equal(lookup.byID.get(XENONITE_ITEM_ID)?.type, 54);
  assertFamily(AUDIO_GEAR_ITEM_IDS, AUDIO_GEAR_ITEM_TYPE);
  assertFamily(PATH_MARKER_ITEM_IDS, PATH_MARKER_ITEM_TYPE);
  assertFamily(DRESSUP_ITEM_IDS, DRESSUP_ITEM_TYPE);
  assert.equal(DRESSUP_ITEM_IDS.size, 2);
  assert.equal(
    lookup.byID.get(COUNTRY_FLAG_ITEM_ID)?.type,
    COUNTRY_FLAG_ITEM_TYPE,
  );
  assert.equal(
    lookup.byID.get(STORM_CLOUD_ITEM_ID)?.type,
    STORM_CLOUD_ITEM_TYPE,
  );
});
