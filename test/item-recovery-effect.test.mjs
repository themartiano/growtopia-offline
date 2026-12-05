import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { encodeItemRecoveryEffect } from "../src/item-recovery-effect.mjs";
import { REFERENCE_APP } from "./fixtures.mjs";

test("item recovery frames encode mode 5, recipient, item, count and source position", () => {
  const packet = encodeItemRecoveryEffect(242, 80, 48);
  assert.equal(packet.length, 60);
  assert.equal(packet.readUInt32LE(0), 4);
  assert.equal(packet[4], 19);
  assert.equal(packet[7], 5);
  assert.equal(packet.readInt32LE(12), 1);
  assert.equal(packet.readFloatLE(28), 80);
  assert.equal(packet.readFloatLE(32), 48);
  assert.equal(packet.readInt32LE(48), 242);
  assert.equal(packet.readInt32LE(52), 1);
  for (const offset of [8, 16, 20, 24, 36, 40, 44, 56]) assert.equal(packet.readUInt32LE(offset), 0);
  for (const id of [0, 65536, NaN, 1.5]) assert.throws(() => encodeItemRecoveryEffect(id, 0, 0));
  for (const pos of [NaN, Infinity, Number.MAX_VALUE, "0"]) assert.throws(() => encodeItemRecoveryEffect(242, pos, 0));
});

const executable = `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test("private client decodes mode-5 recovery positions and directs the effect to the target avatar", { skip: !existsSync(executable) }, () => {
  const binary = readFileSync(executable);
  assert.equal(createHash("sha256").update(binary).digest("hex"), "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4");
  let arm;
  for (let i = 0; i < binary.readUInt32BE(4); i++) {
    const offset = 8 + i * 20;
    if (binary.readUInt32BE(offset) === 0x0100000c) arm = binary.subarray(binary.readUInt32BE(offset + 8), binary.readUInt32BE(offset + 8) + binary.readUInt32BE(offset + 12));
  }
  assert.ok(arm);
  const bytes = (offset, hex) => assert.equal(arm.subarray(offset, offset + hex.length / 2).toString("hex"), hex);
  assert.equal(0x7f8334 + arm.readUInt16LE(0x12b8f8c + 19 * 2) * 4, 0x7f8bc0);
  bytes(0x7f8c04, "8b0b0014"); // subtype 19 -> packet decoder 0x7fba30
  bytes(0x7fba48, "210c4039"); // mode from payload+3
  bytes(0x7fbb7c, "628e45296182416d"); // item/count and both position vectors
  bytes(0x7fbb90, "689a4029"); // source and destination avatar IDs
  bytes(0x7fbb9c, "e5430091590e0094"); // payload+24 position -> OnItemEffect argument 4
  bytes(0x7eecb4, "280000f008811891"); // OnItemEffect handler 0x7f5620
  bytes(0x7f5740, "ff160071a0070054"); // mode 5 -> 0x7f5838
  bytes(0x7f583c, "e01740fde00b00fd"); // source position for recovery animation
  bytes(0x7f5850, "e40316aa1f660294"); // recipient -> native item return effect
  bytes(0x88f104, "e10314aa4b250594e00200b4"); // recipient lookup; missing avatar cancels
});
