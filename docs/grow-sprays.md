# Growth sprays

Normal use now stages tree timestamps and a one-item inventory debit together.
Only a successful change consumes a spray. The six supported items retain their
catalogue-description growth limits:

| Item | Scope | Maximum growth per use |
| --- | --- | --- |
| Grow Spray Fertilizer (228) | Target tree | 1 hour |
| My First Grow Spray Fertilizer (10672) | Target tree | 1 hour |
| Deluxe Grow Spray (1778) | Target tree | 24 hours |
| Ultra Grow Spray (1062) | Target tree | 30 days |
| Deluxe World Spray (13574) | All growing seed trees | 24 hours |
| Ultra World Spray (12600) | All growing seed trees | 30 days |

The existing fruit count, seed-drop decision, splice state, background and
ownership data remain unchanged. Mature trees and provider timers are skipped.
Empty inventory, invalid targets and active Guardian protection reject use
without changing the world or backpack. A world with no growing trees consumes
nothing. Growth never moves timestamps before the local epoch.

World sprays require local World Lock ownership. Tile use or native type-10
inventory activation opens a confirmation dialog without changing state. Cancel
clears it; a subsequent confirmation is valid only for its original world and
interaction within 60 seconds. Use rechecks ownership, Guardian protection,
inventory and current growing trees. The server uses the item and coordinates
from its saved dialog context, ignoring forged fields in the reply. Saving
precedes inventory/tile updates and the existing `spray.wav` instruction.

[The Growtopia Store descriptions](https://growtopiawiki.com/w/Growtopia_Store)
state the per-bottle hour/day advances. [Ultra World Spray](https://growtopia.fandom.com/wiki/Ultra_World_Spray)
specifies its 30-day limit and owner-only use. [Deluxe World Spray](https://growtopiawiki.com/w/Deluxe_World_Spray)
specifies 24 hours and a World-Locked world. The Deluxe owner-only rule follows
the shared local world-spray policy; its exact online access rules still need
confirmation. The local confirmation wording and dialog name are not claimed
as a capture of the online UI. Exact current online dialog layout, animation,
actual sound playback and specialized seasonal tree exceptions remain to audit.
The existing Display Block handler remains separate from spraying.

Unit tests cover all six amounts, last-item removal, mature/invalid targets,
missing inventory, ownership, Guardian, empty worlds, expiration, unchanged
inputs and a failed transaction-journal write followed by retry. Native tests
exercise all six sprays, mature-target refusal, exhausted stacks, missing World
Lock, tile and inventory activation, Cancel, stale confirmations, Guardian,
forged reply fields, repeat submissions, exact persisted timestamps and restart.
Run the focused scenario with `npm run test:integration -- --sprays-only`;
it is also included in the full native suite. These tests do not render the
client or play audio.
