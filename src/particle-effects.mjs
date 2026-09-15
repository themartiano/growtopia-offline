// Exact v5.55 packet dispatcher: subtype 17 -> 0x1007f849c. For protocol
// versions >= 44 the effect ID comes from payload+0x24 (outer packet+40),
// not NetID. Position is payload+0x18; payload+0x28/+0x20 are two optional
// floats, and payload+0x14 is the scheduled delay in milliseconds.
// 0x1007fb798 forwards to OnParticleEffect, whose handler 0x1007f5460
// accepts the legacy effect family through ID 395. V2 is a different family.
export const PARTICLE_EFFECT_PACKET_TYPE = 17;
export const MAX_LEGACY_PARTICLE_EFFECT_ID = 395;
export const LOVE_POTION_PARTICLE_EFFECT_ID = 44;
// Exact client effect 67: gulp.wav plus eight effect-65 particles.
export const MAGIC_EGG_GROWTH_PARTICLE_EFFECT_ID = 67;

export function encodeParticleEffectPacket(effectID, x, y, delayMs = 0) {
  if (!Number.isInteger(effectID) || effectID < 0 || effectID > MAX_LEGACY_PARTICLE_EFFECT_ID) throw new Error("Unsupported legacy particle effect");
  if (![x, y].every((value) => typeof value === "number" && Number.isFinite(value) && Number.isFinite(Math.fround(value)))) throw new Error("Invalid particle position");
  if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > 0x7fffffff) throw new Error("Invalid particle delay");
  const data = Buffer.alloc(60);
  data.writeUInt32LE(4, 0);
  data[4] = PARTICLE_EFFECT_PACKET_TYPE;
  data.writeInt32LE(delayMs, 24);
  data.writeFloatLE(x, 28);
  data.writeFloatLE(y, 32);
  data.writeFloatLE(effectID, 40);
  return data;
}

// GTopia DressupDialog sends OnParticleEffect(SMOKE, position, 1.0f).
// The exact-client subtype-17 forwarder maps payload+40 (outer+44)
// to that first optional float argument, then payload+32 (outer+36).
export function encodePhoneBoothSmokePacket(x, y) {
  const packet = encodeParticleEffectPacket(1, x, y);
  packet.writeFloatLE(1, 44);
  return packet;
}
