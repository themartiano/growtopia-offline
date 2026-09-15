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
This module is not yet imported by the server and creates no runtime save files.
It was prepared independently while the complete native regression of `2a392a7`
ran against unchanged runtime sources.

## Remaining integration

- Persist history separately for each stable local identity with atomic writes.
- Record successful arrivals, without recording rejected or failed travel.
- Append personal sections to the selector for the authenticated local player.
- Verify history isolation, owner changes, direct travel, jammer independence,
  restart and failed writes through native ENet tests.
- Resolve acquisition ordering for owned worlds. The prepared module uses stable
  alphabetical ordering because existing world saves contain no acquisition
  history; this differs from the reference's stored ownership-list order.
- Verify original-client rendering when GUI testing is authorized again.

Shared world discovery remains implemented separately. This document does not
claim that personal sections are playable yet or that the running full regression
has passed.
