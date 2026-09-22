# Ordinary food consumption

Milk (868), Bread (950), Blueberry Muffin (958), Apple Pie (966), Cheeseburger
(968), Burrito (1580), Harmony Mooncake (1058), Peace Mooncake (1094), Longevity
Mooncake (1096), Prosperity Mooncake (1098) and Tangyuan (1374) now use the shared
consumption path.

These IDs have zero-duration `consume` entries in the pinned
[GTPS3 mapping](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L90).
Its [consumption handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L22846)
uses a YUM bubble, eating sound and flight toward the clicked player. The private
catalogue corroborates their IDs, consumable type, stack capacity and ordinary
food descriptions. This is reference-server evidence, not an official-server
capture. Unmapped foods are not assumed equivalent: Coffee, Egg Benedict and
Dangerous Pineapple have separate effects or outcomes.

Inventory activation consumes on the requesting player. Direct use selects a
connected avatar overlapping the target tile in the same world, prioritizing
the giver when avatars overlap. Guardian blocking, missing ownership and empty
targets reject without debit or XP. One base consumable XP is credited to the
giver, following the existing [XP policy](player-xp-evidence.md). The recipient's
saved state does not change and no timed power or love action is added.

Inventory debit, XP and profile level share a world/player transaction. After
commit, observers receive the recipient's bubble and the verified mode-5 flight
from the giver's position. Eating sound cues honor each observer's sound setting.
The native codec uses a single-item quantity, rather than GTPS3's giver-ID value
in that field. Original-client rendered motion and audible fidelity are unverified.

All 1,006 unit tests pass. Native `--ordinary-food-only` checks every listed item
through both entry points, Guardian/air/exhaustion rejection, giver XP and debit,
unchanged recipient save, recipient-attributed bubble/flight/eating cue, mute
and absence of a love action. A forced save failure emits no success feedback;
restart completes its debit and XP once, and another restart grants no more XP.
The existing native consumable-XP group also passes after sharing the handler,
including temporary effects and Cuddly Bunny multiplayer, sound and recovery.
The full regression frozen at `1edb911` predates these additions.

No game window or audio playback was used.

The five seasonal-food additions also have zero-duration `consume` mappings in
the pinned source (World.h lines 92–109). Their catalogue records confirm type 8
and stacks of 200. The mooncake descriptions additionally identify Laboratory
and E-Z Cook Oven recipes; the shared [combining implementation](chemical-combining-evidence.md)
now supports the sourced exact-quantity subset.
Consumption support does not establish full Harvest Festival or winter parity.

The expanded native group passes all eleven foods and their cumulative 22 XP
awards, followed by the interrupted-save recovery case. Its animation and sound
waits now match the recipient avatar: a delayed self-use cue previously matched
the following feeding check and caused a fixture failure. All 1,006 unit tests
pass. The active full regression at `4c56ff7` predates both these additions and
the recipient-bound wait correction.
