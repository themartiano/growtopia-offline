import assert from "node:assert/strict";
import test from "node:test";
import { LocalWorld } from "../src/local-sandbox.mjs";

// These are intentionally literal v27 wire fixtures. Keeping the expected
// bytes and frame lengths out of the production family tables makes this test
// an independent guard against a new TileExtra shifting every later tile.
const FRAMES = [
  {
    label: "Gateway (no TileExtra)",
    fg: 60,
    flags: 0x0080,
    extra: null,
    hex: "3c000e0000008000",
  },
  {
    label: "Checkpoint (no TileExtra)",
    fg: 410,
    flags: 0x0040,
    extra: null,
    hex: "9a010e0000004000",
  },
  {
    label: "SwitcherROO (no TileExtra)",
    fg: 598,
    flags: 0x0040,
    extra: null,
    hex: "56020e0000004000",
  },
  {
    label: "Boombox toggle (no TileExtra)",
    fg: 62,
    flags: 0x0040,
    extra: null,
    hex: "3e000e0000004000",
  },
  {
    label: "Green Fountain type-122 toggle (no TileExtra)",
    fg: 10682,
    flags: 0x0040,
    extra: null,
    hex: "ba290e0000004000",
  },
  {
    label: "parented Harmonipan type-122 toggle",
    fg: 11900,
    parent: 17,
    flags: 0x0060,
    extra: null,
    hex: "7c2e0e00110062001100",
  },
  {
    label: "Winter Wind unflipped (no TileExtra)",
    fg: 3232,
    flags: 0,
    extra: null,
    hex: "a00c0e0000000000",
  },
  {
    label: "Winter Wind flipped (no TileExtra)",
    fg: 3232,
    flags: 0x0020,
    extra: null,
    hex: "a00c0e0000002000",
  },
  {
    label: "Orange Portal (Door extra)",
    fg: 544,
    flags: 0,
    extra: { label: "", destination: "", id: "", flags: 0 },
    discriminator: 1,
    hex: "20020e000000010001000000",
  },
  {
    label: "Dice Block",
    fg: 456,
    flags: 0,
    extra: { symbol: 5 },
    discriminator: 8,
    hex: "c8010e00000001000805",
  },
  {
    label: "Roshambo Block",
    fg: 1300,
    flags: 0,
    extra: { symbol: 3 },
    discriminator: 8,
    hex: "14050e00000001000803",
  },
  {
    label: "Weather Special u32",
    fg: 3694,
    flags: 0,
    extra: { value: 0x1234_5678 },
    discriminator: 40,
    hex: "6e0e0e00000001002878563412",
  },
  {
    label: "Weather Special composite",
    fg: 3832,
    flags: 0,
    extra: { primary: 1, secondary: 2, flags: 3 },
    discriminator: 49,
    hex: "f80e0e000000010031010000000200000003",
  },
  {
    label: "Weather Infinity",
    fg: 10058,
    flags: 0,
    extra: { value: 9 },
    discriminator: 77,
    hex: "4a270e00000001004d09000000",
  },
  {
    label: "Vending Machine",
    fg: 2978,
    flags: 0,
    extra: { itemID: 2, price: 3, stock: 4, worldLockCount: 5 },
    discriminator: 24,
    hex: "a20b0e00000001001802000000030000000400000005000000",
  },
  {
    label: "Display Shelf",
    fg: 3794,
    flags: 0,
    extra: { itemIDs: [2, 14, 156, 242] },
    discriminator: 43,
    hex: "d20e0e00000001002b020000000e0000009c000000f2000000",
  },
  {
    label: "Storage Box (empty)",
    fg: 6286,
    flags: 0,
    extra: { data: "" },
    discriminator: 54,
    hex: "8e180e0000000100360000",
  },
  {
    label: "Audio Rack",
    fg: 4632,
    flags: 0,
    extra: { notes: "PA-", volumeRaw: 100 },
    discriminator: 56,
    hex: "18120e000000010038030050412d64000000",
  },
  {
    label: "Path Marker (network-hidden ID)",
    fg: 1684,
    flags: 0,
    extra: { kind: "path-marker", id: "ENTRY" },
    discriminator: 2,
    hex: "94060e0000000100020000ffffffff",
  },
  {
    label: "Phone Booth outfit",
    fg: 2208,
    flags: 0,
    extra: { clothing: [66, 36, 48, 40, 34, 94, 156, 44, 1454] },
    discriminator: 19,
    hex: "a0080e000000010013420024003000280022005e009c002c00ae05",
  },
  {
    label: "Spotlight discriminator-only",
    fg: 2646,
    flags: 0,
    extra: { kind: "spotlight" },
    discriminator: 22,
    hex: "560a0e000000010016",
  },
  {
    label: "Country Flag country string",
    fg: 3394,
    flags: 0,
    extra: { country: "pt" },
    discriminator: 33,
    hex: "420d0e00000001002102007074",
  },
  {
    label: "Storm Cloud immutable constructor state",
    fg: 7202,
    flags: 0,
    extra: { kind: "storm-cloud" },
    discriminator: 72,
    hex: "221c0e000000010048000000000100000000000000",
  },
  {
    label: "plain Dirt sentinel",
    fg: 2,
    flags: 0,
    extra: null,
    hex: "02000e0000000000",
  },
];

test("mixed expanded families preserve exact v27 tile-stream alignment", () => {
  const world = LocalWorld.create("ALIGNMENT", 24, 10);

  for (let index = 0; index < FRAMES.length; index += 1) {
    const fixture = FRAMES[index];
    const tile = world.tileAt(index, 0);
    Object.assign(tile, {
      fg: fixture.fg,
      bg: 14,
      parent: fixture.parent ?? 0,
      flags: fixture.flags,
    });
    if (fixture.extra === null) delete tile.extra;
    else tile.extra = fixture.extra;
  }

  const records = FRAMES.map((fixture, index) => {
    const record = world.serializeTile(index, 0);
    assert.equal(
      record.toString("hex"),
      fixture.hex,
      `${fixture.label} exact frame`,
    );
    return record;
  });
  const stream = Buffer.concat(records);

  assert.equal(stream.length, 314);
  let offset = 0;
  for (const fixture of FRAMES) {
    const expectedLength = fixture.hex.length / 2;
    assert.equal(stream.readUInt16LE(offset), fixture.fg, `${fixture.label} fg`);
    assert.equal(stream.readUInt16LE(offset + 2), 14, `${fixture.label} bg`);
    assert.equal(
      stream.readUInt16LE(offset + 4),
      fixture.parent ?? 0,
      `${fixture.label} parent`,
    );
    const wireFlags = stream.readUInt16LE(offset + 6);
    assert.equal(
      (wireFlags & 0x0001) !== 0,
      fixture.discriminator !== undefined,
      `${fixture.label} extra-data flag`,
    );
    if (fixture.discriminator !== undefined) {
      assert.equal(
        stream.readUInt8(offset + 8),
        fixture.discriminator,
        `${fixture.label} discriminator`,
      );
    }
    if (fixture.parent) {
      assert.equal(
        wireFlags & 0x0002,
        0x0002,
        `${fixture.label} parent flag`,
      );
      assert.equal(
        stream.readUInt16LE(offset + 8),
        fixture.parent,
        `${fixture.label} duplicated parent`,
      );
    }
    offset += expectedLength;
  }

  assert.equal(offset, stream.length);
  assert.equal(offset - 8, 306, "plain sentinel begins at byte 306");
  assert.equal(stream.subarray(306).toString("hex"), "02000e0000000000");
});
