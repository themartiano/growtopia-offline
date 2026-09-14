# Common gameplay audit

Execution priority is recorded in [BACKLOG](../BACKLOG.md): complete frequent
player actions before rare items. Normal gameplay must use owned inventory
consistently. Creative build commands are separate explicit tools.

## Lock placement

Normal tile placement of the supported World Lock styles and area locks now
requires one owned lock. The placement is staged on a world copy using existing
blank-tile, duplicate-world-lock and area-ownership validation. Success commits
the inventory debit, ownership record and area coverage together before sending
inventory, tile, lock visualization and sound instructions. Failure consumes
nothing and does not alter live world state. The local owner remains UID 1.

Unit checks cover World Lock, Small Lock, Big Lock and Huge Lock, last-item
consumption, occupied targets, duplicate World Locks, unchanged source state
and a failed transaction-journal write followed by retry. Native checks cover
unowned World Lock rejection, successful placement/debit, duplicate rejection,
Small Lock placement/coverage, `use_lock.wav` instructions and persistence after
restart. The complete native suite also exercises the existing Door Mover and
storage ownership paths with the changed inventory behavior.

## Ordinary placement

The same transaction now covers the ordinary placement dispatcher for foreground
blocks, backgrounds, seeds and supported extra-data blocks. A successful change
consumes exactly one owned item, including removing the final stack entry. No-op
and rejected placements consume nothing. The world is copied before applying
the placement, then the complete world/player transaction is saved before any
inventory or tile acknowledgement. Seed placement retains the existing growth
and seed-drop decision path; the transaction does not invent a new reward roll.
Explicit `/place` and rectangle-building commands retain their creative role.

Native fixture setup now obtains materials that earlier tests expected to reuse
for free. Dedicated native checks cover the last Dirt, Cave Background and Dirt
Seed, rejection after exhaustion, and restart persistence. Unit checks cover
ordinary and extra-data placements, seed state, no-ops and untouched input state.

Normal foreground placement also refuses an occupied foreground, including
replacing an existing Door with the same item to reset its text. This check
runs against the staged result, preserving earlier item-specific failures and
never publishing the rejected tile or ownership/weather changes. Seed splicing
explicitly opts into modifying its existing tree. Backgrounds can still be
placed behind foreground blocks. Existing creative replacement commands remain
separate.

The occupied-foreground rule and `cant_place_tile.wav` failure cue match the
pinned GTopia [placement handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileChangeRequest.cpp).
Native checks reject replacement of a labelled Door and Small Lock without
inventory loss, preserve area coverage, permit background placement, verify
failure-only sound instructions and survive restart. They can run with
`npm run test:integration -- --placement-only`. Ordinary seeds now require
supporting collision below for placement and splicing; see
[seed support coverage](seed-support.md). Broader permissions and specialized
placement rules still need further work.

## Returning reusable items on break

The generic Fist break transaction now recognizes catalogue `AUTO_PICKUP`
(`0x0200`) items. It returns one copy directly to a staged backpack, with no
random ground loot or gems. This covers supported locks and other reusable
blocks, including empty storage. Full stacks or a full backpack preserve the
block and its area ownership/weather state. Existing storage-content and
Untrade-a-Box protections still apply. World removal and inventory credit save
together before inventory, recovery effect or tile updates are emitted.

The rule follows the pinned GTopia [TileChangeRequest handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileChangeRequest.cpp)
and [item flag definitions](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Item/ItemUtils.h).
Small Lock's published description also specifies backpack
recovery when there is room ([item reference](https://growtopia.fandom.com/wiki/Small_Lock)).

The return animation uses subtype 19, mode byte 5, target avatar at packet+12,
source position at +28/+32, item at +48 and count 1 at +52, matching pinned
`World::ThrowItemToPlayerFromPosition`. Read-only private-client checks pin
subtype dispatch at `0x1007f8bc0`, decoder `0x1007fba30`, `OnItemEffect` handler
`0x1007f5620`, mode-5 branch `0x1007f5838` and recipient lookup in
`0x10088f0d0`. These verify decoding and routing; rendered motion and sound still
need GUI verification. No extra guessed sound is sent.

Unit checks cover the World/Small/Big/Huge Locks, Signal Jammer, empty storage,
full stacks and backpack capacity, protected contents, repeat breaking, and
failed journal writes followed by retry. Native checks cover World and Small
Lock recovery, released area coverage, empty storage, exact recovery packets,
no ground-object creation, full-stack refusal and restart persistence. The
scenario can run independently with
`npm run test:integration -- --recovery-only` and is also included in the full
suite. Its fixture explicitly enables instant break and removes equipment;
normal durability is covered by the existing break-damage scenarios.

## Seed splicing

Ordinary seed-on-seed actions now use the same owned-item transaction as
placement. Both ingredient orders consume exactly one held seed on success;
the existing planted seed becomes the recipe result. Unknown recipes, mature
trees, third seeds and missing inventory preserve both world and backpack.
Native checks cover both orders, exhausted stacks, rejected recipes and trees,
success-only sound instructions, and complete world/player persistence across
restart. The 951-recipe catalogue coverage and existing growth/reward limits
remain unchanged.

Growth sprays now share atomic inventory/growth saves, with confirmation for
world use. See [growth spray coverage](grow-sprays.md). Paint, varnish and
Block Glue also use the shared transaction, with free glue removal while a
bottle is owned. See [tile finish coverage](tile-finishes.md). Door Mover
now saves its one-device debit with the entrance relocation before reloading
players; see [Door Mover coverage](door-mover.md). Water filling, scooping and
fire extinguishing now commit inventory with water/fire and milestone state;
see [water bucket coverage](water-bucket.md).

This establishes owned ordinary placement and splicing, not complete lock or
inventory parity. Ordinary build/break/harvest now enforces saved access lists
and public flags, while lock control remains owner-only; see
[permission coverage](lock-permissions.md). Remaining common work includes
specialized interaction permissions and access invitation/acceptance UI.
Profile ownership is still the
single local avatar. GUI verification is authorized but has not been performed
for this checkpoint; native packet tests do not prove rendered behavior.

## Undo after stored-item transfers

Building snapshots contain tile state without a matching player inventory.
Undo now rejects the complete snapshot if it would erase later deposits or
restore items or earnings already withdrawn from a Display Shelf, Display Block,
mannequin, or Vending/DigiVend machine. Storage boxes retain their existing
protection. Slot swaps, stock changes and collected earnings also invalidate
undo. Unrelated background edits remain reversible when contents match.
Unit checks cover both transfer directions, changes within occupied containers,
whole-rectangle rejection and unchanged-content undo. The native shelf scenario
checks rejected undo after deposit and withdrawal without changing inventory.
