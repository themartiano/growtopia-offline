# Seed support

Normal owned type-19 seed placement and seed-on-tree splicing now require a
collidable tile immediately below. The shared placement transaction checks this
before invoking the tile mutation or consuming inventory. Missing support gives
a local explanation and a tile resynchronization, with no success sound or
inventory debit. Restoring support permits a later valid request. Magic Egg
placement and splicing use the same support helper.

The pinned GTopia [planting handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L2510)
checks `CanPlantTreeHere` before planting or splicing.
[WorldTileManager](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/WorldTileManager.cpp)
checks the tile immediately below; [TileInfo::IsCollidable](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileInfo.cpp#L190)
uses the displayed foreground, falling back to background when foreground is
empty. Collision type 0 and One-Way Block type 5 do not support planting.
Wooden Platform type 2 does. Type 4 supports while off; type 9 supports while
on, using flag `0x40`. Unknown catalogue entries and out-of-world coordinates
are rejected locally rather than treated as reliable support.

Existing trees are not erased when support is removed. This check governs the
next planting/splicing action. Explicit creative placement commands keep their
existing role. Growth timers, reward rolls, the 951-recipe splice catalogue and
successful-use transactions remain unchanged.

Unit checks cover empty/noncollidable tiles, Dirt, Wooden Platform, One-Way
Block, foreground precedence, background fallback, conditional collisions,
invalid positions, untouched inputs and support removal/restoration before a
splice. Existing owned seed and splicing fixtures now provide real support.
Native checks cover supported Dirt/Platform/Dragon Gate placement, rejected
empty/Door/One-Way/open-gate placement, unchanged supplies and absence of success
sound instructions on rejection. A failed unsupported splice succeeds after
placing support. Inventory, trees and support survive restart.

Run `npm run test:integration -- --seed-support-only`, also included in the full
native suite. These are headless packet checks, not rendered/audio verification.
Collision type 9 is covered by the pure helper tests; its type-45 hazard items
(including Evil Eye) still lack native placement/extra-data support. The focused
fixture asserts successful support-block creation to avoid mistaking a missing
fixture for a collision failure. Hazard state/rendering and broader per-item
planting exceptions remain to implement or verify.
