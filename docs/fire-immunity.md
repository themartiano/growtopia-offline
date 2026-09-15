# Pocket Lighter target protection

The lighter's catalogue description explicitly permits use on tiles the player
does not own. Lock access is therefore not an ignition prerequisite for an
ordinary dry block.

Ignition now rejects the displayed tile's Door, User Door, Bedrock, Portal,
Checkpoint, Sun Gate, Lock, Team and Adventure Reset types, plus Ultra Pinata.
The displayed layer is foreground when present, otherwise background. An
ordinary block directly beneath a Checkpoint or Team item also rejects ignition.
The upper map boundary never wraps into another row.

These rules follow the pinned
[GTopia TileInfo::IsFlammable](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileInfo.cpp),
[Pocket Lighter handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp),
and [item type definitions](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Item/ItemUtils.h).
They are compatibility evidence, not a capture of the current online server.

Rejection precedes inventory debit, world mutation and particles. Tests exercise
every catalogue item in the protected families, checkpoint/team foreground and
background selection, the top boundary, and ordinary ignition in another
player's locked world. Native regression checks unchanged saved state, retained
lighters, explanatory console replies and absent effects for protected targets.

Existing wet/burning/empty rejection, the 150-fire cap and atomic combustion
remain. Fire spread/timing, Firehouse automation, elemental egg transformations,
XP/achievements and original-client presentation remain unfinished. Exact access
rules for other targeted consumables still need item-specific evidence.
