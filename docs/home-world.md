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
The complete unit suite passes 962 tests. These changes are newer than the full
123-group regression of `2a392a7` and have focused native coverage.

Profile personalization that publishes home location to other players, a home
button in self-Wrench, `/gethome`, and original-client visual/audio fidelity remain
unfinished. All tests were silent and headless.
