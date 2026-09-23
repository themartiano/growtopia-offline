import { LocalWorld, normalizeWorldName } from "./local-sandbox.mjs";
import { createDoorExtra, createWorldLockExtra } from "./tile-extra.mjs";
import { worldMusicSettings } from "./world-music.mjs";

export const MUSIC_WORLD_WIDTH = 100;
export const MUSIC_STAFF_HEIGHT = 14;
export const MAX_MUSIC_COLUMNS = 400;
const PITCHES = "BAGFEDCbagfedc";
// File-format IDs are independent of catalogue IDs. No upstream code/assets are bundled.
const IDS = [0, 420, 422, 424, 414, 416, 418, 426, 412, 4634, 4636, 4638, 4640, 4642, 4192, 4632,
  5726, 5728, 5730, 5370, 6030, 6032, 6034, 6808, 6810, 6812, 7218, 7220, 7222, 10528, 10530, 10532, 10828, 10830, 10832];
const TEXT_TYPES = new Map([
  ["P-", 1], ["P#", 2], ["Pb", 3], ["B-", 4], ["B#", 5], ["Bb", 6], ["D-", 7], ["L-", 8],
  ["S-", 9], ["S#", 10], ["Sb", 11], ["r-", 12], ["R-", 13], ["H-", 14],
  ["f-", 16], ["f#", 17], ["fb", 18], ["F-", 19], ["s-", 20], ["s#", 21], ["sb", 22],
  ["V-", 23], ["V#", 24], ["Vb", 25], ["l-", 26], ["l#", 27], ["lb", 28],
  ["E-", 29], ["E#", 30], ["Eb", 31], ["T-", 32], ["T#", 33], ["Tb", 34],
]);
const RACK_TYPES = new Map([
  [1,"P-"],[2,"P#"],[3,"Pb"],[4,"B-"],[5,"B#"],[6,"Bb"],[7,"D-"],
  [9,"S-"],[10,"S#"],[11,"Sb"],[16,"F-"],[17,"F#"],[18,"Fb"],
  [20,"G-"],[21,"G#"],[22,"Gb"],[23,"V-"],[24,"V#"],[25,"Vb"],
  [26,"L-"],[27,"L#"],[28,"Lb"],[29,"E-"],[30,"E#"],[31,"Eb"],
  [32,"T-"],[33,"T#"],[34,"Tb"],
]);

// GMSF is the interchange format for generated arrangements: unlike legacy
// text, it retains independent rack pitches, chords and rack volume.
export function encodeMusicGMSF(song) {
  validateSong(song);
  const header = Buffer.from([71,77,83,70,1,15,song.bpm,0,0,0,14,0]);
  header.writeUInt16LE(song.columns, 8);
  const cells = new Map(song.cells.map(cell => [`${cell.column}:${cell.row}`, cell]));
  const data = [];
  for (let row = 0; row < 14; row++) for (let column = 0; column < song.columns; column++) {
    const cell = cells.get(`${column}:${row}`);
    if (!cell) { data.push(0); continue; }
    const type = IDS.indexOf(cell.itemID);
    if (type < 1) throw new Error(`Unsupported music item ${cell.itemID}`);
    data.push(type);
    if (type !== 15) continue;
    const { notes, volumeRaw } = cell.extra ?? {};
    if (typeof notes !== "string" || notes.length > 15 || notes.length % 3 || !Number.isInteger(volumeRaw) || volumeRaw < 0 || volumeRaw > 100) throw new Error("Invalid rack payload");
    for (let n = 0; n < 5; n++) {
      if (n * 3 >= notes.length) { data.push(0, 0); continue; }
      const token = notes.slice(n * 3, n * 3 + 3);
      const instrument = [...RACK_TYPES].find(([, code]) => code === token[0] + token[2])?.[0];
      const pitch = PITCHES.indexOf(token[1]);
      if (!instrument || pitch < 0) throw new Error("Unsupported rack note");
      data.push(instrument, pitch);
    }
    data.push(volumeRaw);
  }
  const result = Buffer.concat([header, Buffer.from(data)]);
  parseMusicFile(result);
  return result;
}

function validateSong(song) {
  if (!Number.isInteger(song.bpm) || song.bpm < 20 || song.bpm > 200) throw new Error("Music BPM must be an integer from 20 to 200");
  if (!Number.isInteger(song.columns) || song.columns < 1 || song.columns > MAX_MUSIC_COLUMNS) throw new Error("Music must fit in 400 time columns (four 100-column staves)");
  if (!song.cells.length) throw new Error("Music file contains no blocks");
  const used = new Set();
  for (const cell of song.cells) {
    if (!Number.isInteger(cell.row) || cell.row < 0 || cell.row >= 14 || !Number.isInteger(cell.column) || cell.column < 0 || cell.column >= song.columns) throw new Error("Music cell outside song bounds");
    const key = `${cell.column}:${cell.row}`;
    if (used.has(key)) throw new Error(`Music notes collide at column ${cell.column}, row ${cell.row}`);
    used.add(key);
  }
  return song;
}

export function parseMusicFile(source) {
  const bytes = Buffer.isBuffer(source) ? source : Buffer.from(source);
  if (!bytes.length || bytes.length > 4_000_000) throw new Error("Invalid music file size");
  if (bytes.subarray(0, 4).toString() === "GMSF") return parseGMSF(bytes);
  const text = bytes.toString("utf8").replaceAll("\r\n", "\n");
  const lines = text.replace(/\n+$/, "").split("\n");
  if (lines[0] !== "%cernmusicsim;" || !/^bpm=\d{1,3}$/.test(lines[1] ?? "")) throw new Error("Unsupported music file header");
  const cells = [];
  for (const [column, line] of lines.slice(2).entries()) {
    if (line.length > 256) throw new Error("Invalid music column");
    for (const token of line.split(",")) {
      if (!token) continue;
      const row = PITCHES.indexOf(token[1]);
      const type = TEXT_TYPES.get(token[0] + token[2]);
      if (token.length !== 3 || row < 0 || !type) throw new Error(`Unsupported music token at column ${column}`);
      cells.push({ column, row, itemID: IDS[type] });
    }
  }
  return validateSong({ format: "gtmusic", bpm: Number(lines[1].slice(4)), columns: lines.length - 2, cells });
}

function parseGMSF(bytes) {
  if (bytes.length < 12 || bytes[4] !== 1 || bytes[5] !== 15 || bytes[7] !== 0 || bytes[10] !== 14 || bytes[11] !== 0) throw new Error("Unsupported GMSF header/version");
  const columns = bytes.readUInt16LE(8), cells = [];
  if (!columns || columns > MAX_MUSIC_COLUMNS) throw new Error("GMSF must fit in 400 time columns");
  let offset = 12;
  const read = () => { if (offset >= bytes.length) throw new Error("Truncated GMSF data"); return bytes[offset++]; };
  for (let row = 0; row < 14; row++) for (let column = 0; column < columns; column++) {
    const type = read();
    if (type >= IDS.length) throw new Error(`Unsupported GMSF note type ${type}`);
    if (!type) continue;
    const cell = { row, column, itemID: IDS[type] };
    if (type === 15) {
      let notes = "";
      for (let n = 0; n < 5; n++) {
        const instrument = read(), pitch = read();
        if (!instrument) continue;
        const code = RACK_TYPES.get(instrument);
        if (!code || pitch >= 14) throw new Error("Unsupported GMSF rack note");
        notes += code[0] + PITCHES[pitch] + code[1];
      }
      const volumeRaw = read();
      if (volumeRaw > 100) throw new Error("Invalid GMSF rack volume");
      cell.extra = { notes, volumeRaw };
    }
    cells.push(cell);
  }
  // Standard optional metadata trailer: META, byte length, text, FSMG.
  if (offset !== bytes.length) {
    if (bytes.toString("ascii", offset, offset + 4) !== "META" || offset + 9 + bytes[offset + 4] !== bytes.length || bytes.subarray(-4).toString() !== "FSMG") throw new Error("Invalid GMSF trailer");
  }
  return validateSong({ format: "GMSF", bpm: bytes[6], columns, cells });
}

export function musicCellPosition({ column, row }) {
  return { x: column % MUSIC_WORLD_WIDTH, y: Math.floor(column / MUSIC_WORLD_WIDTH) * MUSIC_STAFF_HEIGHT + row };
}

export function convertMusicWorld(source, { name, itemLookup, ownerUserID = 1 } = {}) {
  const normalized = normalizeWorldName(String(name ?? ""));
  if (!normalized || !itemLookup?.byID || !Number.isInteger(ownerUserID) || ownerUserID < 1 || ownerUserID > 0x7fffffff) throw new Error("Invalid music import world, catalogue, or owner");
  const song = parseMusicFile(source);
  const tiles = Array.from({ length: 6000 }, (_, index) => ({ fg: index >= 5700 ? 8 : 0, bg: 0, flags: 0, parent: 0 }));
  // Entrance and owner controls live below all four staves, avoiding music cells.
  Object.assign(tiles[56 * 100 + 2], { fg: 6, extra: createDoorExtra({ mainDoor: true }) });
  Object.assign(tiles[56 * 100 + 4], { fg: 242, extra: createWorldLockExtra({ ownerUserID, accessIDs: [-song.bpm] }) });
  for (const id of [6, 8, 242]) if (!itemLookup.byID.has(id)) throw new Error(`Missing infrastructure item ${id}`);
  let racks = 0;
  for (const cell of song.cells) {
    const item = itemLookup.byID.get(cell.itemID);
    const rack = cell.itemID === 4632;
    if (!item || item.type !== (rack ? 99 : 28)) throw new Error(`Unsupported catalogue music item ${cell.itemID}`);
    const { x, y } = musicCellPosition(cell), tile = tiles[y * 100 + x];
    if (rack) { tile.fg = cell.itemID; tile.extra = cell.extra; racks++; }
    else tile.bg = cell.itemID;
  }
  const world = new LocalWorld(normalized, 100, 60, tiles, { itemLookup });
  const restored = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  if (!world.serialize().equals(restored.serialize())) throw new Error("Music world persistence mismatch");
  return { world, report: { name: normalized, format: song.format, bpm: worldMusicSettings(tiles[5604].extra).bpm,
    columns: song.columns, blocks: song.cells.length, racks, lastOccupiedColumn: Math.max(...song.cells.map(cell => cell.column)) } };
}
