# Howler support

Checked 2026-09-22. The [wiki](https://growtopiawiki.com/w/Howler) (revision
107298) documents lethal moving blasts, at most ten per world, speed settings
10–255 pixels/second, intervals of 2–20 seconds, directional placement and
permanent-item return after 10 Fist / 8 Pickaxe hits. Native catalog flags and
hardness already encode the permanent/seedless behavior; existing loot and
inventory paths handle retrieval without a special guessed reward.

## Native format and feedback

Private v5.55 universal client SHA-256:
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
ARM64 slice SHA-256:
`8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.
Only observations and optional byte assertions are committed, not the executable
or its assets. The client was read without launching it.

- Type-93 constructor table entry resolves to `0x100aa3ebc`. It sets extra
  discriminator 52, internal enabled byte 1, interval 10, speed 100, and clears
  its firing timestamp. These are the default local settings.
- Extra-52 codec enters `0x100aa0fd0`: network mode skips the six internal
  bytes (enabled, interval, u32 speed). Its network record is **only `34` hex**.
  The independent [public parser](https://github.com/badewen/Growtopia-Things/blob/94574a38171de86125f831159bb761e9afc9f50c/parsers/world_parser.ksy)
  also declares no payload after discriminator 52. Persist settings in local
  JSON, not as invented network bytes. A flipped standalone tile is
  `f81000000000210034`.
- Tank subtype 34 dispatches to `0x1007feed8`. Wire byte 7 selects NPC action,
  byte 6 identifies an NPC and byte 5 supplies its type. Type 8 is `NPC_BLAST`
  (`0x100b68a38`). Action 2 invokes spawn; action 1 removes that ID.
- Spawn at `0x1003a9d74` stores position, parameters and angle. For blasts,
  speed is the signed integer at wire offset 52; angle in degrees is the float
  at offset 44. The SDK's velocity fields are not the blast's speed.
- NPC_BLAST update at `0x1003aae78` uses angle and speed for linear motion,
  emits native particle effect 212 and tests the projectile center against the
  avatar rectangle. The server also checks swept movement between timer ticks
  to avoid skipping a stationary avatar at high speed.
- Spawn at `0x1003a9f70` locates the source Howler, activates its animation for
  1,000 ms and plays the native positioned `audio/flame_go.wav` path. Sending
  the real NPC packet supplies this feedback; no duplicate sound is added.
- Late join uses native NPC snapshot action 0: `0x1003a9c44` reads a u8 count,
  then a u8 NPC type and the base record at `0x1003aabd0` (u8 ID plus seven
  four-byte fields). This preserves current positions without replaying spawn
  animations/sounds. Empty snapshots contain a zero count.

## Gameplay and explicit remaining uncertainty

Howlers now place, retain facing and settings, serialize/load, accept authorized
Wrench edits, emit shared native blasts, and return to inventory when broken.
Settings require direct lock access; public building does not grant editor
access. Submit rechecks permission, tile snapshot and reach. Cancel, malformed
values and replay cannot change the world. Saving happens before feedback.

One runtime belongs to each occupied world. A 25 ms step advances projectiles,
enforces ten active blasts across all its emitters, publishes removal packets,
and applies contact death to stationary or moving players. A new entrant gets
a full snapshot. Restart and world regeneration clear transient projectiles;
settings persist. Blasts already emitted continue independently of source pickup.

The client verifies straight motion and native contact/rendering, but the wiki
and private client do not expose the online server's complete scheduling policy.
The following choices remain explicit local approximations: first shot after a
full configured interval; settings/facing edits restart that interval; occupied
worlds only; no catch-up volley after suspension; row-order selection when the
world cap is reached; and removing blasts at horizontal world boundaries. Blasts
cross intervening blocks, matching the inspected native motion path; an online
server could impose additional removal rules. GUI appearance, audible playback
and these server edge cases have not been compared online. This checkpoint is
not a claim of complete game parity.

## Verification and restoration

1,102 unit tests pass. Howler tests cover defaults, byte framing, persistent
settings, facing, 10/8 hits, lock access and invalid values, exact NPC fields,
late-join snapshots, swept contact, left/right travel, shared cap, removal,
no catch-up burst, source removal, edited settings and native byte evidence.

`--howler-only` uses silent native ENet clients to verify placement, editor
cancel/replay/private-visitor rejection, native firing, shared IDs, stationary
contact death, late-join snapshot, boundary removal, restart persistence,
10/8-hit inventory return, failed-save publication ordering and eleven Howlers
limited to ten blasts. All 16 imported-world entry/restart checks also pass.
GUI testing and audio playback remain paused.

Restored 31 original Howlers in UGLYCOMP. Exact saved-world backup comparison
proved only those foreground IDs and default Howler extras changed; facing and
all other data were preserved. Every other saved world, including START, was
byte-identical. A repeat restoration makes zero changes and future runs preserve
player-edited Howler settings.
