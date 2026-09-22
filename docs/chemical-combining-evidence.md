# Chemical combiners

Laboratory (912), E-Z Cook Oven (952), Microwave (1472), Barbecue Grill
(1664) and Vehicle Replicator (12148) now have placement, open/closed collision,
protected punch operation and ground-item combining. The three flippable machines
retain horizontal facing. Their catalogue durability is 10 Fist / 8 Pickaxe hits,
with damage restored after two seconds of inactivity.

## Evidence

The public wiki's [Chemical Combiner category](https://growtopiawiki.com/w/Chemical_Combiner_%28block_category%29)
(revision 240573) describes the open/closed state, three ingredient stacks,
machine-specific recipes and public operation when an Art Wall is behind it.
[Laboratory](https://growtopiawiki.com/w/Laboratory) (31566) and
[E-Z Cook Oven](https://growtopiawiki.com/w/E-Z_Cook_Oven) (32349) corroborate
placement and hardness. [Dropping](https://growtopiawiki.com/w/Dropping) describes
combining while closing and the SCIENCE! bubble; [Glitches](https://growtopiawiki.com/w/Glitches)
also distinguishes closing from an old reversed open/close glitch.

The pinned private v5.55 ARM64 executable is read-only evidence, never distributed.
Universal SHA-256:
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
The constructor table at `0x12be3e2` maps item type 39 to the no-extra path
`0x100aa42c0`. Native type-8 handling tests type 39 at `0x100a8f198` and branches
to its normal toggle routine at `0x100a8f1bc`. Thus placement uses an eight-byte
ordinary tile header (plus the normal parent word when applicable), not an
invented extra discriminator. Punches send native type 8, including zero-damage
public use. This preserves client-controlled toggling, animation, cracks and
native feedback. No guessed success sound is sent.

## Recipe data and coverage

`src/combining-recipes.json` contains **415 recipes for 415 outputs**, with exact
item IDs, ingredient counts, yields, optional machine/environment/event conditions
and the individual wiki page/revision for each record. Discovery began with
[Guide:Combining](https://growtopiawiki.com/w/Guide%3ACombining), revision 249351.
The fetch covered 475 pages, including 12 missing pages; this is a guide-derived
snapshot, not a claim that every combining recipe in the game was discovered.
The generated file lists missing pages and 50 deferred acquisition records.

`tools/import-combining-recipes.mjs` regenerates the factual data from saved public
MediaWiki `query/revisions` responses and the private catalogue. It imports
acquisition templates, never another item's `TableRecipeCombine` possibilities.
Balanced template scopes retain prerequisite wrappers; tabbed item names resolve
individual output variants. Unknown wrappers are deferred. A handful of audited
prose-format recipes use the same explicit ingredient/count extraction.
Raw wiki prose, original client assets and fetched responses are not committed.

The individual acquisition templates take precedence over the overview table.
For example, the individual Anomalizing Pristine Rolling Pin and Scanner pages
specify 10 Golden Blocks where the overview lists 5. Wiki disagreements still
need live-game verification; these data are sourced, not guaranteed authoritative.

Examples include Bread, Dough, Slime, Block Glue, chemical recipes, transmog
recipes, forged-component assembly, root cutting recipes and bot upgrades.
Machine restrictions include the two Vehicle Replicator outputs, Microwave on a
Chocolate Block, E-Z Cook Oven with a Campfire immediately above, and the three
water-covered Laboratory jelly recipes. Four recipes use existing local
WinterFest/Lunar New Year event state. Being introduced during an event alone
does not make a recipe seasonal: explicit acquisition requirements govern it.

Deferred records include role-level prerequisites (Builder/Chef/Star Captain),
Growch heart progression, events without local state, cryptic-scroll randomness
and timing, unavailable recipes, some custom alternatives, unresolved names and
unreviewed template options. Their ingredients are retained. This also does not
implement the Barbecue Grill's Summer Grillin' achievement.

## Transactions and current limits

On an authorized closing punch, the server selects dropped objects by their
sprite centers in that one tile. Exactly three stacks with exact documented
quantities must match. No match, unmet requirements, unknown recipes or exhausted
UID space preserve every ingredient. **Surplus and multi-batch behavior remains
unverified and is not inferred from ratios.** The basic exact-quantity path is
playable; broader combining parity remains unfinished.

A successful match stages removal of the three inputs and a new output stack in
the same world after-image as the closed ON flag. The server saves it before
publishing native toggle, three object deletions, output spawn and SCIENCE!
World saves are atomic. No inventory balance changes until normal pickup.
Closing blocks collection; reopening exposes the resulting stack. Lock/build
permissions govern damage independently from public Art Wall operation. Normal
server reach checks apply before either toggling or combining.

## Verification and restoration

Unit checks cover every recipe's staged output and persistence, independently
pinned common ingredient quantities, prerequisite import handling, all five
machine codecs/collision/hardness, water/facing, mismatched and surplus stacks,
spatial boundaries, UID failure, machine/event/environment requirements, public
operation without damage, original-tile restoration and native executable bytes.

Silent ENet `--combining-only` checks actual inventory-menu drops and collection,
all five owned placements, shared/public/private operation, reach, machine and
environment recipes, a seasonal recipe, restart, and failed-save publication.
The complete 132-item mechanical regression verifies breaking and existing
permissions. All 16 imported-world entry/restart checks pass. GUI rendering and
audio playback remain unverified at the user's request.

The restoration restored 12 Laboratories in UGLYCOMP and one E-Z Cook Oven in
BRETZRAEI. Only untouched recorded Stove substitutes qualify. Repeating the tool
preserves opened machines and other user edits. See
[restoration progress](planner-restoration.md) for exact backups and remaining
families. Existing launcher installations read the updated server on next launch.
