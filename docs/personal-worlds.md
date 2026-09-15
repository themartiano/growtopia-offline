# Personal world navigation

## Evidence and implementation state

The pinned [GTPS3 world menu](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L1813)
shows up to ten owned worlds with floater color 2147418367 and recent worlds in
reverse stored order with color 3417414143. These sections do not use the shared
active-world list or Signal Jammer filtering. The
[arrival handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L6478)
moves visited worlds to the newest position and bounds history at eleven entries.
The reference saves its history in the player record (`la_wo`, World.h:2697).

`src/personal-worlds.mjs` now provides validated history, an immutable arrival
update, current world-lock ownership selection and native personal-section text.
Four unit tests cover visit order, repeat visits, limits, invalid state, independent
copies, ownership changes, area-lock exclusion, jammed worlds and packet fields.
The server now loads this module, with per-player persistence and native entry/menu
hooks. Integration was tested in an isolated checkout while the complete native
regression of `2a392a7` ran against unchanged runtime sources.

## Remaining integration

- Resolve acquisition ordering for owned worlds. The prepared module uses stable
  alphabetical ordering because existing world saves contain no acquisition
  history; this differs from the reference's stored ownership-list order.
- Verify original-client rendering when GUI testing is authorized again.

Shared world discovery remains implemented separately. The complete regression result is tracked separately; focused checks do not
establish full parity.


## Per-player persistence

`LocalWorldHistoryStore` accepts the authenticated sandbox's player directory and
stores `world-history.json` there, keeping the existing user-1 root and other
users' separate directories. It uses private file permissions, file/directory
flushing and atomic rename. Repeating the newest visit requires no write. Invalid
travel creates no file; malformed existing history throws and stays unchanged.
Failed temporary writes preserve the previous complete history and allow retry.
Three store tests verify isolation, reload, permissions, failure/retry, invalid
travel and corrupt-state preservation. The authenticated profile selects the directory at login. Invalid history rejects
that profile before successful login. Validated world entry saves history after
map serialization and before publishing arrival packets; failed writes terminate
the server without publishing the new arrival. Invalid world names do not enter
history. The world selector appends owned and recent sections for that identity.


## Native verification

`--personal-navigation-only` passes checks for two players' owned-world isolation,
active Signal Jammers excluded from shared discovery but retained in personal
sections, direct travel, duplicate visit ordering, restart, invalid world names,
failed writes without arrival packets, corrupt-history login rejection and recovery.
`--world-discovery-only` checks only the shared section, ensuring personal sections
do not weaken discovery filtering. Live World Lock removal and replacement also refresh the owned-world section in
the native test; area-lock exclusion has unit coverage. The full unit suite passes 959 tests. No GUI or audio playback
was used; original-client layout remains unverified.


## Acquisition-order evidence

The reference [World Lock placement](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L23686)
appends a newly owned world, [ownership transfer](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L7498)
removes it from the old owner's list and appends it to the new owner's list, and
[lock removal](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L20102)
erases it. Therefore exact acquisition order cannot be reconstructed simply by
sorting saved world names or updating a list when its menu opens. Completing it
requires durable ordering updates alongside ownership transactions, including
removal, re-acquisition and transfer; legacy acquisition times remain unknown.
The current menu deliberately documents its alphabetical order as a remaining
fidelity gap. Current ownership membership is verified through native lock removal
and replacement, independently of this ordering gap.


## Integrated checkpoint

The complete native regression of `2a392a7` finished successfully with 123 groups,
including the social and shared-discovery changes. The personal-navigation branch
was then fast-forwarded into main through `a993100`. Its focused native checks and
959-test unit suite passed in isolation. The focused native navigation check also
passed from main after integration. Personal navigation is newer than that
complete-run baseline. The full run used no GUI or audio playback.
