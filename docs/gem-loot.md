# Block and tree gem rewards

Normal block breaks and mature trees generate collectible item-112 objects.
The implementation follows GTopia commit
`caaddd843efc5e8b295979a7dd3eb5eb9f005202`, using its
[block and tree gem functions](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Item/ItemInfo.cpp#L375).
These are community compatibility rules, not verified current online rates.

For ordinary blocks, the existing one-third block/seed branch yields no gems.
Otherwise, eligible blocks have a 1/20 chance of one bonus gem. Starting with
`range = floor(rarity / 4)`, a range greater than one adds a uniform integer
from zero through `range - 1`; below rarity 31, first replace that range with
`floor(range * 3 / 4)`. Seedless, gemless, permanent and auto-pickup items,
seeds, treasure items and rarity 999 are excluded. Lucky multipliers and
special-item exceptions remain unimplemented.

Gemmin' Juice (4348) adds a separately rolled 10% chance to double the complete
eligible block gem reward, including its possible one-gem bonus. Its exact
chance, 30-minute duration and consumption are present in the pinned
catalogue description. One item is consumed through the existing world/player/
effect journal. The server checks both the resolved temporary power and its
current expiration deadline when breaking a block; Xenonite's temporary-powerup
restriction suppresses it without extending the deadline. It does not double
tree harvests or gem collection, and it cannot generate gems in the block/seed
branch. The maximum supported reward is now 498, twice the base maximum of
249, split into the same native denominations. No additional client movement
or skin flags are attached to this server reward effect.

Tests exercise the chance boundary, exact consumed inventory and duration,
rejection without a held item, power suppression, maximum reward conservation,
failed writes, native activation, deadline preservation across restart, an
unsuccessful roll, expiry and collection. Consumption uses the existing optional
`eat.wav` instruction; actual playback and the effect's original online visual
presentation remain unverified.

Mature trees use `range = floor(rarity / 4)`, apply the same low-rarity scaling,
then enforce a minimum range of two. The reward is a uniform integer from zero
through `range - 1`. Rarity 999 and gemless flags on either seed or fruit suppress
gems. The reference's default generated seed has farmability one; this does not
establish the online game's complete server-only farmability table.

For example, an ordinary rarity-87 Chandelier in the gem branch produces
0–20 gems, plus the independent possible bonus. Its mature tree produces
0–20 gems. Live handlers supply independent entropy. Pure staging fixtures
default to zero gem rewards unless explicit reward samples are provided.

[World::DropGemsOnTile](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L3348)
adds the generated value to existing gems in the source tile. The server splits
that sum greedily into denominations 100, 50, 10, 5 and 1, reuses existing object
IDs and coordinates, removes surplus objects, then allocates missing objects.
Tile membership uses the sprite center `(x + 8, y + 8)`. New sprite origins use
the reference's tile-origin-plus-eight position and
[integer scatter](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Utils/GrowUtils.cpp)
of X `[-7, 6]` and Y `[-11, 10]`. Zero new gems leave existing objects alone.
The local persistence format accepts sprite origins down to -8 on either axis,
so top-row scatter can save at Y -3 with its center still inside the world.
These signed floats survive map serialization, restart and ordinary collection.

Tile removal and the complete object list form one isolated world after-image.
Object capacity, exhausted IDs or invalid entropy reject without changing the
live world. Saves complete before tile and object packets are published.
Tea Basket transfers fruit/seeds to inventory, while gems stay on the ground;
its player state and the world share the existing durable journal. A rejected
gem stage also cancels that inventory transfer. Repeated punches on an empty
tile cannot reroll the reward. Collection uses the existing journaled balance
transfer and collector-aware packet ordering described in
[object pickup](object-pickup.md).

Tests cover rarity boundaries and exclusions, denomination conservation,
existing-object compaction at capacity, scatter validation, exhausted IDs,
Tea Basket rollback and real failed writes. The native ENet integration uses
deterministic entropy only in its throwaway child process to verify exact gem
modify/delete/spawn results, repeat punches, restart and collection. It opens
no game window and plays no audio. Native rendering, animation and sound
playback remain unverified; the server relies on native tile/object feedback
without adding a duplicate sound instruction.
