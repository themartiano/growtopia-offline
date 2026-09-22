# Build Range equipment coverage

The ordinary Build Range modifier now applies to 86 matching catalog clothes,
including Exquisite Trowel, Golden Ox Pendant, the seasonal crowns, Braided
Golden Hair, Cape of Dunes, and all three Diamond Horn forms. Before this change,
only the three horn forms and the separate Ring of Range behavior were mapped.
Each confirmed ordinary source contributes one additional tile to the existing
local build-range calculation. The character packet and placement admission
use the same resolved value.

## Source rules and coverage

[Mods/Build Range, revision 239453](https://growtopiawiki.com/index.php?title=Mods/Build_Range&oldid=239453)
defines the ordinary one-tile bonus. The public Build Range category returned
100 pages, of which 87 matched local clothing names. Eighty-three ordinary entries have explicit
`Item/Mod` Build Range declarations. Three more have direct evidence:

- [Exquisite Trowel, revision 150535](https://growtopiawiki.com/index.php?title=Exquisite_Trowel&oldid=150535)
  states the one-tile extension in its Function prose.
- Diamond Horns (revision 126154) and Diamond Devil Horns (revision 126156)
  redirect to [Diamond Horn](https://growtopiawiki.com/w/Diamond_Horn), whose
  declaration describes its three transforming forms. Their entries retain
  both the redirect revision and target revision.

The remaining local match is Ring of Range, already governed by its separate
ownership-dependent rule. Thirteen category pages have no exact local clothing
match. `src/build-range-items.json` records IDs, exact catalog names, wiki titles,
revisions, evidence type and exclusions. Raw wiki downloads stay ignored under
`runtime/build-range-audit/`; playing offline never requires wiki access.

The old horn-specific deltas were removed when the shared mapping was added,
so a horn does not receive the same bonus twice. Existing horn punch visuals
and transformation behavior are preserved.

## Stacking is still an evidence gap

The wiki sources establish each item's individual bonus but did not establish
a reliable maximum for combined Build Range equipment. This checkpoint retains
the existing additive local calculation, including the existing ring addition,
and its protocol-byte saturation. It does not copy the separately documented
Punch Range cap into Build Range or claim that the retained combined maximum
matches the online server. Multi-slot combinations and ring-plus-build gear
need an authoritative rule or online observation before this part of parity
can be certified. The native two-item test checks local consistency, not an
unverified claim about online stacking.

## Verification

All 1,033 unit tests pass. Every mapped item is checked against the pinned
catalog, placement boundaries and the character packet's build-range byte.
Tests cover duplicate IDs, creative range saturation, independent punch reach,
and live world policy resolution.

`npm run test:integration -- --build-range-only` passes over native ENet for
Exquisite Trowel, Golden Ox Pendant, Crown of Winter, Braided Golden Hair and
Cape of Dunes. It verifies real placement, carrying versus equipping, removal,
last-copy drop, combined modifiers, denied forged requests without inventory
or tile changes, independent punch/build effects, live Xenonite overrides and
restart persistence. No GUI or audio was opened.

This is Build Range capability coverage, not complete functionality of every
mapped item. Negative-range fossil tools, weaker block-damage equipment,
Punch Power, fuel-consuming tools, charged attacks and individual audiovisual
behavior remain broader work alongside the unresolved build stacking rule.

The existing `--punch-range-only` and `--gameplay-feedback-only` native suites
also pass after this change.
