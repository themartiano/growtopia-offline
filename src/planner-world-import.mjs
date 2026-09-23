import { LocalWorld, normalizeWorldName } from "./local-sandbox.mjs";
import { applyBasicTileAction } from "./sandbox-protocol.mjs";
import { LOCK_ITEM_IDS, createWorldLockExtra } from "./tile-extra.mjs";
import { TILE_FLAG_GLUED } from "./tile-finishes.mjs";
import { TILE_FLAG_IS_WET } from "./tile-water.mjs";
import { isFlippableItem } from "./placement-facing.mjs";
import { PRESET_IMPORT_OWNER_USER_ID } from "./preset-worlds.mjs";

const PAINT = Object.freeze({ R: 0x2000, Y: 0x6000, G: 0x4000, A: 0xc000, B: 0x8000, P: 0xa000, C: 0xe000, V: 0 });
const WEATHER = Object.freeze({ sunny: 4, night: 2, warp: 15, party: 18 });
// Only used if ordinary placement rejects the original item. Keeping source
// IDs in the report makes these substitutions reversible as support expands.
export const PLANNER_SUBSTITUTIONS = new Map([
  [542, 260], // Pot O' Gold -> Golden Block
  [726, 778], // Acid -> Toxic Waste
  [2302, 20], // Crime In Progress -> Sign
  [976, 598], // Sungate -> Dragon Gate
  [1226, 714], [4712, 714], // Evil Eye / Gorilla -> Olmec Head
  [3258, 324], // Steam Gear -> High Tech Block
  [3818, 3528], // Portrait -> Painting Easel
  [1240, 1448], [1436, 1448], // Heart Monitor / Camera -> Television
  [952, 398], [912, 398], // Oven / Laboratory -> Stove
  [3798, 224], // VIP Entrance -> House Entrance
  [1042, 20], // Western Banner -> Sign
  [3808, 430], [3806, 428], // Challenge flags -> race flags
  [3804, 1482], // Challenge Timer -> Wall Clock
  [948, 20], // Scoreboard
  [3316, 22], [4344, 714], // Silkworm -> Daisy; Howler -> Olmec Head
]);

/** Parse data only; never execute planner scripts or expressions. */
export function parsePlannerWorld(source) {
  if (typeof source !== "string" || Buffer.byteLength(source) > 4_000_000) throw new Error("Invalid planner file size");
  const match = /^%cernworldplanner;\nweather=([^\n]+)\nfg=([\s\S]*?)\nbg=([\s\S]*?)\nwater=([\s\S]*?)\nglue=([\s\S]*?)\n?$/.exec(source.replaceAll("\r\n", "\n"));
  if (!match) throw new Error("Invalid Cernodile planner file");
  const layers = Object.fromEntries(["fg", "bg", "water", "glue"].map((key, i) => [key, match[i + 2].split("\n").map(row => row.split(","))]));
  const height = layers.fg.length, width = layers.fg[0].length;
  if (width < 10 || width > 200 || height < 10 || height > 100) throw new Error("Invalid planner dimensions");
  for (const [key, rows] of Object.entries(layers)) {
    if (rows.length !== height || rows.some(row => row.length !== width)) throw new Error(`Ragged planner layer: ${key}`);
    if (rows.some(row => row.some(cell => cell.length > 256 || /[\x00-\x1f]/.test(cell)))) throw new Error(`Invalid planner cell: ${key}`);
  }
  for (const [key, allowed] of [["water", "Water"], ["glue", "Block Glue"]]) {
    if (layers[key].some(row => row.some(cell => cell !== "" && cell !== allowed))) throw new Error(`Invalid ${key} overlay`);
  }
  return { width, height, weather: match[1], layers };
}

function decodeCell(cell) {
  const paint = /^P([PRYGABCV])_/.exec(cell);
  const flipped = cell.endsWith("_FL");
  return { name: cell.slice(paint ? 3 : 0, flipped ? -3 : undefined).replaceAll(";", ","), paint: paint ? PAINT[paint[1]] : 0, flipped };
}

export function convertPlannerWorld(source, { name, itemLookup, ownerUserID = PRESET_IMPORT_OWNER_USER_ID } = {}) {
  if (!normalizeWorldName(String(name ?? ""))) throw new Error("Invalid destination world name");
  if (!itemLookup?.byID || !Number.isSafeInteger(ownerUserID) || ownerUserID < 1 || ownerUserID > 0x7fffffff) throw new Error("Invalid import catalogue or owner");
  const parsed = parsePlannerWorld(source);
  const byName = new Map();
  for (const item of itemLookup.byID.values()) {
    const key = item.name.toLowerCase();
    if (byName.has(key)) byName.set(key, null); else byName.set(key, item);
  }
  const report = { name: normalizeWorldName(name), width: parsed.width, height: parsed.height, sourceWeather: parsed.weather, substitutions: [], finishConflicts: [], unsupportedFacing: [], weatherFallback: null,
    defaults: `Planner files omit sign text, door links, display contents, lock ownership, switch state and event logic. These use local defaults; locks are private and ${ownerUserID === PRESET_IMPORT_OWNER_USER_ID ? "remain unclaimed until a player claims the imported World Lock" : `belong to selected local user ${ownerUserID}`}. Heart Monitors use the import owner ID.` };
  let weatherID = WEATHER[parsed.weather];
  if (parsed.weather === "undersea") {
    weatherID = 0;
    report.weatherFallback = "Undersea Blast is not supported by the local weather allowlist; using clear.";
  } else if (weatherID === undefined) throw new Error(`Unsupported planner weather: ${parsed.weather}`);
  const prototypes = new Map();
  function prototype(item) {
    if (prototypes.has(item.id)) return prototypes.get(item.id);
    const probe = LocalWorld.create("IMPORTPROBE", 10, 10, { itemLookup });
    const tile = probe.tileAt(1, 1);
    let supported;
    if (LOCK_ITEM_IDS.has(item.id)) {
      Object.assign(tile, { fg: item.id, extra: createWorldLockExtra({ ownerUserID }), flags: 0 });
      supported = true;
    } else supported = applyBasicTileAction(tile, item, { world: probe, playerUserID: ownerUserID }).supported;
    const value = supported && (tile.fg === item.id || tile.bg === item.id) ? tile : null;
    prototypes.set(item.id, value);
    return value;
  }
  const tiles = [];
  for (let y = 0; y < parsed.height; y++) for (let x = 0; x < parsed.width; x++) {
    const tile = { fg: 0, bg: 0, parent: 0, flags: 0 }, finishes = {};
    for (const layer of ["bg", "fg"]) {
      const cell = parsed.layers[layer][y][x];
      if (!cell) continue;
      const decoded = decodeCell(cell);
      const original = byName.get(decoded.name.toLowerCase());
      if (!original) throw new Error(`Unknown or ambiguous item '${decoded.name}' at ${x},${y}`);
      let item = original, template = prototype(item);
      if (!template) {
        item = itemLookup.byID.get(PLANNER_SUBSTITUTIONS.get(original.id));
        template = item && prototype(item);
        if (!template) throw new Error(`No safe placement for ${original.name} at ${x},${y}`);
        report.substitutions.push({ x, y, layer, originalID: original.id, original: original.name, replacementID: item.id, replacement: item.name });
      }
      if (template[layer] !== item.id) throw new Error(`Wrong layer for ${original.name} at ${x},${y}`);
      tile[layer] = item.id;
      if (layer === "fg") {
        tile.flags |= template.flags;
        if (template.extra) tile.extra = structuredClone(template.extra);
      }
      finishes[layer] = { paint: decoded.paint, flipped: decoded.flipped && isFlippableItem(item) };
      if (decoded.flipped && !isFlippableItem(item)) report.unsupportedFacing.push({ x, y, layer, item: item.name });
    }
    // The native protocol has one set of paint/facing flags per tile, whereas
    // the planner can paint/flip each layer independently. Foreground wins.
    if (finishes.fg && finishes.bg && JSON.stringify(finishes.fg) !== JSON.stringify(finishes.bg)) report.finishConflicts.push({ x, y, ...finishes, selected: "fg" });
    const finish = finishes.fg ?? finishes.bg;
    if (finish) tile.flags |= finish.paint | (finish.flipped ? 0x20 : 0);
    if (parsed.layers.water[y][x]) tile.flags |= TILE_FLAG_IS_WET;
    if (parsed.layers.glue[y][x]) tile.flags |= TILE_FLAG_GLUED;
    tiles.push(tile);
  }
  if (tiles.filter(tile => tile.fg === 6).length !== 1) throw new Error("Imported world must have exactly one Main Door");
  const world = new LocalWorld(name, parsed.width, parsed.height, tiles, { itemLookup, weatherID });
  world.presetClaimed = ownerUserID !== PRESET_IMPORT_OWNER_USER_ID;
  const restored = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  const nowMs = Date.now();
  for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
    if (!world.serializeTile(x, y, { nowMs }).equals(restored.serializeTile(x, y, { nowMs }))) throw new Error(`Import persistence mismatch at ${x},${y}`);
  }
  world.serialize();
  return { world, report };
}
