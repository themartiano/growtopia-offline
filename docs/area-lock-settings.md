# Area-lock coverage settings

Small, Big, Huge and Builder's Locks expose **Ignore empty air** in the owner's
lock dialog. The setting is bit `0x01` of the saved lock settings byte; all other
bits and access entries are preserved. Saving the checkbox does not move the
existing boundary. **Re-apply protected area** commits the submitted settings
and recalculated coverage together, then sends changed tiles and the area-lock
visualization packet. Cancellation, malformed values and nonowner replies
cannot change settings or coverage.

With the option enabled, the existing cardinal flood fill admits only connected
tiles with foreground or background. Empty tiles stop propagation, even when
they have water or glue flags. Background-only tiles can form bridges. Detached
blocks across an empty gap are excluded, and an isolated lock protects no child
tiles. With it disabled, the normal capacities remain 10, 48, 200 and 200.

Saved boundaries are authoritative until explicitly reapplied. Breaking a
bridge does not automatically release the empty tile or the far side of the
boundary, and entering/restarting the world no longer recalculates the shape.
Entry validates parent references, removes references to missing/non-area locks,
self-parenting, protected tiles and over-capacity entries, and preserves valid
parents. It does not fill missing coverage. Door Mover likewise preserves
unrelated boundaries. Explicit creative bulk edits retain their existing repair
and recalculation behavior.

The pinned GTopia [settings definition](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileExtra.h)
defines the ignore-empty bit. Its [tile manager](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/WorldTileManager.cpp)
rejects empty displayed tiles and requires cardinal connectivity to the lock or
an already claimed tile. The [new-player guide](https://growtopiaguides.weebly.com/newbie-guides.html)
describes checking the option and using Re-apply to protect connected structures.
The local right/down/left/up breadth-first tie order is retained; exact current
online coverage ordering, all protected tile exceptions, rendered boundaries
and dialog layout remain to verify.

`test/area-lock-settings.test.mjs` covers every area-lock family, foreground and
background connectivity, isolated locks, settings-bit preservation, cancellation
and malformed fields, saved coverage, parent validation, failed save/retry and
Door Mover. `npm run test:integration -- --ignore-air-only` exercises Save,
Re-apply, a broken background bridge, both setting values and repeated restarts
for all four families. The scenario is also in the full native suite. Packet
checks do not prove the rendered boundary or checkbox appearance.
