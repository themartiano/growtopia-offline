import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  COUNTRY_FLAG_ITEM_ID,
  COUNTRY_FLAG_ITEM_TYPE,
  createCountryFlagExtra,
  DEFAULT_COUNTRY_FLAG_CODE,
  isCountryFlagItem,
  normalizeCountryFlagCode,
  sanitizeCountryFlagExtra,
  serializeCountryFlagExtra,
  TILE_EXTRA_TYPE_COUNTRY_FLAG,
} from "../src/country-flag-extra.mjs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import { serializeTileRecord } from "../src/tile-extra.mjs";
import { applyRectangleEdit, parseFillArguments } from "../src/world-edit.mjs";

const catalogue = decodeItemCatalog(
  fs.readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const itemLookup = buildItemLookup(catalogue.items);

test("pins the complete type-74 Country Flag family", () => {
  const family = catalogue.items.filter(
    (item) => item.type === COUNTRY_FLAG_ITEM_TYPE,
  );
  assert.deepEqual(family.map(({ id, name }) => ({ id, name })), [
    { id: COUNTRY_FLAG_ITEM_ID, name: "Country Flag" },
  ]);
  assert.equal(isCountryFlagItem(family[0]), true);
  assert.equal(isCountryFlagItem({ id: COUNTRY_FLAG_ITEM_ID, type: 17 }), false);
  assert.match(family[0].description, /display your country's flag/u);
});

test("serializes the exact discriminator-33 u16 string frame", () => {
  assert.equal(TILE_EXTRA_TYPE_COUNTRY_FLAG, 33);
  assert.equal(DEFAULT_COUNTRY_FLAG_CODE, "us");
  assert.deepEqual(createCountryFlagExtra(), { country: "us" });
  assert.deepEqual(createCountryFlagExtra({ country: "PT" }), {
    country: "pt",
  });
  assert.deepEqual(sanitizeCountryFlagExtra({ country: "pt|bad" }), {
    country: "us",
  });
  assert.equal(normalizeCountryFlagCode(" GB "), "gb");
  assert.equal(normalizeCountryFlagCode("usa"), null);
  assert.equal(serializeCountryFlagExtra().toString("hex"), "2102007573");
  assert.equal(
    serializeCountryFlagExtra({ country: "pt" }).toString("hex"),
    "2102007074",
  );
  assert.equal(
    serializeTileRecord({
      fg: COUNTRY_FLAG_ITEM_ID,
      bg: 14,
      parent: 0,
      flags: 0,
      extra: { country: "us" },
    }).toString("hex"),
    "420d0e00000001002102007573",
  );
});

test("normal and rectangle placement copy the local country and facing policy", () => {
  const world = LocalWorld.create("FLAGS", 10, 10, { itemLookup });
  const item = itemLookup.byID.get(COUNTRY_FLAG_ITEM_ID);
  const tile = world.tileAt(2, 2);
  Object.assign(tile, { fg: 0, bg: 14, parent: 0, flags: 0 });
  const placed = applyBasicTileAction(tile, item, {
    world,
    tankState: 1 << 4,
    placementCountry: "pt",
  });
  assert.equal(placed.reason, "country-flag");
  assert.equal(placed.changed, true);
  assert.deepEqual(tile.extra, { country: "pt" });
  assert.equal(tile.flags, 0x0020);
  assert.equal(sanitizeBasicWorld(world, itemLookup), 0);
  assert.equal(
    world.serializeTile(2, 2).toString("hex"),
    "420d0e00000021002102007074",
  );

  const rectangle = parseFillArguments(world, `${COUNTRY_FLAG_ITEM_ID} 3 2 4 2`);
  const filled = applyRectangleEdit(world, rectangle, item, {
    placementCountry: "gb",
  });
  assert.deepEqual(filled.changedTileIndices, [23, 24]);
  assert.deepEqual(world.tileAt(3, 2).extra, { country: "gb" });
  assert.deepEqual(world.tileAt(4, 2).extra, { country: "gb" });
  assert.equal(world.tileAt(3, 2).flags, 0, "mass edit defaults right-facing");
});

test("Country Flag country state survives a real local-store reload", () => {
  const directory = fs.mkdtempSync(join(tmpdir(), "growtopia-country-flag-test-"));
  try {
    const firstStore = new LocalSandboxStore(directory, { itemLookup });
    const world = firstStore.loadWorld("FLAGRELOAD");
    const tile = world.tileAt(2, 2);
    Object.assign(tile, {
      fg: COUNTRY_FLAG_ITEM_ID,
      bg: 14,
      parent: 0,
      flags: 0x20,
      extra: { country: "pt" },
    });
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory, { itemLookup });
    const restored = secondStore.loadWorld("FLAGRELOAD").tileAt(2, 2);
    assert.deepEqual(restored.extra, { country: "pt" });
    assert.equal(
      serializeTileRecord(restored).toString("hex"),
      "420d0e00000021002102007074",
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("server uses one country code for avatar spawn and every placement path", () => {
  const serverSource = fs.readFileSync(
    new URL("../src/server.mjs", import.meta.url),
    "utf8",
  );
  assert.match(serverSource, /const LOCAL_AVATAR_COUNTRY = "pt"/u);
  assert.match(serverSource, /country\|\$\{titleState\.country\}/u);
  assert.match(serverSource, /country: titledCountryState\(session\.countryCode, titles\)/u);
  assert.match(serverSource, /countryCode: LOCAL_AVATAR_COUNTRY/u);
  assert.equal(
    [...serverSource.matchAll(/placementCountry: session\.countryCode/gu)].length,
    3,
    "normal click, /place, and /fill must use the same avatar country",
  );
});
