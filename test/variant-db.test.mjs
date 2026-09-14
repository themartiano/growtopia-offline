import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeVariantDb,
  encodeVariantDb,
  patchInt32Entries,
  patchVariantEntries,
  VariantType,
} from "../src/variant-db.mjs";

test("encodes and decodes the local age-prompt completion profile", () => {
  const entries = [
    { name: "AgeRequested", type: VariantType.INT32, value: 1 },
    { name: "LegalShown", type: VariantType.INT32, value: 1 },
    { name: "player_age", type: VariantType.INT32, value: 25 },
  ];
  const data = encodeVariantDb(entries);

  assert.equal(data.readUInt32LE(0), 1);
  assert.equal(data.readUInt32LE(data.length - 4), VariantType.UNUSED);
  assert.equal(
    data.toString("hex"),
    "01000000090000000c00000041676552657175657374656401000000090000000a0000004c6567616c53686f776e01000000090000000a000000706c617965725f6167651900000000000000",
  );
  assert.deepEqual(decodeVariantDb(data), { version: 1, entries });
});

test("patches and appends string entries without rewriting unrelated data", () => {
  const original = encodeVariantDb([
    { name: "Token", type: VariantType.STRING, value: "old" },
    { name: "volume", type: VariantType.FLOAT, value: 0.5 },
  ]);
  const patched = patchVariantEntries(original, {
    Token: { type: VariantType.STRING, value: "offline-token" },
    tankid_name: { type: VariantType.STRING, value: "OfflineScientist" },
  });

  assert.deepEqual(decodeVariantDb(patched).entries, [
    { name: "Token", type: VariantType.STRING, value: "offline-token" },
    { name: "volume", type: VariantType.FLOAT, value: 0.5 },
    {
      name: "tankid_name",
      type: VariantType.STRING,
      value: "OfflineScientist",
    },
  ]);
});

test("rejects unsupported variants instead of writing ambiguous data", () => {
  assert.throws(
    () => encodeVariantDb([{ name: "bad", type: VariantType.VECTOR2, value: [0, 0] }]),
    /Unsupported VariantDB type/,
  );
});

test("patches only age fields and adds a missing completion flag", () => {
  const originalEntries = [
    { name: "LegalShown", type: VariantType.INT32, value: 0 },
    { name: "volume", type: VariantType.FLOAT, value: 1 },
    { name: "player_age", type: VariantType.INT32, value: 0 },
  ];
  const patched = patchInt32Entries(encodeVariantDb(originalEntries), {
    AgeRequested: 1,
    LegalShown: 1,
    player_age: 25,
  });

  assert.deepEqual(decodeVariantDb(patched).entries, [
    { name: "LegalShown", type: VariantType.INT32, value: 1 },
    { name: "volume", type: VariantType.FLOAT, value: 1 },
    { name: "player_age", type: VariantType.INT32, value: 25 },
    { name: "AgeRequested", type: VariantType.INT32, value: 1 },
  ]);
});
