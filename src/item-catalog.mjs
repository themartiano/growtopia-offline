const ITEM_NAME_KEY = "PBG892FXX982ABC*";

class BufferReader {
  constructor(buffer) {
    this.buffer = buffer;
    this.offset = 0;
  }

  require(size) {
    if (size < 0 || this.offset + size > this.buffer.length) {
      throw new RangeError(
        `items.dat ended at ${this.offset}; wanted ${size} more bytes`,
      );
    }
  }

  skip(size) {
    this.require(size);
    this.offset += size;
  }

  u8() {
    this.require(1);
    return this.buffer.readUInt8(this.offset++);
  }

  i8() {
    this.require(1);
    return this.buffer.readInt8(this.offset++);
  }

  u16() {
    this.require(2);
    const value = this.buffer.readUInt16LE(this.offset);
    this.offset += 2;
    return value;
  }

  i16() {
    this.require(2);
    const value = this.buffer.readInt16LE(this.offset);
    this.offset += 2;
    return value;
  }

  u32() {
    this.require(4);
    const value = this.buffer.readUInt32LE(this.offset);
    this.offset += 4;
    return value;
  }

  i32() {
    this.require(4);
    const value = this.buffer.readInt32LE(this.offset);
    this.offset += 4;
    return value;
  }

  string() {
    const length = this.u16();
    this.require(length);
    const value = this.buffer.toString("utf8", this.offset, this.offset + length);
    this.offset += length;
    return value;
  }

  itemName(id) {
    const encoded = this.string();
    let value = "";
    for (let index = 0; index < encoded.length; index += 1) {
      value += String.fromCharCode(
        encoded.charCodeAt(index) ^
          ITEM_NAME_KEY.charCodeAt((id + index) % ITEM_NAME_KEY.length),
      );
    }
    return value;
  }
}

/**
 * Decode the stable fields needed by the offline sandbox from an official
 * items.dat. The conditional tail follows ItemInfo::Serialize's schema gates;
 * unlike growtopia.js 2.2.0's helper, this includes the v22 description field.
 */
export function decodeItemCatalog(buffer) {
  const reader = new BufferReader(buffer);
  const version = reader.u16();
  const itemCount = reader.u32();
  if (version < 3 || version > 27) {
    throw new Error(`Unsupported items.dat schema ${version}`);
  }
  if (itemCount < 1 || itemCount > 65_535) {
    throw new Error(`Implausible items.dat count ${itemCount}`);
  }

  const items = [];
  for (let index = 0; index < itemCount; index += 1) {
    const id = reader.i32();
    const flags = reader.u16();
    const type = reader.u8();
    const material = reader.u8();
    const name = reader.itemName(id);
    const texture = reader.string();
    const textureHash = reader.u32();
    const visualEffect = reader.u8();
    const cookingTime = reader.i32();
    const textureX = reader.u8();
    const textureY = reader.u8();
    const storage = reader.u8();
    const layer = reader.i8();
    const collisionType = reader.u8();
    const breakDamage = reader.u8();
    // The file stores block durability in sixths of a normal fist hit. Keep
    // both forms so gameplay can account for Punch Damage without guessing.
    const breakHits = breakDamage / 6;
    const restoreTime = reader.i32();
    const bodyPart = reader.u8();
    const rarity = reader.i16();
    const maxAmount = reader.u8();
    const extraFile = reader.string();
    reader.skip(4); // extra-file hash
    const animationMs = reader.u32();

    if (version > 3) {
      reader.string(); // pet name
      reader.string(); // pet prefix
      reader.string(); // pet suffix
    }
    if (version > 4) reader.string(); // pet ability

    reader.skip(4); // seed/tree sprite coordinates
    reader.skip(8); // seed colors
    // This stable slot is one legacy signed ingredient dword. It is distinct
    // from the schema-23 recipe-seed pair at the record tail below; every
    // record in the pinned schema-22 catalogue stores zero here.
    const legacyIngredient = reader.i32();
    const growTime = reader.u32();

    let fxFlags = 0;
    if (version > 6) {
      // Item visual/effect flags are a separate post-growTime dword; they are
      // not splice ingredients (hundreds of pinned records use these bits).
      fxFlags = reader.u32();
      reader.string();
    }
    if (version > 7) {
      reader.string();
      reader.string();
      reader.skip(8);
    }
    let flags2 = 0;
    if (version > 8) {
      // The first dword in this stable 64-byte block is ItemInfo::flags2.
      // Current desktop clients use bits 19/20 as part of their inventory
      // legality predicate, so retain it instead of treating the whole block
      // as opaque padding.
      flags2 = reader.u32();
      reader.skip(60);
    }
    if (version > 9) reader.skip(8);
    if (version > 10) reader.string();
    if (version > 11) reader.skip(13);
    if (version > 12) reader.skip(4);
    if (version > 13) reader.skip(4);
    if (version > 14) {
      reader.skip(25);
      reader.string();
    }
    if (version > 15) reader.string();
    if (version > 16) reader.skip(4);
    if (version > 17) reader.skip(4);
    if (version > 18) reader.skip(9);
    if (version > 19) reader.skip(1);
    if (version > 20) reader.skip(1);
    const description = version > 21 ? reader.string() : "";
    let recipeSeed1 = 0;
    let recipeSeed2 = 0;
    if (version > 22) {
      recipeSeed1 = reader.u16();
      recipeSeed2 = reader.u16();
    }
    if (version > 23) reader.skip(1);
    if (version > 24) {
      reader.string();
      reader.skip(4);
    }
    if (version > 25) reader.skip(1);
    if (version > 26) reader.string(); // schema-27 tail string (v5.62+)

    items.push({
      id,
      flags,
      flags2,
      type,
      material,
      name,
      texture,
      textureHash,
      visualEffect,
      cookingTime,
      textureX,
      textureY,
      storage,
      layer,
      collisionType,
      breakHits,
      breakDamage,
      restoreTime,
      bodyPart,
      rarity,
      maxAmount,
      extraFile,
      animationMs,
      legacyIngredient,
      growTime,
      fxFlags,
      description,
      recipeSeed1,
      recipeSeed2,
    });
  }

  if (reader.offset !== buffer.length) {
    throw new Error(
      `items.dat schema ${version} left ${buffer.length - reader.offset} bytes unread`,
    );
  }
  return { version, itemCount, items };
}

export function buildItemLookup(items) {
  const byID = new Map();
  const byName = new Map();
  for (const item of items) {
    byID.set(item.id, item);
    const key = item.name.trim().toLocaleLowerCase("en-US");
    if (key && !byName.has(key)) byName.set(key, item);
  }
  return { byID, byName };
}

export function findItem(query, lookup) {
  const trimmed = query.trim();
  if (/^-?\d+$/.test(trimmed)) {
    return lookup.byID.get(Number.parseInt(trimmed, 10)) ?? null;
  }

  const key = trimmed.toLocaleLowerCase("en-US");
  const exact = lookup.byName.get(key);
  if (exact) return exact;

  let prefix = null;
  for (const [name, item] of lookup.byName) {
    if (!name.startsWith(key)) continue;
    if (prefix) return null; // ambiguous abbreviation
    prefix = item;
  }
  return prefix;
}
