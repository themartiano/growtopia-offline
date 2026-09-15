# Local identities and shared world storage

The server supports separate local players in one state directory. A proven
loopback connection selects its profile through the native `tankIDName` login
field. Player files are loaded and repaired only after that selection. A second
connection using an already connected profile is rejected before loading another
copy of its state. The [launcher profile picker](launcher-profiles.md) can select
an existing handle or create a new one without rewriting the client save.
[Lock invitations and owner revocation](lock-invitations.md) now work through
the native lock editor and self-Wrench dialog.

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
the legacy default for existing callers; the live session now passes its actual
ID to placement, lock permissions, doors, pickups and interactive transfers.

Ownership checkpoint validation: all 856 unit tests passed. Focused native
ordinary-placement and Door Mover regressions also passed. Actor tests cover
serialized/reloaded ownership, inventory isolation, area-lock capture denial,
creative rectangle ownership and Door Mover's persisted inventory charge.

Each admitted connection gets an available runtime avatar ID. Native spawn
messages carry that ID separately from the persistent user ID. Joining players
exchange remote spawn, clothing and character-state messages; movement replaces
the client's claimed avatar ID with the server's assignment. Travel and
disconnect remove the old avatar from observers. Item recovery and collection
effects identify the actual recipient. Changed tile records reach all observers;
unchanged rejection/resync records only reach their requester. Clothing, skin,
name and title updates reach other avatars in the world. Changing a display name
preserves the profile handle in `SetHasGrowID`, so reconnecting does not select a
new inventory accidentally.

Remote spawn framing follows
[GTopia's player spawn data](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp)
and its world join flow: only the player's own spawn includes `type|local`.
Native movement and removal are also corroborated by the pinned community
implementations. This is interoperability evidence, not proof of original-game
visual fidelity.

The launch gate rotates the private startup proof after admitting a connection.
Each proof still authorizes only one pending ENet connection; a consumed proof
cannot admit another client. The next launcher reads the fresh proof from the
private state directory. A pending ticket cannot be replaced by renewal.
Diagnostic `--probe` mode continues to log packets without loading a player or
creating a gameplay avatar.

`npm run test:integration -- --local-identities-only` checks two simultaneous
protocol clients, owner/public access, shared tile updates, conserved Drop and
collection, separate gems/clothes/skin/profile state, invalid avatar claims,
duplicate and prelogin actions, travel/disconnect/reconnect, and a restart where
user ID 2 receives avatar ID 1. The 858-test unit suite also passes.

Runtime checkpoint validation: all 106 groups in the full native run passed.
The expanded identity checks (invalid handles, fresh-profile defaults and native
skin/name updates) and the new probe regression also passed separately. The
suite contained 107 native groups at that checkpoint; no GUI or audible
playback was involved.

[Shared tile damage](shared-tile-damage.md) now combines local players' punches.
Remaining runtime work includes remote Spotlight selection, broader multiplayer
effects and specialized item permissions. The launcher picker is implemented
but its rendered dialogs and original-client end-to-end flow need GUI verification. Rendering and audible playback remain unverified.
