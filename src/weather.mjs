import { TILE_FLAG_IS_ON } from "./tile-extra.mjs";

export const DEFAULT_WEATHER_ID = 0;

// Fixed weather IDs cross-checked against the pinned Gurotopia table, with
// Sunny corrected to the original client's SUNNY enum (4).
// Some mapped machines carry configurable TileExtra records; their values
// are preserved, but their controller dialogs remain unimplemented. Infinity
// and other controllers without a fixed mapping are excluded here.
export const WEATHER_MACHINE_WEATHER_BY_ITEM_ID = new Map([
  [932, 4],
  [934, 2],
  [946, 3],
  [984, 5],
  [1210, 8],
  [1490, 10],
  [1364, 11],
  [1750, 15],
  [2046, 17],
  [2284, 18],
  [2744, 19],
  [3252, 20],
  [3446, 21],
  [3534, 22],
  [3694, 23],
  [3832, 29],
  [4242, 30],
  [4486, 31],
  [4776, 32],
  [4892, 33],
  [5000, 34],
  [5112, 35],
  [5654, 36],
  [5716, 37],
  [6854, 42],
  [7644, 44],
  [8836, 47],
  [8896, 48],
  [10286, 51],
  [11880, 59],
  [12054, 60],
  [12056, 61],
  [12408, 62],
  [12844, 64],
  [13004, 65],
  [13070, 66],
  [13640, 69],
  [13690, 70],
  [14032, 71],
  [14094, 72],
  [14598, 76],
  [14802, 77],
  [15150, 79],
  [15240, 80],
]);

export const WEATHER_NAMES = new Map([
  [0, "clear"],
  [2, "night"],
  [3, "arid"],
  [4, "sunny"],
  [5, "rainy city"],
  [8, "spooky"],
  [10, "nothingness"],
  [11, "snowy"],
  [15, "warp speed"],
  [17, "comet"],
  [18, "party"],
  [19, "pineapples"],
  [20, "snowy night"],
  [21, "spring"],
  [22, "howling sky"],
  [23, "heatwave"],
  [29, "stuff"],
  [30, "pagoda"],
  [31, "apocalypse"],
  [32, "jungle"],
  [33, "balloon warz"],
  [34, "background"],
  [35, "autumn"],
  [36, "valentine's"],
  [37, "st. paddy's day"],
  [42, "digital rain"],
  [44, "frozen cliffs"],
  [47, "stargazing"],
  [48, "meteor shower"],
  [51, "celebrity hills"],
  [59, "plaza"],
  [60, "nebula"],
  [61, "protostar landing"],
  [62, "dark mountains"],
  [64, "mt. growmore"],
  [65, "crack in reality"],
  [66, "nian's mountains"],
  [69, "realm of spirits"],
  [70, "black hole"],
  [71, "rainin' gems"],
  [72, "holiday haven"],
  [76, "atlantis"],
  [77, "petal purrfect haven"],
  [79, "dragon's keep"],
  [80, "emerald city"],
]);

const WEATHER_ID_BY_NAME = new Map(
  [...WEATHER_NAMES].flatMap(([id, name]) => {
    const normalized = normalizeWeatherName(name);
    return [
      [normalized, id],
      [normalized.replaceAll(" ", ""), id],
    ];
  }),
);

function normalizeWeatherName(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Storage-only migration of the lab's former IDs. The original client names
// 0 DEFAULT, 4 SUNNY and 41 MASCOT. The lab formerly used 41 for clear and 0
// for active Sunny machines; migrate those precise cases before validation.
export function migrateLegacyWeatherID(weatherID, sourceIndex, tiles) {
  if (weatherID === 41) return DEFAULT_WEATHER_ID;
  if (weatherID === 0 && Number.isInteger(sourceIndex) && sourceIndex >= 0 &&
      Array.isArray(tiles) && sourceIndex < tiles.length && tiles[sourceIndex]?.fg === 932) return 4;
  return weatherID;
}

export function normalizeWeatherID(value, fallback = DEFAULT_WEATHER_ID) {
  return Number.isInteger(value) && WEATHER_NAMES.has(value)
    ? value
    : fallback;
}

export function weatherName(weatherID) {
  const id = normalizeWeatherID(weatherID);
  return WEATHER_NAMES.get(id) ?? `weather ${id}`;
}

export function parseWeatherArgument(argument) {
  const source = String(argument ?? "").trim();
  if (source === "") return { accepted: false, reason: "missing-weather" };
  if (/^\d{1,3}$/.test(source)) {
    // Preserve the old /weather 41 clear shortcut without emitting Mascot.
    const parsedID = Number.parseInt(source, 10);
    const weatherID = parsedID === 41 ? DEFAULT_WEATHER_ID : parsedID;
    return WEATHER_NAMES.has(weatherID)
      ? { accepted: true, weatherID }
      : { accepted: false, reason: "invalid-weather" };
  }
  const key = normalizeWeatherName(source);
  if (key === "reset" || key === "default") {
    return { accepted: true, weatherID: DEFAULT_WEATHER_ID };
  }
  const weatherID = WEATHER_ID_BY_NAME.get(key) ??
    WEATHER_ID_BY_NAME.get(key.replaceAll(" ", ""));
  return weatherID === undefined
    ? { accepted: false, reason: "unknown-weather" }
    : { accepted: true, weatherID };
}

export function isWeatherMachineItem(item) {
  return Boolean(item && WEATHER_MACHINE_WEATHER_BY_ITEM_ID.has(item.id));
}

export function weatherIDForMachine(itemID) {
  return WEATHER_MACHINE_WEATHER_BY_ITEM_ID.get(itemID) ?? null;
}

export function setWorldWeather(world, weatherID, { sourceIndex = null } = {}) {
  if (!world) {
    return {
      changed: false,
      weatherID: DEFAULT_WEATHER_ID,
      sourceIndex: null,
      changedTileIndices: [],
    };
  }
  const next = normalizeWeatherID(weatherID);
  const normalizedSource = Number.isInteger(sourceIndex) &&
      sourceIndex >= 0 && sourceIndex < world.tiles.length &&
      WEATHER_MACHINE_WEATHER_BY_ITEM_ID.has(world.tiles[sourceIndex]?.fg)
    ? sourceIndex
    : null;
  const changedTileIndices = [];
  for (let index = 0; index < world.tiles.length; index += 1) {
    const tile = world.tiles[index];
    if (!WEATHER_MACHINE_WEATHER_BY_ITEM_ID.has(tile.fg)) continue;
    const flags = index === normalizedSource
      ? tile.flags | TILE_FLAG_IS_ON
      : tile.flags & ~TILE_FLAG_IS_ON;
    if (flags !== tile.flags) {
      tile.flags = flags;
      changedTileIndices.push(index);
    }
  }
  const changed =
    world.weatherID !== next ||
    world.weatherSourceIndex !== normalizedSource ||
    changedTileIndices.length > 0;
  world.weatherID = next;
  world.weatherSourceIndex = normalizedSource;
  return {
    changed,
    weatherID: next,
    sourceIndex: normalizedSource,
    changedTileIndices,
  };
}

export function toggleWeatherMachine(world, x, y) {
  const tile = world?.tileAt?.(x, y);
  const weatherID = weatherIDForMachine(tile?.fg);
  if (!tile || weatherID === null) {
    return { handled: false, changed: false, reason: "not-weather-machine" };
  }
  const index = x + y * world.width;
  // Compare the world's current weather, including another machine of the
  // same kind or a direct weather command. It is a weather toggle, not merely
  // a source-selection switch.
  const wasActive = world.weatherID === weatherID;
  const weather = setWorldWeather(
    world,
    wasActive ? DEFAULT_WEATHER_ID : weatherID,
    { sourceIndex: wasActive ? null : index },
  );
  return {
    handled: true,
    changed: true,
    reason: wasActive ? "weather-disabled" : "weather-enabled",
    weatherID: world.weatherID,
    changedTileIndices: weather.changedTileIndices,
  };
}

export function clearWeatherSourceForTile(world, tile) {
  if (!world || !tile) return { changed: false, changedTileIndices: [] };
  const index = world.tiles.indexOf(tile);
  if (index === -1 || world.weatherSourceIndex !== index) {
    return { changed: false, changedTileIndices: [] };
  }
  const weather = setWorldWeather(world, DEFAULT_WEATHER_ID);
  return {
    changed: weather.changed,
    changedTileIndices: weather.changedTileIndices,
  };
}

export function sanitizeWorldWeather(world) {
  if (!world) return false;
  const previousID = world.weatherID;
  const previousSource = world.weatherSourceIndex;
  world.weatherID = normalizeWeatherID(world.weatherID);
  if (
    !Number.isInteger(world.weatherSourceIndex) ||
    world.weatherSourceIndex < 0 ||
    world.weatherSourceIndex >= world.tiles.length ||
    !WEATHER_MACHINE_WEATHER_BY_ITEM_ID.has(
      world.tiles[world.weatherSourceIndex]?.fg,
    )
  ) {
    world.weatherSourceIndex = null;
  }
  for (let index = 0; index < world.tiles.length; index += 1) {
    const tile = world.tiles[index];
    if (!WEATHER_MACHINE_WEATHER_BY_ITEM_ID.has(tile.fg)) continue;
    tile.flags = index === world.weatherSourceIndex
      ? tile.flags | TILE_FLAG_IS_ON
      : tile.flags & ~TILE_FLAG_IS_ON;
  }
  if (world.weatherSourceIndex !== null) {
    world.weatherID = weatherIDForMachine(world.tiles[world.weatherSourceIndex].fg);
  }
  return previousID !== world.weatherID || previousSource !== world.weatherSourceIndex;
}

export function weatherListLines(maximumLineLength = 220) {
  const entries = [...WEATHER_NAMES]
    .sort((left, right) => left[1].localeCompare(right[1]))
    .map(([id, name]) => `${name} (${id})`);
  const lines = [];
  let current = "";
  for (const entry of entries) {
    const candidate = current ? `${current}, ${entry}` : entry;
    if (candidate.length > maximumLineLength && current) {
      lines.push(current);
      current = entry;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}
