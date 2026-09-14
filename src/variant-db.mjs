const VERSION = 1;

export const VariantType = Object.freeze({
  UNUSED: 0,
  FLOAT: 1,
  STRING: 2,
  VECTOR2: 3,
  VECTOR3: 4,
  UINT32: 5,
  RECT: 8,
  INT32: 9,
});

function int32(value) {
  const data = Buffer.alloc(4);
  data.writeInt32LE(value);
  return data;
}

function uint32(value) {
  const data = Buffer.alloc(4);
  data.writeUInt32LE(value);
  return data;
}

function protonString(value) {
  const data = Buffer.from(value, "utf8");
  return Buffer.concat([int32(data.length), data]);
}

function encodeValue(type, value) {
  switch (type) {
    case VariantType.FLOAT: {
      const data = Buffer.alloc(4);
      data.writeFloatLE(value);
      return data;
    }
    case VariantType.INT32:
      return int32(value);
    case VariantType.UINT32:
      return uint32(value);
    case VariantType.STRING:
      return protonString(value);
    default:
      throw new TypeError(`Unsupported VariantDB type: ${type}`);
  }
}

export function encodeVariantDb(entries) {
  const chunks = [uint32(VERSION)];
  for (const { name, type, value } of entries) {
    if (!name) throw new TypeError("VariantDB entries require a name");
    chunks.push(uint32(type), protonString(name), encodeValue(type, value));
  }
  chunks.push(uint32(VariantType.UNUSED));
  return Buffer.concat(chunks);
}

function readString(data, state) {
  const length = data.readInt32LE(state.offset);
  state.offset += 4;
  if (length < 0 || state.offset + length > data.length) {
    throw new RangeError("Invalid VariantDB string length");
  }
  const value = data.toString("utf8", state.offset, state.offset + length);
  state.offset += length;
  return value;
}

export function decodeVariantDb(data) {
  const state = { offset: 0 };
  const version = data.readUInt32LE(state.offset);
  state.offset += 4;
  if (version !== VERSION) throw new Error(`Unsupported VariantDB version: ${version}`);

  const entries = [];
  while (state.offset + 4 <= data.length) {
    const type = data.readUInt32LE(state.offset);
    state.offset += 4;
    if (type === VariantType.UNUSED) {
      if (state.offset !== data.length) throw new Error("Trailing VariantDB data");
      return { version, entries };
    }

    const name = readString(data, state);
    let value;
    switch (type) {
      case VariantType.FLOAT:
        value = data.readFloatLE(state.offset);
        state.offset += 4;
        break;
      case VariantType.INT32:
        value = data.readInt32LE(state.offset);
        state.offset += 4;
        break;
      case VariantType.UINT32:
        value = data.readUInt32LE(state.offset);
        state.offset += 4;
        break;
      case VariantType.STRING:
        value = readString(data, state);
        break;
      default:
        throw new TypeError(`Unsupported VariantDB type: ${type}`);
    }
    entries.push({ name, type, value });
  }
  throw new Error("VariantDB end marker is missing");
}

function valueEnd(data, type, valueOffset) {
  const fixedSizes = new Map([
    [VariantType.FLOAT, 4],
    [VariantType.VECTOR2, 8],
    [VariantType.VECTOR3, 12],
    [VariantType.UINT32, 4],
    [VariantType.RECT, 16],
    [VariantType.INT32, 4],
  ]);
  if (type === VariantType.STRING) {
    const length = data.readInt32LE(valueOffset);
    if (length < 0) throw new RangeError("Invalid VariantDB string length");
    return valueOffset + 4 + length;
  }
  const size = fixedSizes.get(type);
  if (size === undefined) throw new TypeError(`Unsupported persisted VariantDB type: ${type}`);
  return valueOffset + size;
}

export function patchVariantEntries(data, replacements) {
  if (data.length < 8 || data.readUInt32LE(0) !== VERSION) {
    throw new Error("Not a version 1 VariantDB");
  }

  const pending = new Map(Object.entries(replacements));
  const chunks = [data.subarray(0, 4)];
  let offset = 4;
  let foundEnd = false;

  while (offset + 4 <= data.length) {
    const entryStart = offset;
    const type = data.readUInt32LE(offset);
    offset += 4;
    if (type === VariantType.UNUSED) {
      foundEnd = true;
      break;
    }

    const nameLength = data.readInt32LE(offset);
    offset += 4;
    if (nameLength < 0 || offset + nameLength > data.length) {
      throw new RangeError("Invalid VariantDB entry name");
    }
    const name = data.toString("utf8", offset, offset + nameLength);
    const valueOffset = offset + nameLength;
    const entryEnd = valueEnd(data, type, valueOffset);
    if (entryEnd > data.length) throw new RangeError("Truncated VariantDB entry");

    if (pending.has(name)) {
      const replacement = pending.get(name);
      if (type !== replacement.type) {
        throw new TypeError(`${name} is type ${type}, expected ${replacement.type}`);
      }
      const encoded = encodeVariantDb([
        { name, type: replacement.type, value: replacement.value },
      ]);
      chunks.push(encoded.subarray(4, encoded.length - 4));
      pending.delete(name);
    } else {
      chunks.push(data.subarray(entryStart, entryEnd));
    }
    offset = entryEnd;
  }

  if (!foundEnd || offset !== data.length) {
    throw new Error("VariantDB has a missing end marker or trailing data");
  }
  for (const [name, replacement] of pending) {
    const encoded = encodeVariantDb([
      { name, type: replacement.type, value: replacement.value },
    ]);
    chunks.push(encoded.subarray(4, encoded.length - 4));
  }
  chunks.push(uint32(VariantType.UNUSED));
  return Buffer.concat(chunks);
}

export function patchInt32Entries(data, replacements) {
  return patchVariantEntries(
    data,
    Object.fromEntries(
      Object.entries(replacements).map(([name, value]) => [
        name,
        { type: VariantType.INT32, value },
      ]),
    ),
  );
}
