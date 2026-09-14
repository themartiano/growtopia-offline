# Native inventory drop placement

The native inventory action now uses the player's latest movement-facing bit
instead of the creative `/drop` command's fixed two-tile offset. The server
checks the destination both before opening the quantity dialog and after the
player confirms it. A move, turn, tile change or new object can invalidate the
destination while the dialog is open without consuming inventory.

The compatibility reference is GTopia commit
`caaddd843efc5e8b295979a7dd3eb5eb9f005202`:

- [GamePlayer::DropItem](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp#L1090)
  chooses the 20x30 avatar's center, offsets it 24 pixels in the facing
  direction, adds scatter, checks collision and a 20-object limit, rejects
  the white Main Door, and clamps the chosen point 2–29 pixels into its tile.
- [GetRandomPlayerItemDropOffset](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Utils/GrowUtils.cpp#L14)
  uses integer X scatter −7 through 6 and Y scatter −3 through 2.
  [RandomRangeInt](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Math/Random.cpp#L37)
  includes both endpoints. The offline implementation uses `crypto.randomInt`
  with an exclusive upper endpoint adjusted accordingly.
- [TileInfo::IsCollidable](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileInfo.cpp#L190)
  checks the displayed foreground, or background when no foreground exists.
  Collision types 0 and 5 pass; types 4 and 9 depend on tile flag `0x40`;
  other types block drops. This is separate from player movement permissions.
- [World::DropObjectOnTile](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L3400)
  converts the center-relative offset to an object sprite origin eight pixels
  before the chosen point. That conversion is included, not just the caller's
  intermediate coordinates.
- [WorldObjectManager::GetCounfOfObjestsInRect](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/WorldObjectManager.cpp#L154)
  counts object positions, regardless of item or stack size. Adjacent tiles
  do not count against the destination's limit.

Rejections send a native talk bubble with the
[reference's argument layout](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Packet/VariantPacket.cpp#L113)
(`OnTalkBubble`, unsigned avatar ID, message, unsigned 0, unsigned 1) and a
console message. They send the reference's `cant_place_tile.wav` sound
instruction when feedback sounds are enabled. The existing journal still commits inventory
and world together before publishing a successful drop. The rejection sound
asset exists in the installed read-only client; no playback was performed.
Creative `/drop`
continues to create a free copy at its explicit sandbox position.

Unit tests cover facing, all scatter endpoints, sprite-origin conversion,
tile boundaries, collision types 0–13, foreground/background precedence,
switched blocks, Main Door rejection, and the 19/20-stack boundary. Native
ENet tests cover moving and turning after opening the dialog, blocked and
crowded rejection, unchanged saves, outgoing sound instructions, successful
twentieth-stack creation, and collecting the result back into inventory.

## Merging and overflow

Native inventory Drop now implements the ordinary-stack merge pass from
`World::DropObjectOnTile`. It finds matching item IDs by sprite **center**
(`x + 8`, `y + 8`) inside the destination tile, which is distinct from the
origin-based 20-object admission check. Existing non-stacking objects are
excluded. Candidates follow the offline world's persistent UID order.

The pass fills its current base stack up to the catalogue capacity, subtracts
the transferred units from the next object, and advances the base when full.
Surviving objects keep their UID and position. Zero-count objects are removed;
only a leftover new stack increments the UID counter, appearing at tile origin
plus `(8, 8)` as in the reference. A complete merge needs no free world-object
slot or UID. An overflowing result that cannot allocate either rejects the
whole transaction without changing its source stacks or inventory.

The server journals inventory and all object after-images together, then emits
native subtype-14 delete, modify (`netID = -3`, UID at packet offset 12), and
optional spawn packets. It does not send a second sound command for merging;
the native client owns object-update feedback. Tests exercise complete merges,
compaction of several existing stacks, capacity/UID limits, overflow coordinates,
object identities, crash recovery, native packet fields, replay and restart
pickup. Rendered animation and sound playback have not been tested.

This is a pinned community compatibility model, not a current online capture.
Fish counts encode weight and remain separate. The pinned
[GTOSLatest object-pickup handler](https://github.com/zKaan/GTOSLatest/blob/d2108f6e6c60f69f6e02cf1ae4cff98b375352bf/Main.cpp#L17475)
explicitly rejects pickup when the player already holds that fish species,
before checking ordinary stack capacity. The offline reward-credit helper now
enforces this rule, so it cannot turn a held 37 lb fish and a dropped 21 lb
fish into a 58 lb fish. Rejection preserves both records and emits the native
`Item maxed` talk bubble. Another species remains collectible. After the held
fish is dropped or trashed, pickup transfers the ground fish's original
weight; restart and replay tests exercise these cases. Fish Info labels the
entry as one fish plus its weight in pounds. Creative grants can still choose
an explicit weight; catch generation, species-specific weight limits, training
and tank interactions are not established by this change. No attempt is made
to infer separate fish from an already-saved weight produced by the old bug.

Non-stacking objects now retain flag `0x04` through world saves, loading,
map footers and spawn/modify packets. The pinned
[WorldObjectManager.h](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/WorldObjectManager.h)
defines `OBJECT_FLAG_NO_STACK = 1 << 2`; its
[serializer](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/WorldObjectManager.cpp#L4)
includes the flag byte in both database and network records. The merge pass
skips flagged objects. The separate `DIRTY` bit is cleared before modification
packets in `World::DropObjectOnTile` and is not accepted as persistent state.
Unknown flag bits remain rejected.

The spawn helper accepts an explicit non-stacking flag; ordinary inventory
and creative drops still default to zero. Both existing flagged objects and
new flagged spawns bypass merging. Existing schema-4 saves remain readable;
no migration or flag is inferred for old objects. Unit tests check accepted
and rejected flags and native byte positions. The native integration suite
loads a flagged fixture, drops ordinary items into the same tile, restarts,
checks the complete map footer and collects the original flagged object.
This does not establish which additional gameplay reward generators should
set this flag or verify rendered feedback. Partial pickup retains the existing
reference behavior of replacing the remainder with a fresh ordinary object.

Tree fruit/seed and ordinary block-break rewards now use the same merge pass.
The pinned `World.cpp` invokes `DropObjectOnTile(..., true)` for harvested fruit
and seeds (lines 2748 and 2760) and block/seed break drops (2865 and 2870).
Loot staging returns the final new, modified and removed object records so
native subtype-14 packets match the saved world. Complete merges can succeed
with no free object slot or UID. If a later reward cannot fit, the entire tree
or block transaction is rejected; earlier staged merges never touch live state.
Non-stacking objects and fish remain separate. Unit tests exercise compaction,
capacity/UID exhaustion and rollback after a successful first merge. Native
tests check harvest and break modify/delete packets, unchanged non-stacking
objects, no unnecessary new UIDs and a complete map footer after restart.
Existing reward quantities and scatter policy are unchanged; their remaining
fidelity limits are separate from merging.

Merging for other spawning actions, Magic Egg absorption, and object decay
remain unimplemented.
Persisted sprite origins now admit the eight-pixel border before the top/left
edge. For example, an avatar at (16, 0) facing left with zero scatter drops an
object at (-6, 7); its center remains inside tile (0, 0). Staging and save/load
validation use the same lower bound before and after float32 conversion.
Coordinates below -8 remain invalid. Existing right/bottom coordinate limits
are unchanged so prior schema-4 saves remain readable without migration.
Pickup requests still describe an in-world avatar position; the object can be
partially outside the edge. Tests verify native signed spawn/map floats,
merging by center, restart, inventory debit and later pickup. Visual placement
and actual sound playback remain unverified.
