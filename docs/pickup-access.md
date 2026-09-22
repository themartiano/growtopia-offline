# Pickup collision, reachability and protected displays

The live server now checks world geometry before crediting an item or gem.
A valid UID, distance and pickup token are insufficient when the destination is
solid, no cardinal route reaches it, or a protected display requires lock access.
Rejected requests leave the object, inventory and gem balance unchanged.

The destination comes from the object's sprite center (origin plus eight pixels),
including negative origins at map edges. The route starts at the server's saved
avatar position; a request claiming to stand beside an enclosed object cannot
substitute its own starting position. Opening a route changes admission on the
next request. Full and partial collection retain the existing journal, collector
packet ordering, stack limits and replay handling.

## Passage rules

- Ordinary solid blocks reject destination pickup and route traversal.
- Air, non-colliding foreground/backgrounds and one-way blocks permit passage.
- Platforms and jump-down blocks can occur along a route but are not valid
  pickup destinations, following the reference's separate destination/route checks.
- Collision-if-off and collision-if-on tiles use their live on flag. This includes
  the prior closed-chest protection.
- Normal gateways admit lock owners, listed players, public areas or gateways
  explicitly opened to the public. Covering area locks take precedence. Builder
  build/break restrictions do not turn passage access into a building action.
- Display Box (1422) and Transmatter Field (2488) require direct access to the
  covering lock, or an unlocked tile. Public world access alone does not grant
  pickup from either display. This check applies to gems as well as items.

Gateway permissions are cached by covering parent only within one request, so
a later lock edit cannot reuse stale access. A 20,000-tile gateway stress test
verifies one world-lock scan and fresh results after access changes.

The route search visits each tile at most once and stays within the supported
200-by-100 world bounds. It can find a route around an obstacle; it does not
require a straight line or permit diagonal corner cutting. This is reachability
validation, not a server-side avatar movement simulation.

## Evidence and limits

[The pinned GTopia pickup handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/ObjectActivateRequest.cpp#L25)
checks object-center destination collision, direct access to the two display
items, and a route from the player's world position before inventory or gem
credit. The catalogue descriptions independently specify direct lock access
for both display items.

[Its cardinal route search](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L1231)
calls collision with platforms ignored. The [player collision helper](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L1361)
contains explicit gateway and platform branches, but an earlier general-solid
return makes those branches unreachable. Local passage follows those explicit
branches rather than that contradictory early return. This is an inference of
the intended rule, not proof of the live service's exact implementation. The
catalogue and ordinary entrance behavior corroborate access-dependent gateways.
The reference's route search also lacks a visited set; the local search completes
the finite graph instead of copying its arbitrary 350-iteration cutoff.

The current base on/off state of Adventure Barrier, Adventure Idol Gate and
Adventure Tomb Gate is respected. Their per-player reversals and key/quest state
remain unfinished. VIP Entrances now use their native owner/list/public predicate
for destinations and routes; see [VIP evidence](vip-entrance-evidence.md).
Guild, faction, friends, Storm Cloud and other special
passage rules need their own complete player-state integration; unimplemented
special collision types currently preserve the object by rejecting that passage.
This does not claim those families are complete. Original-client presentation,
movement prediction and pickup-range fidelity remain unverified.

The low-level object transaction helper still accepts deliberately geometry-free
object models used in isolated tests. Any supplied world geometry is checked.
The actual server passes `requireWorldGeometry: true`, so missing geometry cannot
bypass the live pickup boundary. The existing distance/token checks are retained.

## Verification

`test/object-pickup-access.test.mjs` verifies item/gem conservation, solid and
on/off destinations, detours, sealed enclosures, cardinal-only traversal,
platforms, gateway roles and area precedence, protected displays, sprite-center
edges, invalid identity and required geometry. Existing chest pickup tests still
pass through the shared check.

`npm run test:integration -- --pickup-access-only` exercises actual subtype-11
requests, denied requests with no inventory/object packets, normal collector
packets, both display families under owner/listed/public/private roles, platform
routes, gateways, forged request positions, opening a sealed route, replay and
restart persistence. The full native regression includes these scenarios.
