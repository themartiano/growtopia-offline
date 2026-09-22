# Block hardness and destruction feedback

Expanded September 22, 2026, without launching the game or playing audio.

The wiki's [Module:Item revision 248453](https://growtopiawiki.com/index.php?title=Module:Item&oldid=248453)
computes fist hits as `ceil(hardness / 6)` and Pickaxe hits as
`ceil(hardness / 8)`. The local catalog stores the raw hardness byte; the server
already uses those damage amounts for fists and Pickaxe. No hardness overrides
were added. [Dirt](https://growtopiawiki.com/w/Dirt) and
[Cave Background](https://growtopiawiki.com/w/Cave_Background) both require three
hits with either tool. [Digger's Spade](https://growtopiawiki.com/w/Digger%27s_Spade)
reduces those two blocks to one hit.

`npm run audit:hardness -- --refresh-wiki --all-wiki` checks the wiki formula
and looks up **every positive-hardness non-seed catalog item**, including
special items. It renders the wiki's public item infoboxes in batches of 20,
with at most four requests at once. Discrepancies, missing values, and duplicate
catalog names are checked against their ordinary articles. Multi-item pages
select the matching infobox by its item sprite ID, which resolves all twelve
[Tangram variants](https://growtopiawiki.com/w/Tangram_Block).

The cache is checkpointed atomically after each batch. Repeating this command
resumes the full audit, retaining timestamps for previously fetched records;
transient failures and unreadable tables are retried. Remove
`runtime/hardness-audit/wiki.json` first to fetch a completely fresh snapshot.
Without `--refresh-wiki`, the report is regenerated entirely offline. Without
`--all-wiki`, refresh selects the original 25-item sample. The CSV and JSON
reports under `runtime/hardness-audit/` include every catalog ID, comparison
status, source, and fetch time. Generated caches/reports stay out of Git.

All 15,796 catalog records were checked against the formula. All 11,941 positive
raw-hardness records follow it. The full wiki lookup covers the 4,043 non-seed
positive-hardness records, plus two zero-hardness sample controls:

| Wiki comparison | Records |
| --- | ---: |
| Fist and Pickaxe hit counts match | 3,715 |
| Numerical discrepancy | 1 |
| Duplicate name resolves to another item ID | 25 |
| No wiki page (all named `null_item…`) | 302 |
| Zero-hardness controls, reported separately | 2 |

The one discrepancy is **ERROR! (3308)**: the pinned catalog gives 4 fist / 3
Pickaxe hits, while [wiki revision 174056](https://growtopiawiki.com/index.php?title=ERROR!&oldid=174056)
renders 2 / 2. This is a placeholder consumable whose description asks the
player to contact support, not an ordinary block. No speculative gameplay
override was added. The audit deliberately exits nonzero while this discrepancy
exists. There are no other numerical discrepancies in the compared records.
The 25 identity gaps remain unverified rather than borrowing another item's
values. They include older premium reward tokens, Dungeon Buff variants, and
the other ERROR! ID (1494).

This verifies the wiki's **displayed hit counts**, not each exact raw durability
value: multiple raw values can round to the same count. The wiki's live item
database is not pinned by an article's revision ID. All 7,898 seed records are
labelled separately because harvesting does not use ordinary block damage.
Zero-hardness records, permanent boundaries, interactive block actions, and
specialized equipment remain separate behavior rules. A newer wiki item value
may also differ from the pinned client catalog. No ordinary block hardness
correction was supported by this audit.

The reported two-hit Dirt/Cave behavior was not reproduced headlessly. Tests
verify the block persists after hit two, breaks on hit three with fists/Pickaxe,
and breaks on hit one with Spade. Damage shared with an earlier punch or another
player, or stronger temporary/equipment powers, can change the remaining hits;
these tests start with intact blocks and known equipment. Rendered timing is
not certified by these tests.

## Missing destruction audio

The prior server comment incorrectly described type 5 as a destruction event.
In the pinned private 5.55 ARM64 executable, the type-3 tile action handler at
`0x1007f994c` snapshots the old tile, applies the action through
`0x100aaae34`, then selects a material break sound at `0x1007fa4e0`.
Type 5 is a serialized replacement and does not run that action path.

Successful ordinary block removal now sends type 3 (`info:18`, actor ID, tile
coordinates) after the durable save and before the type-5 replacement. This
covers foregrounds, backgrounds, multi-hit tools, Spade and instant breaking
without a Spade-specific sound override. The native client selects its existing
material audio and particles. No extra explicit sound is layered on top.
Rejected breaks and punches on an empty tile do not emit this event.

Verification: 1,027 unit tests pass, including exhaustive damage accumulation
for all 255 positive hardness bytes with fist/Pickaxe damage. The focused native
`--gameplay-feedback-only` suite checks actor/observer event order, one event per
successful destruction, three-hit fist/Pickaxe and one-hit Spade on both layers,
and no repeated break event on an empty tile. Audible output and final rendered
frames remain unverified while GUI testing is paused.

The native `--shared-damage-only` suite also passes: mixed players/tools,
foreground/background and interactive families, permission failures, healing,
replacement, restart, and concurrent finishing requests preserve the expected
single removal and rewards.

The subsequent [Punch Damage equipment audit](punch-damage-equipment.md) found
and corrected overly strong Dragon/temporary bonuses, added the shared mod
to 294 wearables, and established non-stacking across slots and consumables.

The expanded audit has five parser/identity regression tests (including shared
variant pages, duplicate names, missing fields, and batch boundaries). The latest
complete unit run passes 1,045 tests. The focused native gameplay-feedback suite
also passes again: Dirt/Cave remain three hits with fists/Pickaxe, one with
Spade, and successful destruction sends the native material-feedback event.
