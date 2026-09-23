import { validateGameRecovery, gameRecoveryForTransition, recoverGameWorldJSON } from './game-recovery.mjs';
import { projectHeartMonitorTile } from './heart-monitor-extra.mjs';
import { MAX_LOCAL_USER_ID } from "./local-identities.mjs";
import { migrateLegacyPresetOwnership } from "./preset-worlds.mjs";
import { isCheckpointItem } from "./mechanical-tiles.mjs";
import {
  closeSync,
  existsSync,
  fchmodSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { isFireCount } from "./firefighting-progress.mjs";
import { validatePlayerXP } from "./player-xp.mjs";
import { createTitlePreferences, isExactTitlePreferences } from "./player-titles.mjs";
import { isGemBalance } from "./gems.mjs";
import { createLocalEventState, isExactLocalEventState, localEventStateFromJSON } from "./local-events.mjs";
import { temporaryEffectsFromJSON, temporaryEffectsToJSON } from "./temporary-effects.mjs";
import {
  createDoorExtra,
  MAIN_DOOR_ITEM_ID,
  normalizeTileExtra,
  serializeTileExtra,
  TILE_FLAG_HAS_EXTRA_DATA,
  TILE_FLAG_HAS_PARENT,
  TILE_FLAG_IS_SEEDLING,
  TILE_FLAG_WILL_SPAWN_SEEDS_TOO,
  tileExtraStructuralFlags,
} from "./tile-extra.mjs";
import { BEDROCK_ITEM_ID } from "./strong-tiles.mjs";
import { createClothingSlots } from "./wearable-effects.mjs";
import { createCreativeControls } from "./creative-controls.mjs";
import {
  createLocalProfile,
  isExactLocalProfile,
} from "./player-profile.mjs";
import { isAreaLockItemID } from "./lock-behavior.mjs";
import { DEFAULT_WEATHER_ID, migrateLegacyWeatherID, normalizeWeatherID } from "./weather.mjs";
import {
  normalizeDroppedObjectState,
  serializeDroppedObjectFooter,
} from "./dropped-objects.mjs";
import { normalizeFavoriteItemIDs } from "./inventory-favorites.mjs";
import {
  createPermanentTransmutationMap,
  normalizePermanentTransmutationLinks,
} from "./transmutation.mjs";
import {
  createWardrobePresets,
  isExactWardrobePresets,
} from "./wardrobe-presets.mjs";
import {
  createAnimationPreferences,
  isExactAnimationPreferences,
} from "./animation-preferences.mjs";

const WORLD_FORMAT_VERSION = 27;
const WORLD_SAVE_SCHEMA_VERSION = 4;
const WORLD_AREA_PARENT_SCHEMA_VERSION = 3;
const PLAYER_SAVE_SCHEMA_VERSION = 7;
const WORLD_PLAYER_TRANSACTION_SCHEMA_VERSION = 1;
const WORLD_PLAYER_TRANSACTION_FILENAME = ".pending-world-player.json";
const FAVORITE_ITEMS_FILENAME = "favorite-items.json";
const TRANSMUTATION_LINKS_FILENAME = "transmutations.json";
const WARDROBE_PRESETS_FILENAME = "wardrobe-presets.json";
const ANIMATION_PREFERENCES_FILENAME = "animation-preferences.json";
const DEFAULT_WIDTH = 40;
const DEFAULT_HEIGHT = 24;
const TILE_STRUCTURAL_FLAGS =
  TILE_FLAG_HAS_EXTRA_DATA |
  TILE_FLAG_HAS_PARENT |
  TILE_FLAG_WILL_SPAWN_SEEDS_TOO |
  TILE_FLAG_IS_SEEDLING;

function defaultSpawnForDimensions(width, height) {
  return {
    x: Math.min(2, width - 1),
    y: Math.max(0, Math.floor(height / 2) - 1),
  };
}

export function normalizeWorldName(value) {
  const name = value.trim().toUpperCase();
  if (!/^[A-Z0-9]{1,24}$/.test(name)) return null;
  return name;
}

export function normalizeLocalRespawn(value) {
  const worldName = normalizeWorldName(String(value?.worldName ?? ""));
  const x = value?.x;
  const y = value?.y;
  return worldName && Number.isInteger(x) && Number.isInteger(y) &&
      x >= 0 && x < 200 && y >= 0 && y < 100
    ? { worldName, x, y }
    : null;
}

export class LocalWorld {
  constructor(
    name,
    width,
    height,
    tiles,
    {
      sourceSchema = WORLD_SAVE_SCHEMA_VERSION,
      itemLookup = null,
      weatherID = DEFAULT_WEATHER_ID,
      weatherSourceIndex = null,
      lastDroppedObjectUID = 0,
      droppedObjects = [],
      gameRecovery = null,
      presetClaimed = null,
    } = {},
  ) {
    this.name = normalizeWorldName(name);
    this.width = width;
    this.height = height;
    this.tiles = tiles;
    this.itemLookup = itemLookup;
    this.weatherID = normalizeWeatherID(weatherID);
    this.weatherSourceIndex =
      Number.isInteger(weatherSourceIndex) &&
      weatherSourceIndex >= 0 &&
      weatherSourceIndex < tiles.length
        ? weatherSourceIndex
        : null;
    const persistedDroppedObjectState = sourceSchema >= WORLD_SAVE_SCHEMA_VERSION
      ? { lastDroppedObjectUID, droppedObjects }
      : { lastDroppedObjectUID: 0, droppedObjects: [] };
    const droppedObjectState = normalizeDroppedObjectState(
      persistedDroppedObjectState,
      { itemLookup, width, height },
    );
    this.lastDroppedObjectUID = droppedObjectState.lastDroppedObjectUID;
    this.droppedObjects = droppedObjectState.droppedObjects;
    this.presetClaimed = presetClaimed;
    this.repairedOnLoad = sourceSchema >= WORLD_SAVE_SCHEMA_VERSION &&
      !isDeepStrictEqual(droppedObjectState, persistedDroppedObjectState);
    if (!this.name) throw new Error("Invalid local world name");
    if (
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      width < 10 ||
      height < 10 ||
      width > 200 ||
      height > 100 ||
      !Array.isArray(tiles) ||
      tiles.length !== width * height
    ) {
      throw new Error(`Invalid local world dimensions for ${this.name}`);
    }
    for (const tile of tiles) {
      const persistedFraming = JSON.stringify({
        parent: tile?.parent,
        flags: tile?.flags,
        extra: tile?.extra,
      });
      if (
        !tile ||
        !Number.isInteger(tile.fg) ||
        !Number.isInteger(tile.bg) ||
        tile.fg < 0 ||
        tile.bg < 0 ||
        tile.fg > 32_767 ||
        tile.bg > 32_767
      ) {
        throw new Error(`Invalid tile data in ${this.name}`);
      }
      // Parent/extra flags are wire framing, so derive them during
      // serialization instead of trusting persisted bits. Schema 3 adds
      // validated area-lock parent indices; older saves never had safe parent
      // ownership and continue to migrate with them cleared.
      tile.parent =
        sourceSchema >= WORLD_AREA_PARENT_SCHEMA_VERSION &&
        Number.isInteger(tile.parent) &&
        tile.parent > 0 &&
        tile.parent < tiles.length
          ? tile.parent
          : 0;
      tile.flags =
        (Number.isInteger(tile.flags) ? tile.flags : 0) & ~TILE_STRUCTURAL_FLAGS;
      const extra =
        sourceSchema >= 2
          ? normalizeTileExtra(tile.extra, tile.fg, {
              itemLookup: this.itemLookup,
            })
          : null;
      if (extra) tile.extra = extra;
      else delete tile.extra;
      if (
        persistedFraming !==
        JSON.stringify({
          parent: tile.parent,
          flags: tile.flags,
          extra: tile.extra,
        })
      ) {
        this.repairedOnLoad = true;
      }
    }
    for (let index = 0; index < this.tiles.length; index += 1) {
      const tile = this.tiles[index];
      if (
        tile.parent !== 0 &&
        (tile.parent === index || !isAreaLockItemID(this.tiles[tile.parent]?.fg))
      ) {
        tile.parent = 0;
        this.repairedOnLoad = true;
      }
    }
    this.gameRecovery = gameRecovery === null ? null : validateGameRecovery(gameRecovery, this);
  }

  static create(
    name,
    width = DEFAULT_WIDTH,
    height = DEFAULT_HEIGHT,
    { itemLookup = null } = {},
  ) {
    const normalized = normalizeWorldName(name);
    if (!normalized) throw new Error("Invalid local world name");
    const tiles = [];
    const surfaceY = Math.floor(height / 2);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const underground = y >= surfaceY;
        const fg = y === height - 1 ? BEDROCK_ITEM_ID : underground ? 2 : 0;
        tiles.push({
          fg,
          bg: underground ? 14 : 0,
          parent: 0,
          flags: 0,
        });
      }
    }

    // Match the exact client's local arrival contract: a fresh world has one
    // canonical Main Door at the sandbox's normal spawn, standing on one
    // Bedrock tile. Existing persisted worlds are deliberately not repaired
    // to this shape, because doing so could overwrite a player's build.
    const spawn = defaultSpawnForDimensions(width, height);
    tiles[spawn.y * width + spawn.x] = {
      fg: MAIN_DOOR_ITEM_ID,
      bg: 0,
      parent: 0,
      flags: 0,
      extra: createDoorExtra({ mainDoor: true }),
    };
    tiles[(spawn.y + 1) * width + spawn.x] = {
      fg: BEDROCK_ITEM_ID,
      bg: 14,
      parent: 0,
      flags: 0,
    };
    return new LocalWorld(normalized, width, height, tiles, {
      itemLookup,
      weatherID: DEFAULT_WEATHER_ID,
      lastDroppedObjectUID: 0,
      droppedObjects: [],
    });
  }

  static fromJSON(value, { itemLookup = null } = {}) {
    if (
      !value ||
      ![1, 2, 3, WORLD_SAVE_SCHEMA_VERSION].includes(value.schema)
    ) {
      throw new Error("Unsupported local world save schema");
    }
    if (
      value.schema === WORLD_SAVE_SCHEMA_VERSION &&
      (!Object.hasOwn(value, "lastDroppedObjectUID") ||
        !Object.hasOwn(value, "droppedObjects"))
    ) {
      throw new Error("Schema-4 world is missing dropped-object state");
    }
    if (Object.hasOwn(value, "presetClaimed") && typeof value.presetClaimed !== "boolean") {
      throw new Error("Invalid imported-world ownership state");
    }
    const weatherID = migrateLegacyWeatherID(value.weatherID, value.weatherSourceIndex, value.tiles);
    const world = new LocalWorld(value.name, value.width, value.height, value.tiles, {
      sourceSchema: value.schema,
      itemLookup,
      weatherID,
      weatherSourceIndex: value.weatherSourceIndex,
      lastDroppedObjectUID: value.lastDroppedObjectUID,
      droppedObjects: value.droppedObjects,
      gameRecovery: Object.hasOwn(value, "gameRecovery") ? validateGameRecovery(value.gameRecovery, value) : null,
      presetClaimed: value.presetClaimed ?? null,
    });
    if (weatherID !== value.weatherID) world.repairedOnLoad = true;
    return world;
  }

  get surfaceY() {
    return Math.floor(this.height / 2);
  }

  defaultSpawn() {
    return defaultSpawnForDimensions(this.width, this.height);
  }

  tileAt(x, y) {
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x >= this.width ||
      y >= this.height
    ) {
      return null;
    }
    return this.tiles[y * this.width + x];
  }

  serializeTile(x, y, { nowMs = Date.now(), heartMonitorPresence } = {}) {
    const tile = projectHeartMonitorTile(this.tileAt(x, y), heartMonitorPresence);
    if (!tile) return null;
    const extra =
      serializeTileExtra(tile.extra, tile.fg, {
        nowMs,
        itemLookup: this.itemLookup,
      }) ?? Buffer.alloc(0);
    const hasParent = tile.parent !== 0;
    const flags =
      (tile.flags & ~TILE_STRUCTURAL_FLAGS) |
      (extra.length > 0
        ? tileExtraStructuralFlags(tile.extra, tile.fg, {
            itemLookup: this.itemLookup,
          })
        : 0) |
      (hasParent ? TILE_FLAG_HAS_PARENT : 0);
    const data = Buffer.alloc(8 + (hasParent ? 2 : 0));
    data.writeUInt16LE(tile.fg, 0);
    data.writeUInt16LE(tile.bg, 2);
    data.writeUInt16LE(tile.parent, 4);
    data.writeUInt16LE(flags, 6);
    if (hasParent) data.writeUInt16LE(tile.parent, 8);
    return extra.length > 0 ? Buffer.concat([data, extra]) : data;
  }

  serialize({ heartMonitorPresence } = {}) {
    const nowMs = Date.now();
    const name = Buffer.from(this.name, "utf8");
    const header = Buffer.alloc(20 + name.length);
    let offset = 0;
    header.writeUInt16LE(WORLD_FORMAT_VERSION, offset);
    offset += 2;
    header.writeUInt32LE(0, offset); // world flags
    offset += 4;
    header.writeUInt16LE(name.length, offset);
    offset += 2;
    name.copy(header, offset);
    offset += name.length;
    header.writeUInt32LE(this.width, offset);
    offset += 4;
    header.writeUInt32LE(this.height, offset);
    offset += 4;
    header.writeUInt32LE(this.tiles.length, offset);

    const tileData = [];
    for (let index = 0; index < this.tiles.length; index += 1) {
      const x = index % this.width;
      const y = Math.floor(index / this.width);
      tileData.push(this.serializeTile(x, y, { nowMs, heartMonitorPresence }));
    }

    // Five reserved header bytes precede the exact v27 object-list footer.
    // The footer is variable-length but every object record is exactly 16
    // bytes, so it can never disturb the variable tile stream before it.
    const footer = serializeDroppedObjectFooter(
      this.droppedObjects,
      this.lastDroppedObjectUID,
    );
    return Buffer.concat([header, Buffer.alloc(5), ...tileData, footer]);
  }

  toJSON() {
    return {
      schema: WORLD_SAVE_SCHEMA_VERSION,
      name: this.name,
      width: this.width,
      height: this.height,
      weatherID: this.weatherID,
      weatherSourceIndex: this.weatherSourceIndex,
      lastDroppedObjectUID: this.lastDroppedObjectUID,
      droppedObjects: this.droppedObjects,
      tiles: this.tiles,
      ...(this.presetClaimed === null ? {} : { presetClaimed: this.presetClaimed }),
      ...(this.gameRecovery === null ? {} : { gameRecovery: validateGameRecovery(this.gameRecovery, this) }),
    };
  }
}

function syncDirectory(path) {
  let descriptor = null;
  try {
    descriptor = openSync(path, "r");
    fsyncSync(descriptor);
  } catch (error) {
    // Directory fsync is not implemented on every filesystem supported by
    // Node. The file itself is still flushed before rename; ignore only the
    // documented "operation unsupported" family and surface real I/O errors.
    if (!["EINVAL", "ENOTSUP", "EBADF"].includes(error?.code)) throw error;
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}

function atomicWriteJSON(path, value) {
  const serialized = `${JSON.stringify(value)}\n`;
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  let descriptor = null;
  try {
    descriptor = openSync(temporary, "w", 0o600);
    fchmodSync(descriptor, 0o600);
    writeFileSync(descriptor, serialized, { encoding: "utf8" });
    fsyncSync(descriptor);
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
  renameSync(temporary, path);
  syncDirectory(dirname(path));
}

function playerStateToJSON(
  inventory,
  clothing = {},
  controls = {},
  respawn = null,
  profile = {},
  gems = 0,
  firesExtinguished = 0,
  progression = null,
) {
  if (!isGemBalance(gems)) throw new Error("Invalid local gem balance");
  if (!isFireCount(firesExtinguished)) throw new Error("Invalid local fire count");
  if (progression !== null && validatePlayerXP(progression).level !== createLocalProfile(profile).level) {
    throw new Error("Player XP level does not match profile");
  }
  if (!(inventory instanceof Map)) {
    throw new Error("Local player inventory must be a Map");
  }
  const entries = [...inventory];
  if (
    entries.some(
      (entry) =>
        !Array.isArray(entry) ||
        entry.length !== 2 ||
        !Number.isInteger(entry[0]) ||
        entry[0] < 1 ||
        entry[0] > 0xffff ||
        !Number.isSafeInteger(entry[1]) ||
        entry[1] <= 0,
    )
  ) {
    throw new Error("Invalid local player inventory entry");
  }
  return {
    schema: PLAYER_SAVE_SCHEMA_VERSION,
    inventory: entries,
    clothing: createClothingSlots(clothing),
    controls: createCreativeControls(controls),
    respawn: normalizeLocalRespawn(respawn),
    profile: createLocalProfile(profile),
    gems,
    firesExtinguished,
    progression: progression === null ? null : validatePlayerXP(progression),
  };
}

function exactObjectKeys(value, expected) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    isDeepStrictEqual(Object.keys(value).sort(), [...expected].sort()),
  );
}

function cloneJSON(value) {
  return JSON.parse(JSON.stringify(value));
}

function validateWorldPlayerTransaction(value, { itemLookup = null } = {}) {
  if (value?.schema === 4) {
    if (!exactObjectKeys(value, ["schema", "transactionID", "world", "players"])
      || !Array.isArray(value.players) || value.players.length !== 2
      || value.players.some(player => !exactObjectKeys(player, ["userID", "value"]))
      || value.players[0].userID === value.players[1].userID) {
      throw new Error("Invalid pending two-player transaction journal");
    }
    // Reuse the strict single-actor validator, including legacy migrations.
    // Validate BOTH payloads before recovery writes any target.
    const players = value.players.map(player => validateWorldPlayerTransaction({
      schema: 3, transactionID: value.transactionID, world: value.world,
      playerUserID: player.userID, player: player.value,
    }, { itemLookup }));
    return { transactionID: value.transactionID, worldName: players[0].worldName,
      worldValue: players[0].worldValue, players: players.map(player => ({
        playerUserID: player.playerUserID, playerValue: player.playerValue,
      })) };
  }
  const withActor = value?.schema === 3;
  const playerUserID = withActor ? value.playerUserID : 1;
  const withEffects = value?.schema === 2 || (withActor && Object.hasOwn(value, "temporaryEffects"));
  if (
    !exactObjectKeys(value, ["schema", "transactionID", "world", "player", ...(withActor ? ["playerUserID"] : []), ...(withEffects ? ["temporaryEffects"] : [])]) ||
    ![WORLD_PLAYER_TRANSACTION_SCHEMA_VERSION, 2, 3].includes(value.schema) ||
    !Number.isSafeInteger(playerUserID) || playerUserID < 1 || playerUserID > MAX_LOCAL_USER_ID ||
    typeof value.transactionID !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
      value.transactionID,
    ) ||
    !exactObjectKeys(value.world, ["name", "value"])
  ) {
    throw new Error("Invalid pending world/player transaction journal");
  }

  const worldName = typeof value.world.name === "string"
    ? normalizeWorldName(value.world.name)
    : null;
  const worldValue = value.world.value;
  const legacySchema3World = worldValue?.schema === 3;
  if (
    !worldName ||
    worldName !== value.world.name ||
    ![3, WORLD_SAVE_SCHEMA_VERSION].includes(worldValue?.schema) ||
    worldValue?.name !== worldName
  ) {
    throw new Error("Invalid pending transaction world target");
  }
  if (
    legacySchema3World &&
    !exactObjectKeys(worldValue, [
      "schema",
      "name",
      "width",
      "height",
      "weatherID",
      "weatherSourceIndex",
      "tiles",
    ])
  ) {
    throw new Error("Invalid legacy pending transaction world payload");
  }

  // Migrate only the two known legacy weather encodings before canonical
  // validation. Other malformed state must still fail without replaying it.
  const migratedWorldValue = cloneJSON(worldValue);
  migratedWorldValue.weatherID = migrateLegacyWeatherID(worldValue.weatherID, worldValue.weatherSourceIndex, worldValue.tiles);
  let validatedWorld;
  try {
    validatedWorld = LocalWorld.fromJSON(cloneJSON(migratedWorldValue), { itemLookup });
  } catch (error) {
    throw new Error("Invalid pending transaction world payload", {
      cause: error,
    });
  }
  const normalizedWorldValue = validatedWorld.toJSON();
  const comparableWorldValue = legacySchema3World
    ? (() => {
        const legacy = cloneJSON(normalizedWorldValue);
        legacy.schema = 3;
        delete legacy.lastDroppedObjectUID;
        delete legacy.droppedObjects;
        return legacy;
      })()
    : normalizedWorldValue;
  if (
    validatedWorld.repairedOnLoad ||
    !isDeepStrictEqual(comparableWorldValue, migratedWorldValue)
  ) {
    throw new Error("Pending transaction world payload requires repair");
  }

  const legacySchema3Player = value.player?.schema === 3;
  const legacyPlayer = [3, 4, 5, 6].includes(value.player?.schema);
  const playerKeys = legacySchema3Player
    ? ["schema", "inventory", "clothing", "controls", "respawn"]
    : ["schema", "inventory", "clothing", "controls", "respawn", "profile", ...(value.player?.schema >= 5 ? ["gems"] : []), ...(value.player?.schema >= 6 ? ["firesExtinguished"] : []), ...(legacyPlayer ? [] : ["progression"])];
  if (
    !exactObjectKeys(value.player, playerKeys) ||
    ![3, 4, 5, 6, PLAYER_SAVE_SCHEMA_VERSION].includes(value.player.schema) ||
    !Array.isArray(value.player.inventory) ||
    (!legacySchema3Player && !isExactLocalProfile(value.player.profile))
  ) {
    throw new Error("Invalid pending transaction player payload");
  }

  let normalizedPlayerValue;
  try {
    normalizedPlayerValue = playerStateToJSON(
      new Map(value.player.inventory),
      value.player.clothing,
      value.player.controls,
      value.player.respawn,
      legacySchema3Player ? {} : value.player.profile,
      value.player.schema >= 5 ? value.player.gems : 0,
      value.player.schema >= 6 ? value.player.firesExtinguished : 0,
      legacyPlayer ? null : value.player.progression,
    );
  } catch (error) {
    throw new Error("Invalid pending transaction player payload", {
      cause: error,
    });
  }
  const comparablePlayerValue = legacyPlayer
    ? (() => {
        const legacy = cloneJSON(normalizedPlayerValue);
        legacy.schema = value.player.schema;
        delete legacy.progression;
        if (value.player.schema < 6) delete legacy.firesExtinguished;
        if (value.player.schema < 5) delete legacy.gems;
        if (legacySchema3Player) delete legacy.profile;
        return legacy;
      })()
    : normalizedPlayerValue;
  if (!isDeepStrictEqual(comparablePlayerValue, value.player)) {
    throw new Error("Pending transaction player payload requires repair");
  }
  if (legacySchema3Player) {
    normalizedPlayerValue.controls.instantBreak = false;
  }

  // Validate even expired rows without pruning their durable deadlines. A
  // recovered consumable must not get a fresh duration on every restart.
  let temporaryEffectsValue;
  if (withEffects) {
    temporaryEffectsFromJSON(value.temporaryEffects, { nowMs: 0 });
    temporaryEffectsValue = cloneJSON(value.temporaryEffects);
  }

  return {
    transactionID: value.transactionID,
    playerUserID,
    worldName,
    worldValue: normalizedWorldValue,
    playerValue: normalizedPlayerValue,
    ...(withEffects ? { temporaryEffectsValue } : {}),
  };
}

export class LocalSandboxStore {
  constructor(
    baseDirectory = fileURLToPath(new URL("../data", import.meta.url)),
    { itemLookup = null, playerUserID = 1, worlds = new Map() } = {},
  ) {
    if (!Number.isSafeInteger(playerUserID) || playerUserID < 1 || playerUserID > MAX_LOCAL_USER_ID) {
      throw new Error("Invalid local player identity");
    }
    if (!(worlds instanceof Map)) throw new Error("Invalid shared world cache");
    this.baseDirectory = baseDirectory;
    this.playerUserID = playerUserID;
    this.itemLookup = itemLookup;
    this.worlds = worlds;
    mkdirSync(this.playerDirectory(), { recursive: true });
    mkdirSync(join(baseDirectory, "worlds"), { recursive: true });
  }

  playerDirectory(playerUserID = this.playerUserID) {
    if (!Number.isSafeInteger(playerUserID) || playerUserID < 1 || playerUserID > MAX_LOCAL_USER_ID) {
      throw new Error("Invalid local player identity");
    }
    return playerUserID === 1 ? this.baseDirectory : join(this.baseDirectory, "players", String(playerUserID));
  }

  playerPath(filename, playerUserID = this.playerUserID) {
    return join(this.playerDirectory(playerUserID), filename);
  }

  forPlayer(playerUserID) {
    return new LocalSandboxStore(this.baseDirectory, { itemLookup: this.itemLookup, playerUserID, worlds: this.worlds });
  }

  transactionJournalPath() {
    return join(this.baseDirectory, WORLD_PLAYER_TRANSACTION_FILENAME);
  }

  loadLocalEvents() {
    const path = join(this.baseDirectory, "local-events.json");
    if (!existsSync(path)) return createLocalEventState();
    const state = JSON.parse(readFileSync(path, "utf8"));
    return localEventStateFromJSON(state);
  }

  loadTemporaryEffects(options = {}) {
    const path = this.playerPath("temporary-effects.json");
    if (!existsSync(path)) return new Map();
    return temporaryEffectsFromJSON(JSON.parse(readFileSync(path, "utf8")), options);
  }

  saveTemporaryEffects(effects) {
    atomicWriteJSON(this.playerPath("temporary-effects.json"), temporaryEffectsToJSON(effects));
  }

  saveLocalEvents(state) {
    if (!isExactLocalEventState(state)) throw new Error("Invalid local event save");
    atomicWriteJSON(join(this.baseDirectory, "local-events.json"), state);
    return structuredClone(state);
  }

  worldPath(name) {
    const normalized = normalizeWorldName(name);
    if (!normalized) throw new Error("Invalid local world name");
    return join(this.baseDirectory, "worlds", `${normalized}.json`);
  }

  listWorldNames() {
    const names = new Set(this.worlds.keys());
    const worldsDirectory = join(this.baseDirectory, "worlds");
    for (const entry of readdirSync(worldsDirectory, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const match = /^([A-Z0-9]{1,24})\.json$/.exec(entry.name);
      if (match) names.add(match[1]);
    }
    return [...names].sort((left, right) =>
      left < right ? -1 : left > right ? 1 : 0,
    );
  }

  loadWorld(name) {
    const normalized = normalizeWorldName(name);
    if (!normalized) return null;
    const cached = this.worlds.get(normalized);
    if (cached) return cached;

    const path = this.worldPath(normalized);
    const persisted = existsSync(path)
      ? JSON.parse(readFileSync(path, "utf8"))
      : null;
    if (
      persisted &&
      persisted.schema !== WORLD_SAVE_SCHEMA_VERSION &&
      !existsSync(`${path}.pre-schema4.json`)
    ) {
      atomicWriteJSON(`${path}.pre-schema4.json`, persisted);
    }
    if (persisted && migrateLegacyWeatherID(persisted.weatherID, persisted.weatherSourceIndex, persisted.tiles) !== persisted.weatherID &&
        !existsSync(`${path}.pre-weather-ids.json`)) {
      atomicWriteJSON(`${path}.pre-weather-ids.json`, persisted);
    }
    const world = persisted
      ? LocalWorld.fromJSON(persisted, { itemLookup: this.itemLookup })
      : LocalWorld.create(normalized, DEFAULT_WIDTH, DEFAULT_HEIGHT, {
          itemLookup: this.itemLookup,
        });
    const presetOwnershipMigrated = Boolean(persisted && migrateLegacyPresetOwnership(world));
    if (presetOwnershipMigrated) world.repairedOnLoad = true;
    this.worlds.set(normalized, world);
    if (
      !persisted ||
      persisted.schema !== WORLD_SAVE_SCHEMA_VERSION ||
      world.repairedOnLoad
    ) {
      if (presetOwnershipMigrated && !existsSync(`${path}.pre-preset-owner.json`)) {
        atomicWriteJSON(`${path}.pre-preset-owner.json`, persisted);
      }
      this.saveWorld(world);
    }
    return world;
  }

  saveWorld(world) {
    atomicWriteJSON(this.worldPath(world.name), world.toJSON());
    world.repairedOnLoad = false;
    return this.adoptWorldAfterImage(world);
  }

  /**
   * Publish an already-durable world after-image into the shared in-memory
   * identity held by every local peer. This performs no I/O; callers must
   * persist the after-image first.
   */
  adoptWorldAfterImage(world) {
    const cached = this.worlds.get(world.name);
    if (!cached || cached === world) {
      this.worlds.set(world.name, world);
      return world;
    }

    // Keep the cached LocalWorld identity stable: every local peer in this
    // world holds this same object. Publishing a staged after-image by replacing
    // only the Map entry would leave those peers validating packets against the
    // stale tile/object arrays until they reconnect.
    cached.width = world.width;
    cached.height = world.height;
    cached.tiles = world.tiles;
    cached.itemLookup = world.itemLookup;
    cached.weatherID = world.weatherID;
    cached.weatherSourceIndex = world.weatherSourceIndex;
    cached.lastDroppedObjectUID = world.lastDroppedObjectUID;
    cached.droppedObjects = world.droppedObjects;
    cached.gameRecovery = world.gameRecovery;
    cached.repairedOnLoad = false;
    return cached;
  }

  saveGameTransition(transition) {
    const gameRecovery = gameRecoveryForTransition(transition);
    const value = structuredClone(typeof transition.world.toJSON === 'function' ? transition.world.toJSON() : transition.world);
    delete value.gameRecovery;
    if (gameRecovery) value.gameRecovery = gameRecovery;
    const world = LocalWorld.fromJSON(value, { itemLookup: this.itemLookup });
    const saved = this.saveWorld(world);
    return { ...transition, world: saved };
  }

  recoverInterruptedGames() {
    if (this.worlds.size || existsSync(this.transactionJournalPath())) throw new Error('Game recovery requires transaction recovery before loading worlds');
    const plans = [];
    for (const name of this.listWorldNames()) {
      const path = this.worldPath(name);
      if (!existsSync(path)) continue;
      const value = JSON.parse(readFileSync(path, 'utf8'));
      if (!Object.hasOwn(value, 'gameRecovery')) continue;
      // Validate every record before changing any saved world. A malformed
      // record must not turn into permission to overwrite arbitrary tiles.
      const recovered = recoverGameWorldJSON(value);
      LocalWorld.fromJSON(structuredClone(recovered.world), { itemLookup: this.itemLookup });
      plans.push({ name, path, value: recovered.world });
    }
    for (const plan of plans) atomicWriteJSON(plan.path, plan.value);
    return { recoveredWorldNames: plans.map(plan => plan.name) };
  }

  recoverPendingTransaction() {
    const path = this.transactionJournalPath();
    if (!existsSync(path)) return { recovered: false };
    if (this.worlds.size > 0) {
      throw new Error(
        "Pending world/player transaction must be recovered before loading worlds",
      );
    }

    let journal;
    try {
      journal = JSON.parse(readFileSync(path, "utf8"));
    } catch (error) {
      throw new Error("Cannot parse pending world/player transaction journal", {
        cause: error,
      });
    }
    const transaction = validateWorldPlayerTransaction(journal, {
      itemLookup: this.itemLookup,
    });
    atomicWriteJSON(this.worldPath(transaction.worldName), transaction.worldValue);
    for (const player of transaction.players ?? [transaction]) {
      atomicWriteJSON(this.playerPath("player.json", player.playerUserID), player.playerValue);
    }
    if (transaction.temporaryEffectsValue) {
      atomicWriteJSON(this.playerPath("temporary-effects.json", transaction.playerUserID), transaction.temporaryEffectsValue);
    }
    unlinkSync(path);
    syncDirectory(this.baseDirectory);
    return {
      recovered: true,
      transactionID: transaction.transactionID,
      worldName: transaction.worldName,
    };
  }

  recoverCheckpointSelections(playerUserIDs = [1]) {
    if (this.worlds.size || existsSync(this.transactionJournalPath())) {
      throw new Error("Checkpoint recovery requires transaction recovery before loading worlds");
    }
    if (!(this.itemLookup?.byID instanceof Map)) throw new Error("Checkpoint recovery requires an item catalogue");
    const recoveredUserIDs = [];
    const worlds = new Map();
    for (const userID of new Set(playerUserIDs)) {
      const path = this.playerPath("player.json", userID);
      if (!existsSync(path)) continue;
      const store = this.forPlayer(userID);
      const saved = store.loadPlayerState();
      if (!saved.respawn) continue;
      const { worldName, x, y } = saved.respawn;
      if (!worlds.has(worldName)) {
        const path = this.worldPath(worldName);
        worlds.set(worldName, existsSync(path)
          ? LocalWorld.fromJSON(JSON.parse(readFileSync(path, "utf8")), { itemLookup: this.itemLookup }) : null);
      }
      const world = worlds.get(worldName);
      if (isCheckpointItem(this.itemLookup.byID.get(world?.tileAt(x, y)?.fg))) continue;
      store.savePlayerState(saved.inventory, saved.clothing, saved.controls, null,
        saved.profile, saved.gems, saved.firesExtinguished);
      recoveredUserIDs.push(userID);
    }
    return { recoveredUserIDs };
  }

  saveWorldAndPlayersState(world, players) {
    const path = this.transactionJournalPath();
    if (existsSync(path)) throw new Error("Cannot start a two-player transaction while recovery is pending");
    if (!world || typeof world.toJSON !== "function") throw new Error("Invalid local world transaction target");
    if (!Array.isArray(players) || players.length !== 2
      || players.some(player => !Number.isSafeInteger(player?.userID) || player.userID < 1 || player.userID > MAX_LOCAL_USER_ID)
      || players[0].userID === players[1].userID) throw new Error("Invalid two-player transaction participants");
    const journal = {
      schema: 4, transactionID: randomUUID(), world: { name: world.name, value: world.toJSON() },
      players: players.map(player => {
        // Changes may include inventory/equipment only. Keep the participant's
        // other saved fields instead of using the calling store's defaults.
        const saved = this.forPlayer(player.userID).loadPlayerState();
        const state = { ...saved, ...player };
        return { userID: player.userID, value: playerStateToJSON(state.inventory,
          state.clothing, state.controls, state.respawn, state.profile, state.gems, state.firesExtinguished, state.progression) };
      }),
    };
    const transaction = validateWorldPlayerTransaction(cloneJSON(journal), { itemLookup: this.itemLookup });
    atomicWriteJSON(path, journal);
    atomicWriteJSON(this.worldPath(transaction.worldName), transaction.worldValue);
    for (const player of transaction.players) {
      atomicWriteJSON(this.playerPath("player.json", player.playerUserID), player.playerValue);
    }
    unlinkSync(path);
    syncDirectory(this.baseDirectory);
    world.repairedOnLoad = false;
    return { transactionID: transaction.transactionID, worldName: transaction.worldName,
      playerUserIDs: transaction.players.map(player => player.playerUserID), world: this.adoptWorldAfterImage(world) };
  }

  saveWorldAndPlayerState(
    world,
    {
      inventory,
      clothing = this.loadPlayerState().clothing,
      controls = this.loadPlayerState().controls,
      respawn = this.loadPlayerState().respawn,
      profile = this.loadPlayerState().profile,
      gems = this.loadPlayerState().gems,
      firesExtinguished = this.loadPlayerState().firesExtinguished,
      progression = this.loadPlayerState().progression,
      temporaryEffects,
    } = {},
  ) {
    const path = this.transactionJournalPath();
    if (existsSync(path)) {
      throw new Error(
        "Cannot start a world/player transaction while recovery is pending",
      );
    }
    if (!world || typeof world.toJSON !== "function") {
      throw new Error("Invalid local world transaction target");
    }
    const journal = {
      schema: this.playerUserID === 1 ? (temporaryEffects === undefined ? WORLD_PLAYER_TRANSACTION_SCHEMA_VERSION : 2) : 3,
      ...(this.playerUserID === 1 ? {} : { playerUserID: this.playerUserID }),
      transactionID: randomUUID(),
      world: {
        name: world.name,
        value: world.toJSON(),
      },
      player: playerStateToJSON(inventory, clothing, controls, respawn, profile, gems, firesExtinguished, progression),
      ...(temporaryEffects === undefined ? {} : { temporaryEffects: temporaryEffectsToJSON(temporaryEffects) }),
    };
    const transaction = validateWorldPlayerTransaction(cloneJSON(journal), {
      itemLookup: this.itemLookup,
    });

    // The durable after-image journal is published before either target. Any
    // interruption after this point is completed by roll-forward recovery.
    atomicWriteJSON(path, journal);
    atomicWriteJSON(this.worldPath(transaction.worldName), transaction.worldValue);
    atomicWriteJSON(
      this.playerPath("player.json", transaction.playerUserID),
      transaction.playerValue,
    );
    if (transaction.temporaryEffectsValue) {
      atomicWriteJSON(this.playerPath("temporary-effects.json", transaction.playerUserID), transaction.temporaryEffectsValue);
    }
    unlinkSync(path);
    syncDirectory(this.baseDirectory);
    world.repairedOnLoad = false;
    return {
      transactionID: transaction.transactionID,
      worldName: transaction.worldName,
      world: this.adoptWorldAfterImage(world),
    };
  }

  resetWorld(name, { playerState = null } = {}) {
    const normalized = normalizeWorldName(name);
    if (!normalized) throw new Error("Invalid local world name");
    const current = this.loadWorld(normalized);
    const path = this.worldPath(normalized);
    // A confirmed terrain reset remains recoverable without relying on source
    // control or a global Trash operation.
    atomicWriteJSON(`${path}.pre-reset.json`, current.toJSON());
    const world = LocalWorld.create(normalized, DEFAULT_WIDTH, DEFAULT_HEIGHT, {
      itemLookup: this.itemLookup,
    });
    // Retain the shared object only after the reset has been durably written.
    // Connected peers must not keep an old object that can overwrite the reset.
    if (playerState === null) return this.saveWorld(world);
    return this.saveWorldAndPlayerState(world, playerState).world;
  }

  loadPlayerState(defaultEntries = []) {
    const path = this.playerPath("player.json");
    if (!existsSync(path)) {
      return {
        inventory: new Map(defaultEntries),
        clothing: createClothingSlots(),
        controls: createCreativeControls(),
        respawn: null,
        profile: createLocalProfile(),
        gems: 0,
        firesExtinguished: 0,
        progression: null,
      };
    }
    const value = JSON.parse(readFileSync(path, "utf8"));
    if (
      !value ||
      ![1, 2, 3, 4, 5, 6, PLAYER_SAVE_SCHEMA_VERSION].includes(value.schema) ||
      !Array.isArray(value.inventory)
    ) {
      throw new Error("Unsupported local player save schema");
    }
    if (
      value.schema >= 4 &&
      !isExactLocalProfile(value.profile)
    ) {
      throw new Error(`Invalid schema-${value.schema} local player profile`);
    }
    if (value.schema >= 5 && !isGemBalance(value.gems)) {
      throw new Error("Invalid local gem balance");
    }
    if (value.schema >= 6 && !isFireCount(value.firesExtinguished)) {
      throw new Error("Invalid local fire count");
    }
    const progression = value.schema >= 7
      ? (value.progression === null ? null : validatePlayerXP(value.progression)) : null;
    if (progression !== null && progression.level !== value.profile.level) {
      throw new Error("Player XP level does not match profile");
    }
    const backup = `${path}.pre-schema${value.schema < 4 ? 4 : value.schema < 5 ? 5 : value.schema < 6 ? 6 : 7}.json`;
    if (value.schema !== PLAYER_SAVE_SCHEMA_VERSION && !existsSync(backup)) {
      atomicWriteJSON(backup, value);
    }
    const controls = createCreativeControls(
      value.schema >= 3 ? value.controls : {},
    );
    if (value.schema <= 3) controls.instantBreak = false;
    return {
      inventory: new Map(
        value.inventory.filter(
          (entry) =>
            Array.isArray(entry) &&
            Number.isInteger(entry[0]) &&
            Number.isInteger(entry[1]) &&
            entry[1] > 0,
        ),
      ),
      clothing: createClothingSlots(value.schema >= 2 ? value.clothing : {}),
      controls,
      respawn: normalizeLocalRespawn(value.schema >= 3 ? value.respawn : null),
      profile: createLocalProfile(
        value.schema >= 4 ? value.profile : {},
      ),
      gems: value.schema >= 5 ? value.gems : 0,
      firesExtinguished: value.schema >= 6 ? value.firesExtinguished : 0,
      progression,
    };
  }

  loadFavoriteItemIDs() {
    const path = this.playerPath(FAVORITE_ITEMS_FILENAME);
    if (!existsSync(path)) return [];
    const value = JSON.parse(readFileSync(path, "utf8"));
    if (
      !exactObjectKeys(value, ["schema", "itemIDs"]) ||
      value.schema !== 1 ||
      !Array.isArray(value.itemIDs)
    ) {
      throw new Error("Unsupported local favorite-items save schema");
    }
    const itemIDs = normalizeFavoriteItemIDs(value.itemIDs);
    if (!isDeepStrictEqual(itemIDs, value.itemIDs)) {
      throw new Error("Invalid local favorite-items save");
    }
    return itemIDs;
  }

  saveFavoriteItemIDs(source = []) {
    const itemIDs = normalizeFavoriteItemIDs(source);
    atomicWriteJSON(this.playerPath(FAVORITE_ITEMS_FILENAME), {
      schema: 1,
      itemIDs,
    });
    return itemIDs;
  }

  loadWardrobePresets() {
    const path = this.playerPath(WARDROBE_PRESETS_FILENAME);
    if (!existsSync(path)) return createWardrobePresets();
    const value = JSON.parse(readFileSync(path, "utf8"));
    const presets = {
      one: value?.one,
      two: value?.two,
    };
    if (
      !exactObjectKeys(value, ["schema", "one", "two"]) ||
      value.schema !== 1 ||
      !isExactWardrobePresets(presets)
    ) {
      throw new Error("Unsupported local wardrobe-presets save schema");
    }
    return createWardrobePresets(presets);
  }

  saveWardrobePresets(source = {}) {
    if (!isExactWardrobePresets(source)) {
      throw new Error("Invalid local wardrobe preset state");
    }
    const presets = createWardrobePresets(source);
    atomicWriteJSON(this.playerPath(WARDROBE_PRESETS_FILENAME), {
      schema: 1,
      one: presets.one,
      two: presets.two,
    });
    return presets;
  }

  loadAnimationPreferences() {
    const path = this.playerPath(ANIMATION_PREFERENCES_FILENAME);
    if (!existsSync(path)) return createAnimationPreferences();
    const value = JSON.parse(readFileSync(path, "utf8"));
    const preferences = {
      death: value?.death,
      respawn: value?.respawn,
    };
    if (
      !exactObjectKeys(value, ["schema", "death", "respawn"]) ||
      value.schema !== 1 ||
      !isExactAnimationPreferences(preferences)
    ) {
      throw new Error("Unsupported local animation-preferences save schema");
    }
    return createAnimationPreferences(preferences);
  }

  loadTitlePreferences() {
    const path = this.playerPath("title-preferences.json");
    if (!existsSync(path)) return createTitlePreferences();
    const value = JSON.parse(readFileSync(path, "utf8"));
    if (!exactObjectKeys(value, ["schema", "titles"]) || value.schema !== 1 || !isExactTitlePreferences(value.titles)) {
      throw new Error("Unsupported local title-preferences save schema");
    }
    return createTitlePreferences(value.titles);
  }

  saveTitlePreferences(titles) {
    if (!isExactTitlePreferences(titles)) throw new Error("Invalid local title preferences");
    const saved = createTitlePreferences(titles);
    atomicWriteJSON(this.playerPath("title-preferences.json"), { schema: 1, titles: saved });
    return saved;
  }

  saveAnimationPreferences(source = {}) {
    if (!isExactAnimationPreferences(source)) {
      throw new Error("Invalid local animation preference state");
    }
    const preferences = createAnimationPreferences(source);
    atomicWriteJSON(this.playerPath(ANIMATION_PREFERENCES_FILENAME), {
      schema: 1,
      death: preferences.death,
      respawn: preferences.respawn,
    });
    return preferences;
  }

  loadTransmutationLinks() {
    const path = this.playerPath(TRANSMUTATION_LINKS_FILENAME);
    if (!existsSync(path)) return new Map();
    const value = JSON.parse(readFileSync(path, "utf8"));
    if (
      !exactObjectKeys(value, ["schema", "links"]) ||
      value.schema !== 1 ||
      !Array.isArray(value.links)
    ) {
      throw new Error("Unsupported local transmutation-links save schema");
    }
    const links = normalizePermanentTransmutationLinks(value.links, {
      itemLookup: this.itemLookup,
    });
    if (!isDeepStrictEqual(links, value.links)) {
      throw new Error("Invalid local transmutation-links save");
    }
    return new Map(links);
  }

  saveTransmutationLinks(source = []) {
    const links = normalizePermanentTransmutationLinks(source, {
      itemLookup: this.itemLookup,
    });
    atomicWriteJSON(this.playerPath(TRANSMUTATION_LINKS_FILENAME), {
      schema: 1,
      links,
    });
    return createPermanentTransmutationMap(links, {
      itemLookup: this.itemLookup,
    });
  }

  loadInventory(defaultEntries) {
    return this.loadPlayerState(defaultEntries).inventory;
  }

  loadClothing() {
    return this.loadPlayerState([]).clothing;
  }

  loadControls() {
    return this.loadPlayerState([]).controls;
  }

  loadProfile() {
    return this.loadPlayerState([]).profile;
  }

  savePlayerState(
    inventory,
    clothing = this.loadPlayerState().clothing,
    controls = this.loadPlayerState().controls,
    respawn = this.loadPlayerState().respawn,
    profile = this.loadPlayerState().profile,
    gems = this.loadPlayerState().gems,
    firesExtinguished = this.loadPlayerState().firesExtinguished,
    progression = this.loadPlayerState().progression,
  ) {
    atomicWriteJSON(
      this.playerPath("player.json"),
      playerStateToJSON(inventory, clothing, controls, respawn, profile, gems, firesExtinguished, progression),
    );
  }

  saveInventory(inventory) {
    const player = this.loadPlayerState([]);
    this.savePlayerState(
      inventory,
      player.clothing,
      player.controls,
      player.respawn,
      player.profile,
      player.gems,
      player.firesExtinguished,
    );
  }
}
