# Owned Door Mover

A successful normal use consumes exactly one Door Mover (1404). The last device
is removed from the backpack. The existing four-cell entrance/footing relocation
and the inventory debit are committed in one world/player transaction before
inventory updates, map reload or player arrival messages. A failed write leaves
the old entrance and supply intact; retry commits both.

Canonical catalogue checks, owned supply, Guardian protection, World Lock
ownership, two empty destination foreground cells and a supported source
entrance are required. Rejected requests preserve inventory and world state.
The existing safe treatment of missing, duplicate or alternate entrances and
modified/permanent footings remains unchanged. Background/water state and area
ownership repair continue through the existing move planner.

The [Door Mover reference](https://growtopiawiki.com/w/Door_Mover) preserves the
store description identifying a single-use device. It also documents consumption
on a successful move and relocating players to the new entrance. The pinned
Gurotopia relocation handler returns before its common consumption code; normal
local use no longer reproduces that free-device behavior.

Unit tests cover last-item and multi-item supplies, invalid counts, duplicate
targets, ownership and Guardian rejection, unchanged inputs, transaction failure,
retry and restart. Native checks cover the inventory messages, both successful
uses from a two-device stack, rejected duplicate and exhausted requests, Guardian,
the relocated spawn, retained gems and complete world/player persistence after
restart. Run `npm run test:integration -- --door-mover-only`; this scenario is
also part of the full native suite.

These checks use the isolated headless ENet client. Exact transition visuals,
audio playback, alternate entrance behavior and multiplayer identity/access
coverage remain unverified. Local console wording is not an online UI capture.
