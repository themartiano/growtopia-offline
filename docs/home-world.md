# Personal home world

`/sethome` sets the current world when no home exists. If a home is already set,
it clears that home, even when invoked from another world. Invoke it again to
choose a replacement. `/home` enters the saved home through ordinary world entry.
No world ownership requirement is added. The home is private to the stable local
profile and is persisted in its `home-world.json` file.

The behavior follows the pinned [GTPS3 home commands](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L8873)
and the 15-second `HOME_TIME` constant at World.h:15. Setting/clearing produces a
native talk bubble; missing homes and cooldowns use console feedback. Cooldowns
are keyed by stable identity, survive reconnect within the server process, and
reset on server restart, as in the reference's in-memory home list. The local
remaining-seconds label rounds upward. Setting home from the lobby is rejected
rather than saving an empty name. Home travel also updates personal recent-world
history through the normal arrival path.

The store validates exact schema and canonical world names at login and every
read, writes with private permissions and atomic rename, and does not overwrite
malformed state. A failed setting save terminates the server before its success
bubble; the previous home remains intact. Unknown legacy profiles start without
a home, rather than inferring one from visit history.

Three unit tests cover toggle/replacement, persistence, malformed state, failed
writes, identity-scoped cooldowns, reconnect semantics and exact cooldown expiry.
`--home-world-only` checks real native setting bubbles, home entry, separate player
homes, independent cooldowns, lobby rejection, restart, clear/replacement, failed
writes and recovery.
The complete unit suite passes 967 tests. These changes are newer than the full
123-group regression of `2a392a7` and have focused native coverage.

Profile personalization that publishes home location to other players, `/gethome`, and original-client visual/audio fidelity remain
unfinished. All tests were silent and headless.


## World-selector Home action

The native `gohomeworld` action now uses the authenticated player's saved home,
replacing the earlier unconditional LAB destination. It is accepted only in the
lobby. No home produces the reference's No Home World Set dialog and
`OnFailedToEnterWorld` packet, without a world-entry packet. A saved home uses
ordinary entry and ignores any client-supplied destination field.

The pinned [selector handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/Source.cpp#L4577)
has no `/home` cooldown check; the selector therefore permits entry even while
that command's cooldown is active. This is an explicit reference distinction.
Two added unit tests cover lobby/authentication guards, failure packets, current
saved destination and repeated selection. The expanded native home test covers
no-home failure, in-world rejection, forged destination fields, command cooldown
followed by selector entry and selector use after restart. An obsolete source
assertion requiring unconditional LAB entry was removed; native behavioral checks
now verify this path. GUI rendering remains unverified.


## Self-Wrench My Worlds

Self-Wrench now opens **My Worlds**, listing the saved home and every currently
owned world. The full dialog is separate from the selector's ten-owned-world
limit. It follows [the reference popup](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L15332).
Choosing the current home uses `/home`'s cooldown, as in the reference
`worlds_list` handler at World.h:15307; other owned-world choices use normal entry.
The reference advertises supporter access, but its inspected handler does not
check that entitlement. This local creative sandbox exposes the controls without
an account-purchase requirement; official entitlement enforcement is unverified.

A connection-bound, single-use token binds the issued world choices. Current home
and ownership are checked again before travel. Removed homes, lost ownership,
forged destinations, replay, Close and travel/disconnect expiry cannot use stale
choices. Back returns to self-Wrench. Native world names remain canonical and
Signal Jammers do not filter these personal choices. Acquisition order remains
the previously documented alphabetical fallback.

Three menu tests cover the full owned list, home routing, Back, token validation,
expiry and changed ownership/home state. The native home check verifies self-Wrench
home entry and shared cooldown; the native navigation check verifies owned-world
entry and separation from another player's worlds. No GUI or audio playback was
used, so the original client's rendering remains unverified.
