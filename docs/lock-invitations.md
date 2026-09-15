# Local lock invitations

Every supported lock shares owner access management: positive user IDs appear
as checked player names, and the native `playerNetID` picker appears below the
26-player limit. Negative Harmonic Lock tempo entries remain private metadata,
persist unchanged, and consume no access slot. Only the owner can edit access;
listed players retain the existing remove-my-access action.

Selecting someone offers access without granting it. The recipient wrenches
their own avatar, selects `acceptlock`, and explicitly confirms Yes in
`acceptaccess`. No, close, missing confirmation, forged replies, and replayed
Yes responses cannot grant access. The picker resolves temporary avatar IDs to
stable local user IDs before creating an offer. Offers bind both current
connection UUIDs, the world, coordinates, lock contents and a tile revision.
Leaving, reconnecting, changing the lock, or destroying and rebuilding an
identical lock invalidates the old offer. Offers are runtime-only.

Unchecking a name revokes access together with any other submitted lock
settings in one staged world save. Acceptance and revocation publish the saved
world to all observers and refresh their name colors. A failed write leaves
both the shared world and saved permissions unchanged, reports failure, and
permits retry. Player inventories, gems, clothes and profiles are untouched.
Accepted access persists through restart and controls actual building rights.

Invitation/acceptance request `audio/secret.wav` for the recipient. Revocation
requests `audio/dialog_cancel.wav` for the affected connected player. Feedback
respects that player's sound preference. These files are present in the private
installed client; original assets are not copied into this repository.

The flow, player picker, positive-entry limit and sound recipients are grounded
in the pinned GTopia interoperability reference at commit
`caaddd843efc5e8b295979a7dd3eb5eb9f005202`:

- [Lock editor and removal](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/Dialog/LockDialog.cpp)
- [Offer and acceptance](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp)
- [Self-wrench confirmation](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/Dialog/PopupDialog.cpp)

The reference contains cancellation and avatar/user-ID ambiguities; this server
requires explicit acceptance and uses stable IDs for persisted permissions.
Community reference behavior is not proof of original-client visual fidelity.
The surrounding self-Wrench dashboard remains this lab's offline dashboard.

`node --test test/lock-invitations.test.mjs` covers every supported lock,
capacity, negative metadata, Builder restrictions, stale offers, owner-only
revocation and failed writes. `npm run test:integration --
--lock-invitations-only` drives two native protocol clients with inverted
avatar/user IDs through picker, cancel, accept, revoke, failed-write retries,
travel, disconnect, identical lock replacement, restart and actual building.
The tests verify sound packets without audible playback. Rendered picker/dialog
layout, sound playback and exact original-game presentation remain unverified.

Checkpoint validation: all 864 unit tests pass. Focused native invitation,
area-lock reapplication, Builder’s Lock and local-identity groups pass. The full
suite now contains 108 groups; a complete 108-group run was not repeated for
this checkpoint.
