# Object pickup, capacity and native feedback

Ordinary item pickups fill available backpack space up to the pinned
catalogue's stack limit (at most 200). For example, a player holding 190 Signs
who collects a 37-Sign object receives 10; a 27-Sign object remains in the world.
A full backpack stack rejects collection without changing anything. The
existing inventory-entry limit still applies when introducing a new item type.

The partial-pickup reference is
[GTopia ObjectActivateRequest](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/ObjectActivateRequest.cpp#L50),
with available space calculated by
[PlayerInventory::GetFitItemCount](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Player/PlayerInventory.cpp#L259).
The original object ID is retired; an uncollected remainder gets a fresh ID
at its sprite-center tile's origin plus `(8, 8)`. It is not merged into nearby
objects. The selected placement rule follows GTopia; GTOSLatest also supports
partial pickup, but uses different remainder coordinates and a historical
250-item capacity that is not adopted here.

The world object list, monotonic ID counter, and player inventory are committed
in one existing journaled transaction. Only then does the server publish:

1. Subtype 14 collecting the original object: collector NetID at wire offset 8,
   signed `-1` at offset 12, and original object UID at offset 24.
2. A normal subtype-14 spawn for any remainder.
3. The authoritative inventory snapshot, or `OnSetBux` balance for gems.

The packet order matters. The read-only v5.55 macOS client with SHA-256
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`
compares the collector field with the local avatar at `0x1007f9800` and
uses the original object's count for local feedback at `0x1007f981c`.
Its gem path reads the value at `0x1007f9854` and updates the displayed balance
at `0x1007f9860`. Its item path reads the count at `0x1007fa4ac` and calls
inventory credit at `0x1007fa4b8`. Sending the authoritative snapshot first
would allow that subsequent local credit to change it again. The auxiliary
`-1` field does **not** suppress this local credit.

Collector-aware deletion is separate from ordinary deletion used by merging
or cleanup, which has no collector. The client creates the collection flight
and credits its HUD, but the inspected modern HUD callback does not request a
gem sound. Since the September 21 correction, each successful gem-object pickup
also sends one collector-only `OnPlayPositioned` cue for `audio/gem_pickup.wav`,
after durable credit. Rapid separate pickups each retain their cue; one 50-gem
object does not emit 50 overlapping sounds. The player's `feedbackSounds` setting
suppresses the explicit cue. Native animation and actual audio playback remain
unverified because testing does not launch the GUI. See
[gem feedback evidence](gem-feedback.md).

Fish remain indivisible and one per species in the backpack. Gems remain an
all-or-nothing balance transfer: overflow rejects the complete object instead
of discarding excess value. An exhausted UID counter rejects partial pickup
without mutation because its remainder cannot be represented; full pickup
needs no new UID. A partial pickup can replace an object even at the local
world-object limit, since it removes one and creates one.

Tests cover conservation, whole and partial transfers, fresh remainder IDs and
coordinates, stale requests even after freeing backpack space, full world
capacity, UID exhaustion, actual journal/world/player write failures, and
idempotent recovery. Native ENet tests verify packet fields/order, amounts,
replay, restart persistence and later collection of the saved remainder.
Static tests pin the relevant private-client instructions. This establishes
the implemented server/protocol behavior, not current online-service parity.
