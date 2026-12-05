import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { REFERENCE_APP } from "./fixtures.mjs";

const EXECUTABLE =
  `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
const EXPECTED_EXECUTABLE_SHA256 =
  "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4";
const CPU_TYPE_ARM64 = 0x0100_000c;

const ACTION_CSTRINGS = Object.freeze([
  Object.freeze({
    offset: 0x0134_b086,
    value: "GameTextMessage",
  }),
  Object.freeze({
    offset: 0x0135_1236,
    value: "action|wrench\n|netid|",
  }),
  Object.freeze({
    offset: 0x0135_1486,
    value: "action|wardrobe_unequip_all\n",
  }),
  Object.freeze({
    offset: 0x0135_1bf7,
    value: "action|store\nlocation|gem\n",
  }),
  Object.freeze({
    offset: 0x0135_1ffe,
    value: "action|validate_world\nname|",
  }),
  Object.freeze({
    offset: 0x0135_2043,
    value: "action|world_button\nname|",
  }),
  Object.freeze({
    offset: 0x0135_205d,
    value: "action|gohomeworld\n",
  }),
  Object.freeze({
    offset: 0x0135_20a6,
    value: "available|",
  }),
  Object.freeze({
    offset: 0x0135_20b1,
    value: "world_name|",
  }),
  Object.freeze({
    offset: 0x0135_9a0c,
    value: "OnFavItemUpdated",
  }),
  Object.freeze({
    offset: 0x0135_a9a4,
    value: "action|inventoryfavuitrigger\n",
  }),
  Object.freeze({
    offset: 0x0135_d646,
    value: "action|dailyrewardmenu\n",
  }),
  Object.freeze({
    offset: 0x0135_d66d,
    value: "action|itemfavourite\n|itemID|",
  }),
  Object.freeze({
    offset: 0x0135_d68b,
    value: "action|store\nlocation|bottommenu\n",
  }),
  Object.freeze({
    offset: 0x0135_da3d,
    value: "action|UbiclubMenu\nlocation|pausemenu\n",
  }),
  Object.freeze({
    offset: 0x0135_da64,
    value: "action|friends\nlocation|pausemenu\n",
  }),
  Object.freeze({
    offset: 0x0135_da87,
    value: "action|eventmenu\nlocation|pausemenu\n",
  }),
  Object.freeze({
    offset: 0x0135_dabc,
    value: "action|AccountSecurity\nlocation|pausemenu\n",
  }),
]);

const ANIMATION_PREFERENCE_CSTRINGS = Object.freeze([
  Object.freeze({
    offset: 0x0135_a532,
    value: "action|setDeath\nanimDeath|",
  }),
  Object.freeze({
    offset: 0x0135_a579,
    value: "action|setRespawn\nanimRespawn|",
  }),
  Object.freeze({ offset: 0x0135_f488, value: "OnChangeDeathAnim" }),
  Object.freeze({ offset: 0x0135_f49a, value: "OnChangeRespawnAnim" }),
  Object.freeze({ offset: 0x0135_f4ae, value: "UpdateOwnedDeathAnim" }),
  Object.freeze({ offset: 0x0135_f4c3, value: "UpdateOwnedRespawnAnim" }),
]);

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

test(
  "exact v5.55 client pins the local inventory and world-navigation actions",
  { skip: !existsSync(EXECUTABLE) },
  () => {
    const executable = readFileSync(EXECUTABLE);
    assert.equal(sha256(executable), EXPECTED_EXECUTABLE_SHA256);
    const arm64 = arm64Slice(executable);
    for (const { offset, value } of ACTION_CSTRINGS) {
      assert.deepEqual(
        arm64.subarray(offset, offset + Buffer.byteLength(value) + 1),
        Buffer.from(`${value}\0`),
        `cstring at 0x${offset.toString(16)}`,
      );
    }
  },
);

test(
  "exact v5.55 client pins animation preference actions and response names",
  { skip: !existsSync(EXECUTABLE) },
  () => {
    const executable = readFileSync(EXECUTABLE);
    assert.equal(sha256(executable), EXPECTED_EXECUTABLE_SHA256);
    const arm64 = arm64Slice(executable);
    for (const { offset, value } of ANIMATION_PREFERENCE_CSTRINGS) {
      assert.deepEqual(
        arm64.subarray(offset, offset + Buffer.byteLength(value) + 1),
        Buffer.from(`${value}\0`),
        `cstring at 0x${offset.toString(16)}`,
      );
    }
  },
);
