# Forge and Anvil smithing

Place a Forge (3194) beside an Anvil (3176). Use Nuclear Fuel (3196) on the
Forge to add 100 degrees per item. Heat decreases by one degree per whole
second, including time spent offline. Once an adjacent Forge has at least
1,000 degrees, use an implemented ingredient on the Anvil while wearing Ring
Of Smithing (3174, hand) and Blacksmith's Apron (3178, chest), with Crystal
Smithing Tools (3180) in the backpack.

| Ingredient | Count | Result |
| --- | ---: | --- |
| Tempered Steel Fragment | 100 | Sword Blade |
| Demonic Skull | 100 | Death Metal Block |
| Celestial Dust | 100 | Celestial Blade |
| Tempered Steel Spike | 100 | Spiked Collar |
| Tempered Axe Fragment, plus Icy Heart Of Winter | 100 fragments + 1 heart | Icy Axe Blade |
| Embers | 100 | Flaming Feathers |
| Tempered Party Tunes | 100 | 80's Tape Deck |
| Shark Tooth | 100 | Shark-Tooth Necklace |
| Amber Resin | 100 | Amber Necklace |
| Roasted Cobra | 100 | Cobra Statuette |
| Deep Iron Ingot, without Buckle Design | 100 | Pick Blade |
| Deep Iron Ingot, plus Buckle Design | 100 ingots + 1 design | Iron Buckle |
| Star Iron Ingot, plus Bridle Design | 100 ingots + 1 design | Cosmic Bridle |
| Spare Body Part | 100 | Spare Body |
| Lucky Golden Ingot (Lunar New Year only) | 100 | Lucky Golden Crest |

Each successful smith consumes one batch (including any additional ingredient)
and one Crystal Smithing Tools,
produces one result, and resets the selected Forge's heat to zero. Equipment
is retained. A missing requirement or full backpack/result stack leaves the
entire action unchanged. A consumed ingredient/tool stack can free room for
the result. World heat and inventory share the durable world/player journal;
client updates follow the completed save. Construction Undo preserves the
current heat of a surviving Forge and restores a removed Forge cold, so old
edit snapshots cannot refund fuel or spent smithing heat.

The [Anvil reference](https://growtopia.fandom.com/wiki/Anvil) documents
required clothing, tools, adjacent Forge and minimum heat. The
[Forge reference](https://growtopia.fandom.com/wiki/Forge) gives 100 degrees
per fuel and heat reset on crafting. Recipe references are
[Tempered Steel Fragment](https://growtopia.fandom.com/wiki/Tempered_Steel_Fragment)
and [Demonic Skull](https://growtopia.fandom.com/wiki/Demonic_Skull).
Additional recipes are documented by
[Celestial Dust](https://growtopia.fandom.com/wiki/Celestial_Dust),
[Tempered Steel Spike](https://growtopia.fandom.com/wiki/Tempered_Steel_Spike),
and [Icy Axe Blade](https://growtopia.fandom.com/wiki/Icy_Axe_Blade).
Icy Axe Blade explicitly consumes the Icy Heart; ownership alone is insufficient.
The heart's acquisition is seasonal, but these references do not impose an
active WinterFest requirement on forging a previously acquired heart, so the
recipe does not check the local event switch. The local
[Icy Heart pickup marker](icy-heart-pickup.md) is implemented; official GROWCH
worlds and progression remain separate work. Spiked Collar is added to inventory and the smithing apron stays
equipped; official automatic equipment of this crafted wearable still needs
verification.
The local catalogue independently specifies the Anvil requirements and item
identities. The original two quantities also agree with GTPS3's historical conversion
metadata; its inventory-only handler omits the Forge requirements and is not
used as the gameplay model.

The exact private Mac ARM64 slice has SHA-256
`8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.
Its item constructor jump table at `0x1012be3e2`, indexed by type minus two,
maps type 66 to `0x100aa3c40`: discriminator 27. The branch through
`0x100aa4184` initializes the temperature at object offset `0x5c` to zero.
The codec table at `0x1012be340`, indexed by discriminator minus one, maps 27
to `0x100aa01f8`; this writes that little-endian u32 with no extra tail.
The elapsed-seconds updater at `0x100aa3818` selects this discriminator and
`0x100aa38a0` subtracts elapsed seconds, saturating at zero. The local epoch
is persistence metadata, not an extra wire field.

The server currently considers all four edge-adjacent cells eligible, with
left/right/up/down selection order. Official adjacency direction and selection
priority with multiple hot forges still need direct verification. Other
smithing recipes, seasonal requirements, exact success/failure presentation,
and crafting sounds/particles remain gaps. Tests do not launch the GUI or play
audio; they verify packet data, gameplay state, and persistence.


Tests exercise all fourteen base recipes and the Iron Buckle alternative and extra-ingredient catalogue/quantity checks.
A missing heart or full result preserves the heart, fragments, tools, and Forge
state. Consuming the final heart can free the slot for an Icy Axe Blade even
when the fragment and tool stacks remain. Native packet tests attempt smithing
without a heart, grant one, craft the blade, and verify consumed materials,
outfit and results after restart. They also cover the other thirteen base smithing
recipes, fuel heating, and Undo protection.

Further recipe evidence checked on 2026-09-14:
[Embers](https://growtopia.fandom.com/wiki/Embers) requires forging 100 into
Flaming Feathers; it must not be treated as an inventory-only conversion.
[Anniversary Week 2016](https://growtopia.fandom.com/wiki/Anniversary_Week/2016)
likewise specifies forging 100 Tempered Party Tunes into an 80's Tape Deck.
[Lunar New Year 2022](https://growtopia.fandom.com/wiki/Lunar_New_Year/2022)
specifies 100 Lucky Golden Ingots into a Lucky Golden Crest during Lunar New
Year only. All three use the full smithing requirements. Lucky Golden Crest
also requires an active local Lunar New Year schedule. Start it with
`/event lunarnewyear start [hours]` or set a future UTC start using `schedule`;
`stop` disables it immediately. The event is off by default.

The server checks the event window on each craft, including exact expiration,
before consuming ingredients, tools or heat. Tests cover the inactive, active
and expired states. Native tests reject an out-of-season craft, start the
event, craft the crest, restart without changing its deadline, stop the event
and reject another craft. Existing recipes remain independent of this event.

Additional recipes checked on 2026-09-14 are documented by
[Shark Tooth](https://growtopia.fandom.com/wiki/Shark_Tooth),
[Amber Necklace](https://growtopia.fandom.com/wiki/Amber_Necklace), and
[Roasted Cobra](https://growtopia.fandom.com/wiki/Roasted_Cobra). Each requires
100 ingredients. The two necklaces are added to inventory while retaining the
smithing apron, consistent with the other implemented chest-item recipes;
official automatic equipment after forging remains unverified. Crafting Amber
Necklace does not establish its 5% bonus fossil behavior, and forging Roasted
Cobra is separate from eating it or feeding it to a Silkworm. These additional
behaviors remain outside this recipe coverage.

Design-dependent recipes checked on 2026-09-14:
[Deep Iron Ingot](https://growtopia.fandom.com/wiki/Deep_Iron_Ingot) makes a
Pick Blade by default. Carrying a Buckle Design instead selects Iron Buckle
and consumes one design. A blocked buckle result never falls back to a pick
blade. [Cosmic Bridle](https://growtopia.fandom.com/wiki/Cosmic_Bridle) requires
100 Star Iron Ingots and consumes one Bridle Design; without the design, the
craft is rejected. [Spare Body Part](https://growtopia.fandom.com/wiki/Spare_Body_Part)
requires 100 parts to forge one Spare Body. The local catalogue independently
corroborates both design requirements.

Tests cover selection with and without the Buckle Design, rejected full output,
invalid design counts/catalogue data, and the slot freed by consuming a final
design. Native tests forge both Deep Iron outcomes, reject Cosmic Bridle without
its design, consume both designs, and verify all four results after restart.
Epic Quest credit for first forging an Iron Buckle and downstream component
recipes remain separate gaps.
