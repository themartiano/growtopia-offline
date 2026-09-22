# Block hardness and destruction feedback

Checked September 21, 2026, without launching the game or playing audio.

The wiki's [Module:Item revision 248453](https://growtopiawiki.com/index.php?title=Module:Item&oldid=248453)
computes fist hits as `ceil(hardness / 6)` and Pickaxe hits as
`ceil(hardness / 8)`. The local catalog stores the raw hardness byte; the server
already uses those damage amounts for fists and Pickaxe. No hardness overrides
were added. [Dirt](https://growtopiawiki.com/w/Dirt) and
[Cave Background](https://growtopiawiki.com/w/Cave_Background) both require three
hits with either tool. [Digger's Spade](https://growtopiawiki.com/w/Digger%27s_Spade)
reduces those two blocks to one hit.

`npm run audit:hardness -- --refresh-wiki` checks the wiki formula, fetches a
sample of common blocks and hardness values, and produces a CSV and JSON report
under `runtime/hardness-audit/`. Run without the option to reuse cached public
wiki results offline. These generated files stay out of Git.

The current audit covers all 15,796 catalog records: 11,941 have positive raw
hardness, and all follow the wiki's general fist/Pickaxe formula. Of 25 sampled
wiki pages, 20 positive-hardness pages match individually, one has zero
hardness, and four were unavailable or lacked a hardness row. This is not
individual verification of every wiki item's hardness. Zero-hardness records
(including nonplaceable items), permanent boundaries, seed harvesting,
interactive block actions, and specialized equipment remain separate behavior
rules. A newer wiki item value may also differ from the pinned client catalog.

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
