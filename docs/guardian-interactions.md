# Guardian Pineapple interactions

Guardian Pineapple (3616) now follows ordinary permission, damage and backpack
recovery rules. The former early-return handler made it unbreakable and let
private visitors toggle world-wide consumable protection. It also toggled on
every hit, unlike the installed client's special handling for this item.

A healthy surviving hit toggles ON. Further punches accumulate damage without
changing protection until four seconds of inactivity restore the block. Its
180 durability requires 30 Fist hits or 23 Pickaxe hits. The server saves a
cloned world before publishing a toggle, then emits native type-8 damage
without a tile replacement that would reset the client's cracks. The client
applies the same healthy-hit exception. Final and creative instant hits enter
the shared atomic recovery transaction without an intermediate toggle.

The catalogue's AUTO_PICKUP property returns exactly one Guardian to the
backpack. Capacity failure preserves the block, settings and active protection;
success removes it, permits consumables again, and releases the existing
one-Guardian-per-world placement restriction. No ground items or gems belong
to this recovery path.

Covering world/area lock and Builder rules govern damage. Public use permits
toggling without granting destruction or settings access. Fire Hose cannot
damage Guardian, including with creative instant break; a damaged Guardian
still waits for Restore before it can toggle. Fire extinguishing takes priority
over toggling and uses the shared journaled firefighting progress/reward path.

The shared `boombox_edit` Wrench editor exposes public use and Silenced for this
editable type-12 item. Opening changes no state. It requires covering-lock edit
access, validates context and checkbox values, and rejects cancellation,
replay and visitor escalation. ON, facing and protection remain independent
of public and silence settings. These flags survive restart. Guardian has a
separate punch planner and does not join the 131 always-toggle mechanical
items; its editor brings the editable family to 143.

## Evidence and limits

The private catalogue supplies type 12, flags `0x20b`, durability, Restore and
`audio/mp3/scary1.mp3`. Its description says the active item prevents anyone
from using consumables. The existing shared type-8 consumable gate is retained
for both inventory activation and tile-targeted use.

Read-only ARM64 disassembly of the installed v5.55 executable establishes the
healthy-hit exception. SHA-256:
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
In the damage routine `0x100a8ef94`, catalogue damage is accumulated and the
Restore deadline refreshed. The type-12 branch explicitly checks IDs 4884 and
3616 at `0x100a8f098` and `0x100a8f0a0`. At `0x100a8f0a8`, a total exceeding the
current hit skips the ON toggle at `0x100a8f0cc`. Generic type-12 behavior must
therefore not be applied to Guardian without this exception.

[GTopia's damage handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileInfo.cpp#L219)
combines type-12 toggling and damage; the exact-client exception refines it.
[GTPS3's toggle handling](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L18340)
separates public use from damage and explicitly registers active Guardian
protection. Its consumable owner/admin exemption is not copied because it
conflicts with the installed item description. The editor mapping follows
editable type-12 metadata and the shared audio-editor reference; its exact
Guardian-specific layout still needs original-game comparison.

No GUI or audible playback is certified by these checks. Native sound selection,
Silenced playback, equipped-hand presentation, multiplayer and the remaining
jammer/generator rules still need verification or implementation.

## Verification

Unit tests cover both complete damage sequences, immutable planning, the exact
Restore boundary, covering permissions, public-use-only behavior, Fire Hose,
instant break, capacity rejection, protection and uniqueness after removal.
All 143 shared editor mappings round-trip settings and reject malformed replies.

`npm run test:integration -- --guardian-only` checks native damage and recovery
packets, continued protection through partial damage, tool and permission
variants, Restore, Hose use/extinguishing, full backpack rejection, subsequent
consumable use and replacement placement, settings and restart persistence.
Existing spray, paint/glue, water, Door Mover and Cuddly Bunny tests now use
normal damage controls and wait for Guardian Restore when re-toggling. The
full integration suite includes this group.

Checkpoint validation: 842 unit tests and all 105 native integration groups
passed. Rendering and audible playback remain unverified.
