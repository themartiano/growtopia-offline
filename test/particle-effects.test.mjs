import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { TankPacket } from "growtopia.js";
import { encodePhoneBoothSmokePacket, encodeParticleEffectPacket, MAGIC_EGG_GROWTH_PARTICLE_EFFECT_ID, LOVE_POTION_PARTICLE_EFFECT_ID, MAX_LEGACY_PARTICLE_EFFECT_ID } from "../src/particle-effects.mjs";
import { REFERENCE_APP } from "./fixtures.mjs";

test("legacy particle frames carry effect ID as float at packet+40 and world pixel coordinates", () => {
  const packet = encodeParticleEffectPacket(LOVE_POTION_PARTICLE_EFFECT_ID, 384, 64);
  assert.equal(packet.length, 60);
  assert.equal(packet.readUInt32LE(0), 4);
  assert.equal(packet[4], 17);
  assert.equal(packet.readFloatLE(28), 384);
  assert.equal(packet.readFloatLE(32), 64);
  assert.equal(packet.readFloatLE(40), 44);
  for (const offset of [8, 12, 16, 20, 24, 36, 44, 48, 52, 56]) assert.equal(packet.readUInt32LE(offset), 0);
  assert.equal(TankPacket.fromBuffer(packet).data.ySpeed, 44);
  const fractional = encodeParticleEffectPacket(395, -0.5, 1.25);
  assert.equal(fractional.readFloatLE(28), -0.5);
  assert.equal(fractional.readFloatLE(32), 1.25);
  assert.equal(fractional.readFloatLE(40), MAX_LEGACY_PARTICLE_EFFECT_ID);
});

test("particle encoder rejects unsupported IDs and non-finite float32 positions", () => {
  for (const id of [-1, 396, 1.5, NaN, Infinity, "44", null]) assert.throws(() => encodeParticleEffectPacket(id, 0, 0));
  for (const coordinate of [NaN, Infinity, -Infinity, Number.MAX_VALUE, "32", null]) {
    assert.throws(() => encodeParticleEffectPacket(44, coordinate, 0));
    assert.throws(() => encodeParticleEffectPacket(44, 0, coordinate));
  }
});

const EXECUTABLE = `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test("private client proves subtype 17 dispatch, modern effect-ID field and native particle callback", { skip: !existsSync(EXECUTABLE) }, () => {
  const binary = readFileSync(EXECUTABLE);
  assert.equal(createHash("sha256").update(binary).digest("hex"), "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4");
  let arm;
  for (let i = 0; i < binary.readUInt32BE(4); i++) {
    const offset = 8 + i * 20;
    if (binary.readUInt32BE(offset) === 0x0100000c) arm = binary.subarray(binary.readUInt32BE(offset + 8), binary.readUInt32BE(offset + 8) + binary.readUInt32BE(offset + 12));
  }
  assert.ok(arm);
  // Dispatcher uses a u16 jump table, with target = 0x7f8334 + entry*4.
  assert.equal(0x7f8334 + arm.readUInt16LE(0x12b8f8c + 17 * 2) * 4, 0x7f849c);
  const bytes = (offset, hex) => assert.equal(arm.subarray(offset, offset + hex.length / 2).toString("hex"), hex);
  bytes(0x7f830c, "880240391fb50071"); // packet subtype byte and limit 45
  bytes(0x7f8328, "2b7968784a090b8b40011fd6"); // u16 table, scaled relative jump
  bytes(0x7f84a4, "1fb10071ab600054802640bd0100391e03030014"); // version >=44: float at payload+36 -> ID
  bytes(0x7f90c0, "800e40fde0fb01fd802a40bd812240bd831640b9e2c30f91b0090094"); // position, optional floats, delay, forwarding call
  bytes(0x7eeb94, "280000f008811191"); // registered handler 0x7f5460
  bytes(0x7f54bc, "9f2e0671cc020054"); // legacy effect limit 395
  bytes(0x7f54c4, "68264b2d"); // vec2 position from argument 1
  bytes(0x7f5514, "73fbfc97"); // call native particle factory 0x7342e0
  // Effect 67 selects the native gulp + eight daisies composite effect.
  assert.equal(MAGIC_EGG_GROWTH_PARTICLE_EFFECT_ID, 67);
  bytes(0x7352f4, "bf0e0171c03f0054");
  bytes(0x735afc, "016100b021e02d91"); // audio/gulp.wav address
  assert.equal(arm.subarray(0x1356b78,0x1356b78+15).toString("ascii"),"audio/gulp.wav\0");
  bytes(0x735b18, "5f140394"); // positional audio call
  bytes(0x735b48, "14018052"); // eight particles
  bytes(0x735b7c, "21088052"); // child effect 65
  bytes(0x735b88, "d6f9ff97"); // particle factory
  bytes(0x735b90, "94060071c1fdff54"); // decrement and repeat
  assert.equal(arm.subarray(0x135960d, 0x135960d + 17).toString("ascii"), "OnParticleEffect\0");
  // Variant argument initializers: unsigned effect, vec2, float, float.
  bytes(0xb65f00, "a9008052");
  bytes(0xb65e20, "69008052");
  bytes(0xb65e8c, "28008052");
});

test("Phone Booth smoke preserves the reference's first optional float and centered position", () => {
  const packet = encodePhoneBoothSmokePacket(80, 80);
  assert.equal(packet.readFloatLE(40), 1);
  assert.equal(packet.readFloatLE(44), 1);
  assert.equal(packet.readFloatLE(36), 0);
  assert.equal(packet.readFloatLE(28), 80);
  assert.equal(packet.readFloatLE(32), 80);
  assert.equal(packet.readInt32LE(24), 0);
});
