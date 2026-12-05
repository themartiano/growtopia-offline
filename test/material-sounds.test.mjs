import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import { decodeItemCatalog } from "../src/item-catalog.mjs";
import {
  TILE_MATERIAL_SOUND_FAMILIES,
  tileBreakSoundForItem,
  tileDamageSoundForItem,
  tileMaterialSoundFamily,
} from "../src/material-sounds.mjs";
import { REFERENCE_APP } from "./fixtures.mjs";

const CATALOGUE = new URL("../runtime/items-v5.33-osx.dat", import.meta.url);
const EXECUTABLE =
  `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
const AUDIO_DIRECTORY =
  `${REFERENCE_APP}/Contents/Resources/audio`;
const EXPECTED_EXECUTABLE_SHA256 =
  "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4";
const CPU_TYPE_ARM64 = 0x0100_000c;

const DESTRUCTION_MATERIAL_SWITCH_OFFSET = 0x007f_a4d0;
const DESTRUCTION_MATERIAL_SWITCH = Buffer.from(
  "c0900994080440f909e080522823a99b080940b91f0d0071000a0054" +
    "1f090071e00700541f050071610b0054",
  "hex",
);
const DESTRUCTION_SOUND_REFERENCES = Object.freeze([
  Object.freeze({
    material: 1,
    offset: 0x007f_a4fc,
    context: Buffer.from(
      "e8c30f91e00316aafd510a94615a00f021cc2391e0630c91",
      "hex",
    ),
    stringOffset: 0x0134_98f3,
    sound: "audio/punch_glass.wav\0",
  }),
  Object.freeze({
    material: 2,
    offset: 0x007f_a5ec,
    context: Buffer.from(
      "e8c30f91e00316aac1510a94e15a00f021e42b91e0030c91",
      "hex",
    ),
    stringOffset: 0x0135_9af9,
    sound: "audio/rock_destroy.wav\0",
  }),
  Object.freeze({
    material: 3,
    offset: 0x007f_a628,
    context: Buffer.from(
      "e8c30f91e00316aab2510a94e15a0090216c2191e0a30b91",
      "hex",
    ),
    stringOffset: 0x0135_685b,
    sound: "audio/metal_destroy.wav\0",
  }),
  Object.freeze({
    material: "default",
    offset: 0x007f_a664,
    context: Buffer.from(
      "e8c30f91e00316aaa3510a94e15a00f021402c91e0430b91",
      "hex",
    ),
    stringOffset: 0x0135_9b10,
    sound: "audio/wood_break.wav\0",
  }),
]);
const EXPECTED_AUDIO_SHA256 = Object.freeze({
  "wood_damage.wav":
    "b576d1dc06961826ce8338b4146259eefd84b3c47c5d128397e633e0987d92e9",
  "wood_break.wav":
    "a03298926890cb9a29a8f2048468e231691c18e6bcbdbad052119e06e5549b85",
  "glass_hit.wav":
    "99a752f316a523967d84fb1f5de98f53a1753f6331ea77f4e4cd85ad83fa3fdf",
  "punch_glass.wav":
    "b2103d72c11ebcac05e8c708f6bb6fa7360dc57b5b6f731c94d56f380a6ba35d",
  "rock_hit.wav":
    "aa2b36fad958a791d02ec20e0a17e0a7d1c800e1386a090d27550817dd84ba50",
  "rock_destroy.wav":
    "de3b6de0534908fca45ca411bd6ab3057b7ba1ca5af16f7842d8ead8722bc3d9",
  "metal_hit.wav":
    "7625c90149955d95b6d51705192d03437532f8768512b93e7ad5e758cbb4d7c0",
  "metal_destroy.wav":
    "1d08d6fce2d59851bceddc7dd593292f9451278b60ecbd234c9e68f112d21828",
});

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function arm64Slice(universal) {
  assert.equal(universal.readUInt32BE(0), 0xcafe_babe, "expected FAT_MAGIC");
  const architectureCount = universal.readUInt32BE(4);
  for (let index = 0; index < architectureCount; index += 1) {
    const entry = 8 + index * 20;
    if (universal.readUInt32BE(entry) !== CPU_TYPE_ARM64) continue;
    const offset = universal.readUInt32BE(entry + 8);
    const size = universal.readUInt32BE(entry + 12);
    const slice = universal.subarray(offset, offset + size);
    assert.equal(slice.readUInt32LE(0), 0xfeed_facf, "expected MH_MAGIC_64");
    return slice;
  }
  assert.fail("arm64 slice is missing");
}

test("the four material families reproduce the exact client switch", () => {
  const cases = [
    [0, "wood_damage.wav", "wood_break.wav"],
    [1, "glass_hit.wav", "punch_glass.wav"],
    [2, "rock_hit.wav", "rock_destroy.wav"],
    [3, "metal_hit.wav", "metal_destroy.wav"],
    [4, "wood_damage.wav", "wood_break.wav"],
    [6, "wood_damage.wav", "wood_break.wav"],
    [8, "wood_damage.wav", "wood_break.wav"],
    [10, "wood_damage.wav", "wood_break.wav"],
  ];

  for (const [material, damage, destroyed] of cases) {
    assert.equal(tileDamageSoundForItem({ material }), damage);
    assert.equal(tileBreakSoundForItem({ material }), destroyed);
  }
  assert.equal(
    tileMaterialSoundFamily({ material: 1 }),
    TILE_MATERIAL_SOUND_FAMILIES.glass,
  );
  assert.ok(Object.isFrozen(TILE_MATERIAL_SOUND_FAMILIES));
  assert.ok(Object.values(TILE_MATERIAL_SOUND_FAMILIES).every(Object.isFrozen));
});

test("Dirt and Cave Background use the exact wood destruction cue", () => {
  const catalogue = decodeItemCatalog(readFileSync(CATALOGUE));
  const dirt = catalogue.items[2];
  const caveBackground = catalogue.items[14];

  assert.deepEqual(
    [dirt.id, dirt.name, dirt.type, dirt.material],
    [2, "Dirt", 17, 0],
  );
  assert.deepEqual(
    [caveBackground.id, caveBackground.name, caveBackground.type, caveBackground.material],
    [14, "Cave Background", 18, 0],
  );
  assert.equal(tileBreakSoundForItem(dirt), "wood_break.wav");
  assert.equal(tileBreakSoundForItem(caveBackground), "wood_break.wav");
});

test("malformed item metadata fails closed instead of inventing a cue", () => {
  for (const item of [
    null,
    undefined,
    {},
    { material: -1 },
    { material: 256 },
    { material: 1.5 },
    { material: "0" },
  ]) {
    assert.equal(tileMaterialSoundFamily(item), null);
    assert.equal(tileDamageSoundForItem(item), null);
    assert.equal(tileBreakSoundForItem(item), null);
  }
});

test(
  "the exact app pins the destruction switch, sound references, and audio assets",
  { skip: !existsSync(EXECUTABLE) },
  () => {
    const executable = readFileSync(EXECUTABLE);
    assert.equal(sha256(executable), EXPECTED_EXECUTABLE_SHA256);
    const arm64 = arm64Slice(executable);
    assert.deepEqual(
      arm64.subarray(
        DESTRUCTION_MATERIAL_SWITCH_OFFSET,
        DESTRUCTION_MATERIAL_SWITCH_OFFSET + DESTRUCTION_MATERIAL_SWITCH.length,
      ),
      DESTRUCTION_MATERIAL_SWITCH,
    );

    for (const reference of DESTRUCTION_SOUND_REFERENCES) {
      assert.deepEqual(
        arm64.subarray(reference.offset, reference.offset + reference.context.length),
        reference.context,
        `material ${reference.material} destruction reference changed`,
      );
      assert.deepEqual(
        arm64.subarray(
          reference.stringOffset,
          reference.stringOffset + reference.sound.length,
        ),
        Buffer.from(reference.sound),
      );
    }

    for (const [sound, expectedHash] of Object.entries(EXPECTED_AUDIO_SHA256)) {
      assert.equal(sha256(readFileSync(`${AUDIO_DIRECTORY}/${sound}`)), expectedHash);
    }
  },
);
