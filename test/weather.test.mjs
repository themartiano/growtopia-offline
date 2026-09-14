import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import {
  applyBasicTileAction,
  sanitizeBasicWorld,
} from "../src/sandbox-protocol.mjs";
import { TILE_FLAG_IS_ON } from "../src/tile-extra.mjs";
import {
  DEFAULT_WEATHER_ID,
  isWeatherMachineItem,
  parseWeatherArgument,
  sanitizeWorldWeather,
  setWorldWeather,
  toggleWeatherMachine,
  WEATHER_MACHINE_WEATHER_BY_ITEM_ID,
  weatherIDForMachine,
  weatherName,
} from "../src/weather.mjs";

test("the audited weather-machine catalogue has 44 unique item/weather pairs", () => {
  assert.equal(WEATHER_MACHINE_WEATHER_BY_ITEM_ID.size, 44);
  assert.equal(
    new Set(WEATHER_MACHINE_WEATHER_BY_ITEM_ID.values()).size,
    WEATHER_MACHINE_WEATHER_BY_ITEM_ID.size,
  );
  assert.deepEqual(WEATHER_MACHINE_WEATHER_BY_ITEM_ID.get(932), 0);
  assert.deepEqual(WEATHER_MACHINE_WEATHER_BY_ITEM_ID.get(934), 2);
  assert.deepEqual(WEATHER_MACHINE_WEATHER_BY_ITEM_ID.get(15240), 80);

  for (const [itemID, weatherID] of WEATHER_MACHINE_WEATHER_BY_ITEM_ID) {
    assert.equal(isWeatherMachineItem({ id: itemID }), true);
    assert.equal(weatherIDForMachine(itemID), weatherID);
    assert.equal(Number.isInteger(weatherID), true);
    assert.ok(weatherID >= 0 && weatherID <= 255);
  }
  assert.equal(isWeatherMachineItem({ id: 2 }), false);
  assert.equal(weatherIDForMachine(2), null);
});

test("weather command parsing accepts IDs, normalized names, and reset aliases", () => {
  assert.deepEqual(parseWeatherArgument("2"), { accepted: true, weatherID: 2 });
  assert.deepEqual(parseWeatherArgument("rainy city"), { accepted: true, weatherID: 5 });
  assert.deepEqual(parseWeatherArgument("ST. PADDY'S DAY"), { accepted: true, weatherID: 37 });
  assert.deepEqual(parseWeatherArgument("dragonskeep"), { accepted: true, weatherID: 79 });
  assert.deepEqual(parseWeatherArgument("reset"), {
    accepted: true,
    weatherID: DEFAULT_WEATHER_ID,
  });
  assert.deepEqual(parseWeatherArgument("256"), {
    accepted: false,
    reason: "invalid-weather",
  });
  assert.deepEqual(parseWeatherArgument("255"), {
    accepted: false,
    reason: "invalid-weather",
  });
  assert.deepEqual(parseWeatherArgument("not real weather"), {
    accepted: false,
    reason: "unknown-weather",
  });
  assert.equal(weatherName(2), "night");
  assert.equal(weatherName(DEFAULT_WEATHER_ID), "clear");
  assert.equal(weatherName(255), "clear");
});

test("placing and punching weather machines activates exactly one machine at a time", () => {
  const world = LocalWorld.create("WEATHER");
  const sunny = world.tileAt(5, 4);
  const night = world.tileAt(6, 4);
  const sunnyIndex = world.tiles.indexOf(sunny);
  const nightIndex = world.tiles.indexOf(night);

  assert.equal(
    applyBasicTileAction(sunny, { id: 932, type: 17 }, { world }).reason,
    "weather-machine",
  );
  assert.equal(
    applyBasicTileAction(night, { id: 934, type: 17 }, { world }).reason,
    "weather-machine",
  );
  assert.equal(sunny.extra, undefined);
  assert.equal(night.extra, undefined);

  assert.deepEqual(toggleWeatherMachine(world, 5, 4), {
    handled: true,
    changed: true,
    reason: "weather-enabled",
    weatherID: 0,
    changedTileIndices: [sunnyIndex],
  });
  assert.equal(world.weatherID, 0);
  assert.equal(world.weatherSourceIndex, sunnyIndex);
  assert.equal(sunny.flags & TILE_FLAG_IS_ON, TILE_FLAG_IS_ON);
  assert.equal(night.flags & TILE_FLAG_IS_ON, 0);

  assert.deepEqual(toggleWeatherMachine(world, 6, 4), {
    handled: true,
    changed: true,
    reason: "weather-enabled",
    weatherID: 2,
    changedTileIndices: [sunnyIndex, nightIndex],
  });
  assert.equal(world.weatherID, 2);
  assert.equal(world.weatherSourceIndex, nightIndex);
  assert.equal(sunny.flags & TILE_FLAG_IS_ON, 0);
  assert.equal(night.flags & TILE_FLAG_IS_ON, TILE_FLAG_IS_ON);

  assert.deepEqual(toggleWeatherMachine(world, 6, 4), {
    handled: true,
    changed: true,
    reason: "weather-disabled",
    weatherID: DEFAULT_WEATHER_ID,
    changedTileIndices: [nightIndex],
  });
  assert.equal(world.weatherID, DEFAULT_WEATHER_ID);
  assert.equal(world.weatherSourceIndex, null);
  assert.equal(night.flags & TILE_FLAG_IS_ON, 0);
});

test("breaking the active weather machine restores default weather atomically", () => {
  const world = LocalWorld.create("WEATHERBREAK");
  const machine = world.tileAt(4, 4);
  const machineIndex = world.tiles.indexOf(machine);
  applyBasicTileAction(machine, { id: 934, type: 17 }, { world });
  toggleWeatherMachine(world, 4, 4);

  const result = applyBasicTileAction(
    machine,
    { id: 18, name: "Fist", type: 0 },
    { world },
  );
  assert.equal(result.reason, "fist");
  assert.equal(result.changed, true);
  assert.ok(result.affectedTileIndices.includes(machineIndex));
  assert.deepEqual(machine, { fg: 0, bg: 0, parent: 0, flags: 0 });
  assert.equal(world.weatherID, DEFAULT_WEATHER_ID);
  assert.equal(world.weatherSourceIndex, null);
});

test("direct weather changes clear the prior machine source and visible on flag", () => {
  const world = LocalWorld.create("WEATHERDIRECT");
  const machine = world.tileAt(4, 4);
  const machineIndex = world.tiles.indexOf(machine);
  applyBasicTileAction(machine, { id: 934, type: 17 }, { world });
  toggleWeatherMachine(world, 4, 4);

  assert.deepEqual(setWorldWeather(world, 11), {
    changed: true,
    weatherID: 11,
    sourceIndex: null,
    changedTileIndices: [machineIndex],
  });
  assert.equal(world.weatherID, 11);
  assert.equal(world.weatherSourceIndex, null);
  assert.equal(machine.flags & TILE_FLAG_IS_ON, 0);
});

test("replacing an active machine with the same item disables its old weather", () => {
  const world = LocalWorld.create("WEATHERSAME");
  const machine = world.tileAt(4, 4);
  applyBasicTileAction(machine, { id: 934, type: 17 }, { world });
  toggleWeatherMachine(world, 4, 4);

  const replaced = applyBasicTileAction(
    machine,
    { id: 934, type: 17 },
    { world },
  );
  assert.equal(replaced.changed, true);
  assert.equal(world.weatherID, DEFAULT_WEATHER_ID);
  assert.equal(world.weatherSourceIndex, null);
  assert.equal(machine.flags & TILE_FLAG_IS_ON, 0);
});

test("basic world sanitization reports weather-only repairs for persistence", () => {
  const world = LocalWorld.create("WEATHERREPAIR");
  const machine = world.tileAt(4, 4);
  const itemLookup = {
    byID: new Map([
      [0, { id: 0, type: 17 }],
      [2, { id: 2, type: 17 }],
      [8, { id: 8, type: 15 }],
      [14, { id: 14, type: 18 }],
      [934, { id: 934, type: 41 }],
    ]),
  };
  applyBasicTileAction(machine, { id: 934, type: 41 }, { world });
  machine.flags = TILE_FLAG_IS_ON;
  world.weatherID = 11;
  world.weatherSourceIndex = null;

  assert.equal(sanitizeBasicWorld(world, itemLookup), 1);
  assert.equal(machine.flags & TILE_FLAG_IS_ON, 0);
});

test("weather activation and source tile survive a real schema-4 store reload", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-offline-weather-test-"));
  try {
    const firstStore = new LocalSandboxStore(directory);
    const world = firstStore.loadWorld("FORECAST");
    const machine = world.tileAt(7, 4);
    const machineIndex = world.tiles.indexOf(machine);
    applyBasicTileAction(machine, { id: 934, type: 17 }, { world });
    toggleWeatherMachine(world, 7, 4);
    firstStore.saveWorld(world);

    const secondStore = new LocalSandboxStore(directory);
    const restored = secondStore.loadWorld("FORECAST");
    assert.equal(restored.weatherID, 2);
    assert.equal(restored.weatherSourceIndex, machineIndex);
    assert.equal(restored.tiles[machineIndex].fg, 934);
    assert.equal(
      restored.tiles[machineIndex].flags & TILE_FLAG_IS_ON,
      TILE_FLAG_IS_ON,
    );
    const wire = restored.serializeTile(7, 4);
    assert.equal(wire.length, 8);
    assert.equal(wire.readUInt16LE(6) & TILE_FLAG_IS_ON, TILE_FLAG_IS_ON);

    const persisted = JSON.parse(
      readFileSync(join(directory, "worlds/FORECAST.json"), "utf8"),
    );
    assert.equal(persisted.schema, 4);
    assert.equal(persisted.weatherID, 2);
    assert.equal(persisted.weatherSourceIndex, machineIndex);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("weather sanitization derives active weather from its source and clears stray on flags", () => {
  const world = LocalWorld.create("WEATHERSANITIZE");
  const first = world.tileAt(3, 3);
  const second = world.tileAt(4, 3);
  const firstIndex = world.tiles.indexOf(first);
  Object.assign(first, { fg: 932, flags: TILE_FLAG_IS_ON });
  Object.assign(second, { fg: 934, flags: TILE_FLAG_IS_ON });
  world.weatherID = 255;
  world.weatherSourceIndex = firstIndex;

  assert.equal(sanitizeWorldWeather(world), true);
  assert.equal(world.weatherID, 0);
  assert.equal(world.weatherSourceIndex, firstIndex);
  assert.equal(first.flags & TILE_FLAG_IS_ON, TILE_FLAG_IS_ON);
  assert.equal(second.flags & TILE_FLAG_IS_ON, 0);
});
