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
Punching now hatches the fixed reward ranges below. Unresolved ranges preserve
the egg and report the limitation. Wrenching and creative replacement cannot
discard accumulated size.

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

## Fixed hatching rewards

The item-specific pages resolve several stale ranges in the older code:
[Easter Week 2021](https://growtopiawiki.com/w/Update%3AEaster_Week/2021)
confirms Wooly Eggs at 20–24%;
[Bouncy Boxed Boiled Egg](https://growtopia.fandom.com/wiki/Bouncy_Boxed_Boiled_Egg)
confirms five at 30–34%; and
[Hip Hops](https://growtopia.fandom.com/wiki/Hip_Hops) confirms one at 160–169%.
The current Magic Egg table and the older world code support the other fixed
outcomes below, with the current table correcting the old code's 1199 lower
boundary and its unreachable `itemID >= 2000` Cape condition.

| Zero-based counter | Reward | Quantity |
| --- | --- | ---: |
| 200–249 | Easter Egg - Wooly | 1 |
| 250–299 | Marshmallow | 7 |
| 300–349 | Bouncy Boxed Boiled Egg | 5 |
| 700–799 | Pet Egg | 1 |
| 800–899 | Egg-Hunting Basket | 1 |
| 900–999 | Bubble Wings | 1 |
| 1200–1399 | Loafers | 1 |
| 1400–1599 | Cooking Recipe - Chocolate Easter Bilby | 1 |
| 1600–1699 | Hip Hops | 1 |
| 1700–1799 | Carrot on a Stick | 1 |
| 1800–1999 | Chick Tricycle | 1 |
| 2000 | Egg Champion Cape | 1 |

These hatches pass through the ordinary Fist damage gate (or the user's
creative instant-break setting). The complete reward is staged with the
existing drop-merge rules before removing the egg. Removal and drops are saved
as one world after-image; native tile/object/particle packets follow the save.
No backpack credit, automatic equipping or extra ordinary block loot occurs.
Drop scatter follows pinned `GetRandomItemDropOffset`: integer X −7…6 and
Y −11…10 from tile origin +8. Negative top-row sprite origins remain valid.
Hatching uses the same effect-67 instruction as the pinned `OnBunnyEggBreak`
caller. The renderer owns its particles and sound.

Unit coverage checks every fixed interval endpoint, rejected intervals,
capacity rollback after partial merging, exact quantities, top-edge positions,
repeat breaks and failed save/reload. Native coverage hatches all twelve rows,
checks item counts and effect packets, rejects replay and compares the saved
object footer after restart.

## Pastel reward selection

Counters 100–199 (10–19.9%) now produce five blocks of one pastel color.
The [Pastel Pink Block reference](https://growtopia.fandom.com/wiki/Pastel_Pink_Block)
corroborates the quantity, size range and seven-color family. The pinned
`World::OnBunnyEggBreak` chooses `510 + 2 * RandomRangeInt(0, 6)`, yielding
Pink, Orange, Yellow, Green, Aqua, Blue or Purple. The implementation follows
that equal-choice community reference; the current online service's precise
probabilities have not been captured.

Reward selection takes an explicit finite sample in [0,1), independent of
position scatter. Every color must exist with the pinned catalogue type and
stack limit before any selection can succeed. The selected five blocks use
the same atomic removal/drop transaction as fixed rewards, including merging
and overflow. Unit checks cover all seven selection intervals at both size
endpoints, sample extremes, invalid/missing entropy and a missing unselected
catalogue color. Native verification selects Green using deterministic test
entropy, fills an existing 197 stack to 200, spawns the remaining two, and
checks persistence after restart.

## Hat reward selection

Counters 400–499 produce one Easter Bonnet (1548) or Bowler Bunny Hat (8044).
The [Easter Bonnet](https://growtopia.fandom.com/wiki/Easter_Bonnet) and
[Bowler Bunny Hat](https://growtopia.fandom.com/wiki/Bowler_Bunny_Hat) pages
corroborate the quantity and 40–49% range. The pinned community server chooses
Bowler for `RandomRangeInt(0, 1) == 0`, otherwise Bonnet. The implementation
follows that equal-choice reference; current online probabilities remain unverified.
Both catalogue entries are validated before selection. Unit checks cover both
size and selection boundaries, invalid entropy and a missing unselected hat.
Native tests hatch both outcomes, restart, collect each without automatically
equipping it, activate each through the inventory wear packet, and verify the
saved outfit after another restart. Rendering and physical double-click input
are not exercised by these headless checks.

The 0–99, 350–399, 500–699 and 1000–1199 ranges still need Egged behavior or random
pool evidence. The 2023
[community observations](https://growtopia.fandom.com/f/p/4400000000000056801)
report Rabbit in a Tutu at 100–104% and Pet Bunny at 110%, explicitly without
confirming whether this is a range split or random selection. Those observations
are leads, not an authoritative probability table.

## Owned seed splicing

Applying Magic Egg to an immature planted seed now requires one owned egg and
stages its debit with the result tree before committing the world/player journal.
An invalid recipe, mature tree, third seed or missing egg preserves both inputs.
Splicing also rechecks the supporting tile using the same collision predicate
as single-egg planting, including open/closed switch states. Removing support
from an existing planted seed therefore prevents an egg debit or splice.
The pinned `World::OnPlantSeed` splice branch debits one held seed after checking
the recipe; the current Magic Egg page also specifies that the other seed must
be planted first. Recipe resolution uses the existing audited sidecar.
Unit tests cover last-item consumption, rejected attempts and unchanged live
state. Native tests verify the last egg's debit, result tree, unowned replay
rejection and persistence after restart. Other seed splicing remains creative.
Successful splices now send `OnPlayPositioned` with `audio/success.wav`, matching
the pinned splice branch's `PlaySFX("success.wav")`. The asset exists in the
private v5.55 client bundle. The native test verifies the instruction on success
and its absence on an unsupported attempt; it does not play or assess the audio.
The existing feedback-sounds setting controls this instruction.
Fruit/seed generation still uses the existing local splice behavior;
this inventory correction does not establish complete splicing fidelity.

Remaining work: bulk drop absorption, unresolved reward pools and burst
probabilities, full splicing fidelity, Egged effects and seasonal spawning. Visual and audible fidelity still require separate checks. The headless tests do not verify visual size, animation or
sound playback.
