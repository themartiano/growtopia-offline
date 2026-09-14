import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction } from "../src/sandbox-protocol.mjs";
import {
  createSpecialWeatherExtra,
  serializeSpecialWeatherExtra,
  SPECIAL_WEATHER_EXTRA_ITEM_IDS,
  WEATHER_INFINITY_ITEM_IDS,
  WEATHER_SPECIAL_COMPOSITE_ITEM_IDS,
  WEATHER_SPECIAL_U32_ITEM_IDS,
} from "../src/special-weather-extra.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));

test("special weather families stay pinned to their exact catalogue types", () => {
  for (const id of WEATHER_SPECIAL_U32_ITEM_IDS) assert.equal(byID.get(id)?.type, 81);
  for (const id of WEATHER_SPECIAL_COMPOSITE_ITEM_IDS) {
    assert.equal(byID.get(id)?.type, 89);
  }
  for (const id of WEATHER_INFINITY_ITEM_IDS) assert.equal(byID.get(id)?.type, 134);
  assert.equal(SPECIAL_WEATHER_EXTRA_ITEM_IDS.size, 10);
});

test("special weather serializers emit the exact Mac v5.55 tails", () => {
  assert.deepEqual(createSpecialWeatherExtra(3694), { value: 0 });
  assert.deepEqual(createSpecialWeatherExtra(3832), {
    primary: 0,
    secondary: 0,
    flags: 0,
  });
  assert.equal(
    serializeSpecialWeatherExtra({ value: 0x12345678 }, 3694).toString("hex"),
    "2878563412",
  );
  assert.equal(
    serializeSpecialWeatherExtra(
      { primary: 1, secondary: 2, flags: 3 },
      3832,
    ).toString("hex"),
    "31010000000200000003",
  );
  assert.equal(
    serializeSpecialWeatherExtra({ value: 9 }, 10058).toString("hex"),
    "4d09000000",
  );
});

test("fixed and configurable special weather machines use complete tile framing", () => {
  const itemLookup = { byID };
  const world = LocalWorld.create("SPECIALWEATHER", 10, 10, { itemLookup });
  const heatwave = world.tileAt(1, 1);
  assert.equal(
    applyBasicTileAction(heatwave, byID.get(3694), { world }).reason,
    "weather-machine",
  );
  assert.deepEqual(heatwave.extra, { value: 0 });
  assert.equal(
    world.serializeTile(1, 1).toString("hex"),
    "6e0e0000000001002800000000",
  );

  const infinity = world.tileAt(2, 1);
  assert.equal(
    applyBasicTileAction(infinity, byID.get(10058), { world }).reason,
    "special-weather-controller",
  );
  assert.deepEqual(infinity.extra, { value: 0 });
  assert.equal(
    world.serializeTile(2, 1).toString("hex"),
    "4a270000000001004d00000000",
  );
});

