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

- Connect the prepared history store to each authenticated local identity.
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


## Prepared persistence

`LocalWorldHistoryStore` accepts the authenticated sandbox's player directory and
stores `world-history.json` there, keeping the existing user-1 root and other
users' separate directories. It uses private file permissions, file/directory
flushing and atomic rename. Repeating the newest visit requires no write. Invalid
travel creates no file; malformed existing history throws and stays unchanged.
Failed temporary writes preserve the previous complete history and allow retry.
Three store tests verify isolation, reload, permissions, failure/retry, invalid
travel and corrupt-state preservation. Runtime arrival and login hooks remain
pending; this store is not loaded by the running regression server.
