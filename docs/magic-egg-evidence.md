# Magic Egg and Bunny Egg evidence

The private v5.55 ARM64 client establishes the Bunny Egg's wire record. This
is interoperability evidence used by the local placement/growth implementation;
it does not establish reward or rendered-game fidelity. The client was read
without launching it.

The universal binary SHA-256 is
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`;
the ARM64 slice is
`8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.
Addresses below are virtual addresses; the tests use offsets relative to
`0x100000000` in the validated slice.

| Evidence | Address | Meaning |
| --- | --- | --- |
| Item-type constructor table | `0x1012be3e2`, indexed by type minus 2 | Type 51 selects `0x100aa40f8` |
| Constructor | `0x100aa40f8` | Stores discriminator 15 and zero at object offset `0x5c` |
| Extra codec table | `0x1012be340`, indexed by discriminator minus 1 | Discriminator 15 selects `0x100aa01f8` |
| Write branch | `0x100aa0204` → `0x100aa021c` | Copies the counter as one little-endian 32-bit word |
| Read branch | `0x100aa0348` → `0x100aa20f8` | Loads the same word into offset `0x5c` |
| Common completion | `0x100aa30fc` | Advances the cursor by four bytes |

Including the discriminator, the extra is exactly five bytes. Constructor
state is `0f00000000`. The codec does not establish a gameplay maximum or
reward probabilities. The pinned catalogue contains one type-51 item, Bunny
Egg 610; Magic Egg 611 is its type-19 seed. The byte-level regression test
checks the binary identities, both dispatch tables, both codec directions and
the constructor rather than testing an invented serializer against itself.

The older [GTopia world implementation](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L2516)
creates a Bunny Egg when planting a Magic Egg on an empty eligible tile. The
initial counter remains zero; subsequent placements increment it, rejecting
further placement at 2000. Its
[inventory-drop path](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp#L1169)
has separate bulk absorption and an oversized-egg burst roll after 1000.
These are distinct paths, not ordinary timed seed growth or ground stacking.

The [Magic Egg wiki](https://growtopiawiki.com/w/Magic_Egg), checked 2026-09-14,
also describes size increases and size-dependent rewards. Its count ranges
support the constructor's zero-based counter: the initial egg corresponds to
0%, and a counter of 2000 requires 2001 total eggs. However, its reward table
differs from the pinned older server: the 20–24% range lists Easter Egg - Wooly,
where the old code gives Marshmallow throughout 20–29%. The wiki also lists
Bouncy Boxed Boiled Egg for a range overlapping older bunny rewards and lists
multiple rewards at 100–119% without probabilities. Copying the old complete
reward table would therefore silently implement a different version.

## Local implementation

Native Magic Egg placement on an empty tile consumes one owned egg and creates
Bunny Egg 610 with counter zero. Further single placements consume one each
and increment the counter through 2000 (200%). Missing inventory and full eggs
leave both world and inventory unchanged. World/player changes share the
existing recoverable transaction and publish only after saving. Magic Egg is
excluded from generic creative seed placement, which previously created an
ordinary timed seed instead of the required Bunny Egg.

The pinned
[CanPlantTreeHere](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/WorldTileManager.cpp#L383)
requires a tile below that passes `TileInfo::IsCollidable`. The implementation
uses the displayed foreground/background collision type, including switched
collision types 4 and 9 and excluding types 0 and 5. Placing additional eggs
also checks this support, matching the reference call order. Existing paint
is cleared during growth as in the reference. No seasonal gate is imposed on
already-owned eggs.

The extra persists its counter and emits the exact five-byte frame in tile
updates and maps. Unit checks include the codec, full-world normalization,
zero-based counts, bounds, ownership, source immutability, support rejection,
and a failed world/player journal write. Native checks exercise inventory
packets, discriminator/count bytes, restart, and the 1999-to-2000 boundary.
Until rewards are implemented, punching, wrenching or replacing a Bunny Egg
preserves its accumulated size and reports the limitation.

## Growth effects

The pinned [particle enum](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Player/ParticleEffect.h)
assigns `DAISYPILE_BIG` ID 67, used by both Magic Egg planting/growth branches.
The server now sends one legacy subtype-17 packet for this effect at the tile
center after committing the world/player transaction and sending the tile
update. Rejected growth sends no particle. No separate sound packet is added.

Exact v5.55 ARM64 particle-factory evidence independently corroborates it:
`0x1007352f4` compares effect ID 67 and branches to `0x100735af0`.
`0x100735afc` resolves `audio/gulp.wav`, passed to the positional audio routine
at `0x100735b18`. The branch then initializes an eight-iteration loop at
`0x100735b48`, generating child effect 65 at randomized offsets within eight
pixels on each axis. Calls at `0x100735b88` invoke the particle factory, and
`0x100735b90` decrements/repeats. The matching private sound asset exists.
`test/particle-effects.test.mjs` pins these instructions and the audio string.
Native integration checks effect ID, center coordinates, post-tile-update
ordering, committed state and absence on missing-inventory/full-egg rejection.
This verifies the instruction and native dispatch, not rendered particles or
audible output; no game renderer or audio engine was launched.

Remaining work: bulk drop absorption, current reward pools and burst
probabilities, breaking rewards, full splicing fidelity, Egged effects and
seasonal spawning. Visual and audible fidelity still require separate checks. Generic splicing remains a separate
creative path. The headless tests do not verify visual size, animation or
sound playback.
