# Punch Range equipment coverage

The Punch Range mod is now mapped for 307 catalog wearables, with each source
item's wiki title and revision recorded in `src/punch-range-items.json`.
Examples include AK-8087, Dragon of Legend, Super Squirt Rifle 500, Shadow Crown,
Garuda Mask and Zodiac Ring. Existing punch visuals and other mapped effects
are merged with the new range capability.

Each ordinary source adds one tile, and ordinary equipment is capped at two
extra tiles. The same resolved range byte is sent to the client and used by the
server's action admission check. Merely carrying an item grants no range;
equipping, replacing and removing clothes recomputes the profile. Explicit
creative base-range settings remain independent of the equipment cap.

## Evidence and coverage

[Mods/Punch Range, revision 239411](https://growtopiawiki.com/index.php?title=Mods/Punch_Range&oldid=239411)
defines the one-tile bonus. [Fist, revision 5218](https://growtopiawiki.com/index.php?title=Fist&oldid=5218)
states that the ordinary effect stacks up to two extra tiles.
[Punching, revision 98567](https://growtopiawiki.com/index.php?title=Punching&oldid=98567)
also documents two-tile base reach and the two-item four-tile example.
The Fist page's prose uses a different base-distance count; the implementation
retains the established two-tile radius excluding the player's own tile.

The public category returned 349 pages. Of these, 308 matched local clothing
names and contained explicit Punch Range mod declarations. Ring of Range is
handled separately because its template overrides the ordinary distance. The
other 307 use the normal modifier. Forty-one pages have no exact local clothing
match. The policy records exclusions and reasons; it does not guess IDs for
newer items or aliases. Raw public page downloads remain ignored under
`runtime/punch-range-audit/`. Runtime behavior requires no wiki access.

## Ring of Range and world controls

[Ring of Range, revision 205678](https://growtopiawiki.com/index.php?title=Ring_of_Range&oldid=205678)
documents three extra tiles in owned worlds and one elsewhere. The ring counts
as one ordinary increment in unowned worlds. In owned worlds its larger bonus
sets the three-extra-tile limit instead of adding another three to other gear.
Combined-equipment handling follows the general stacking limit and the ring's
documented 11x11 exception; an online combined-outfit observation remains
unavailable. Previously additional gear could grow the ring's punch range
beyond that documented size.

Xenonite is applied after equipment: Block Long Punch restores base range;
Force Long Punch guarantees its configured minimum and preserves the larger
owned-ring radius. Build range is resolved independently. This checkpoint does
not change Build Range mappings or certify their stacking behavior.

## Verification and remaining gaps

All 1,031 unit tests pass. The range tests check every mapped item against the
pinned catalog, the serialized character byte, and boundary admission. They
also cover four equipped sources, duplicate item IDs, creative range, owned and
unowned ring combinations, and Xenonite overrides.

`--punch-range-only` passes over native ENet for AK-8087, Shadow Crown and Garuda
Mask, carried/equipped/removed gear, the third/fourth-source cap, packet/admission
agreement, forged coordinates, punch-only versus build reach, ring ownership,
live Xenonite edits and restart. `--gameplay-feedback-only` also passes, retaining
actor/observer damage, Spade destruction events, reach, equipment feedback and
recycling regressions. No game window or audio was opened.

Remaining common work includes the Build Range stacking rules,
negative-range fossil tools, weaker block-damage tools, and broader Punch Power
behavior. The later Build Range checkpoint also supplies the second modifier for items
such as Braided Golden Hair. This is capability coverage, not complete
behavior or audiovisual verification of all 307 items.

The subsequent [Build Range checkpoint](build-range-equipment.md) maps 86
items, including the second modifier on Braided Golden Hair. Combined build
stacking remains explicitly unverified.
