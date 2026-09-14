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
owner exemption and the existing public/access distinction.

Lock removal, placing a background behind a lock and lock settings require its
owner. Public or listed access does not authorize placing additional locks in
the controlled area. Placing a world lock also rejects other players' existing
locks anywhere in the world. Nonowners get a read-only lock dialog without the
public checkbox; the mutation handler independently rejects forged settings or
area-reapply replies. Successful settings still use the existing staged save.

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
allowing any supplied player to extinguish fire.

This is not complete lock or multiplayer parity. The active avatar remains
local UID 1. Inviting/accepting access, multiple local profiles, exact online
dialog layout, admin name colors, permissions on specialized punch/wrench and
consumable handlers, VIP/other per-item rules and admin lock-placement options
remain to implement or verify. Ordinary break permission is now checked before
damage accumulation. The
first rejected hit clears local break progress and resends the unchanged tile
to reset predicted cracks; rendered lock boundaries and the visual reset still
need GUI review. Explicit creative commands retain their separate behavior. Headless tests do not prove visual or
audio fidelity.
