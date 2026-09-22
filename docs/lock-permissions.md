# Ordinary lock permissions

The shared permission resolver now governs normal owned placement, generic Fist
removal and mature-tree harvesting. It resolves the target lock itself first,
then a valid area-lock parent, then the world lock. Area-lock permissions take
precedence over world ownership, public state and access lists.

Owners and positive user IDs in the saved access list can build and break.
Public locks permit ordinary building and breaking by other players. Negative
music-tempo entries in legacy access lists are never treated as players.
Public catalogue blocks retain their public break exception. Builder's Lock
uses settings bit `0x40` for build-only and `0x80` for limiting admins, with
owner exemption and the existing public/access distinction. Listed admins with
limits enabled follow the selected build-only/break-only action, rather than
losing both actions. The [Builder controls](builder-lock.md) document the full
ordinary permission matrix and its evidence.

Lock removal, placing a background behind a lock and lock settings require its
owner. Public or listed access does not authorize placing additional locks in
the controlled area. Placing a world lock also rejects other players' existing
locks anywhere in the world. Nonowners get a lock dialog without the public
checkbox. Listed players can remove their own access from that lock. The
mutation handler independently rejects forged settings or area-reapply replies. Successful settings still use the existing staged save.

These rules follow the pinned GTopia [tile handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileChangeRequest.cpp),
[parent-lock resolution](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/WorldTileManager.cpp)
and [access/settings definitions](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileExtra.h).
The [lock category reference](https://growtopiawiki.com/w/Lock_%28block_category%29)
distinguishes owner-only control from ordinary access. The [Garbage reference](https://growtopiawiki.com/w/Garbage)
documents public-block breaking and the Builder's Lock build-only exception.

Unit tests cover owner/admin/public/private cases, area precedence, negative
entries, new-lock restrictions, Builder settings, public blocks, and rejected
placement/break/harvest without debits or after-images. Dialog tests verify
owner-only public changes and reapplication without changing the input world.
`npm run test:integration -- --lock-permissions-only` uses isolated worlds
owned by other IDs to exercise the real native local avatar's private, public
and access-list paths. It checks ordinary block/tree changes, area overrides,
protected lock operations, read-only dialogs, forged replies and restart.
The scenario is also included in the full native suite. It now uses normal
durability: authorized Dirt removal takes its normal hit count, while the first
unauthorized hit receives an unchanged tile reply. It also checks water edits
for listed players, public-only refusal, area precedence and the exception
allowing any supplied player to extinguish fire. Paint and glue now require
owner/listed/public permission, including area-lock precedence; see
[finish coverage](tile-finishes.md) for remaining special-lock verification.

This is not complete lock or multiplayer parity. The active avatar remains
local UID 1. Inviting/accepting access, multiple local profiles, exact online
dialog layout, permissions on specialized punch/wrench and
consumable handlers, VIP/other per-item rules and admin lock-placement options
remain to implement or verify. Ordinary break permission is now checked before
damage accumulation. The
first rejected hit clears local break progress and resends the unchanged tile
to reset predicted cracks; rendered lock boundaries and the visual reset still
need GUI review. Explicit creative commands retain their separate behavior. Headless tests do not prove visual or
audio fidelity.

## Removing your own access

A listed nonowner can wrench any supported lock and choose **Remove my access**.
`/unaccess` removes the active player's listed access from every foreign lock in
the current world. Ownership, other players' access, legacy negative music-tempo
entries, lock settings and other worlds are preserved. Both paths stage the
world before saving; the command commits all removals in one atomic world save.
Inventory and player profile are untouched. Successful removal immediately
changes subsequent permission checks and clears pending break progress. Public
building still follows the lock’s public and Builder settings.

Dialog submissions are bound to the opened world/tile, ignore submitted user IDs
and recheck ownership and membership. Closing the dialog does nothing. The
command invalidates an open editor, and repeated requests cannot remove anyone
else's access. Only listed nonowners see the removal button.

The [chat command reference](https://growtopiawiki.com/w/Chat) documents
`/unaccess` for all nonowned locks in the current world. The
[World Lock reference](https://growtopiawiki.com/w/World_Lock) also describes
self-removal by wrench. Button wording and feedback are local presentation;
exact online dialog layout and rendered access indicators remain unverified.

`test/lock-access.test.mjs` covers selective removal, forged fields, owner and
negative-ID protection, no-ops, permission changes, failed-save isolation and
retry persistence. `npm run test:integration -- --unaccess-only` exercises the
real ENet dialog and command, duplicate/stale replies, immediate build rejection,
other-world isolation and restart. It is included in the full integration suite.

World owner/admin name colors now use the World Lock owner/access list on entry
and update when the lock or access changes; see [name presentation](player-titles.md).
Public access and area locks do not grant world-role name colors.

Area-lock Ignore empty air and explicit reapplication now preserve saved
boundaries across entry and Door Mover. See [coverage settings](area-lock-settings.md)
for connectivity, validation, testing and remaining shape-fidelity limits.

Ordinary Sign, Door, Portal and Path Marker editors now recheck covering-lock
owner/listed/public access and preserve cancellation; see [text editor access](text-tile-access.md).

Closed source Door/Portal activation now checks owner/listed/public/unlocked
access before destination handling and releases freeze/camera state on denial;
see [door traversal access](door-traversal-access.md).

VIP Entrance placement, removal and editing require the World Lock owner in
addition to ordinary covering-lock permission. Its list grants passage only;
public building and world administrator access do not bypass a private entrance.
See [VIP Entrance evidence and tests](vip-entrance-evidence.md).

Security-camera logs and settings require direct covering-lock access; public
build permission does not disclose logs. Their owner/admin/visitor recording
filters use the World Lock roles. See [camera behavior](security-camera-evidence.md).
