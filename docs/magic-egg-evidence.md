# Magic Egg and Bunny Egg evidence

The private v5.55 ARM64 client establishes the Bunny Egg's wire record. This
is interoperability evidence, not an implemented growth/reward system or a
rendered-game verification. The client was read without launching it.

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

Remaining work: integrate the verified extra with world persistence and
placement; implement owned inventory debit and atomic single/bulk absorption;
resolve current reward pools and burst probabilities; handle breaking,
splicing order, particles, sounds, Egged effects and seasonal spawning. Do not
claim the client codec proves these server behaviors or render fidelity.
