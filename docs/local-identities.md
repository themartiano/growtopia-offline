# Local identities and shared world storage

The storage foundation supports separate local players in one state directory.
Login selection, concurrent avatar routing and lock invitations are still being
implemented; the server currently uses the legacy player (user ID 1).

`LocalIdentityRegistry` records stable positive user IDs in
`local-identities.json`. Local handles contain 1–32 ASCII letters, digits,
underscores or hyphens; lookup ignores case and surrounding whitespace. These
are local profile handles, not online authentication or official GrowID rules.
The first registered handle receives user ID 1, preserving the existing player
save and world ownership. Later identities receive new IDs and never clone the
legacy inventory. Invalid or corrupt registry data produces an error instead
of silently replacing mappings. Allocation reloads the committed registry and
publishes it through a flushed, atomic file replacement.

`LocalSandboxStore.forPlayer(userID)` selects player-owned storage while sharing
the world's cache. User ID 1 retains the existing files directly in the state
directory. Other profiles use `players/<userID>/`. Inventory, clothing, gems,
profile and controls, respawn, firefighting progress, temporary effects,
favorites, wardrobe, animation/title preferences and transmutation links all
follow the selected player. Worlds and the local event schedule remain shared.
World commits update cached worlds in place so another store's references stay
current.

World/player transactions retain one shared journal, preventing a later shared
world transaction from overtaking an unrecovered write. Schema 1 and 2 journals
continue to belong to user ID 1. New nonlegacy transactions use schema 3 with a
validated `playerUserID`, plus optional temporary effects. Recovery writes the
journal's player regardless of which store performs recovery. Startup recovery
must happen before loading worlds, as before. Player selection alone does not
make concurrent server processes writing the same directory supported.

Tests exercise stable/case-insensitive ID allocation, registry write failures,
legacy save preservation, separate balances and preferences, shared worlds and
events, and interrupted transactions at journal/world/player writes for both
legacy and nonlegacy identities. Recovery checks include effects isolation,
invalid actor IDs, malformed schemas, refusal to overtake a pending transaction
and idempotent replay. Existing store and transaction tests also run against
this implementation.

Storage checkpoint validation: all 851 unit tests passed, along with the native
legacy weather/save/journal migration regression. The additional skin, clothing,
settings, respawn and firefighting isolation assertions passed in the focused
player-store run.

Lock creation now accepts the acting `playerUserID` through basic, owned and
rectangle placement instead of writing owner ID 1. This covers all 25 placeable
locks, including the one-item My First World Lock stack. Invalid owner IDs fail
without mutation or inventory consumption, and another player's area locks
prevent World Lock capture. Door Mover also accepts the acting ID and still
requires ownership rather than listed/public access. These helper changes keep
the legacy default for existing callers; session wiring must pass the actual ID.

Ownership checkpoint validation: all 856 unit tests passed. Focused native
ordinary-placement and Door Mover regressions also passed. Actor tests cover
serialized/reloaded ownership, inventory isolation, area-lock capture denial,
creative rectangle ownership and Door Mover's persisted inventory charge.

Remaining runtime work: bind stores and permission checks to authenticated local
sessions, distinguish persistent user IDs from avatar IDs, reject duplicate
profile sessions deliberately, route shared-world changes between avatars, and
implement owner-issued lock invitations with acceptance and revocation. GUI and
audio behavior are not established by these storage tests.
