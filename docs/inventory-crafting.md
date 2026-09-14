# Inventory crafting

Double-tapping an ingredient crafts one batch when all ingredients and room for
the complete result are available. Inventory and any automatically equipped
result are saved together before the client receives an update.

| Ingredient | Amount | Result | Automatically equips |
| --- | ---: | --- | --- |
| Dragon Bone | 20 | Skeletal Dragon Claw | Hand |
| Lock of Black Fur | 25 | Black Cat Leash | Hand |
| Devil Wing Fragment | 4 | Devil Wings | Back |
| Party Confetti | 100 | Weather Machine - Party | No |
| Emerald Shard | 200 | Emerald Lock | No |
| Ruby Shard | 200 | Ruby Lock | No |
| Comet Dust | 200 | Starseed | No |
| Antimatter Dust | 200 | Galactic Starseed | No |
| Cape Tatters | 25 | Vampire Cape | Back |
| Zorbnik DNA | 10 | Zorbnik Leash | No (provisional) |
| Blarney Pebble | 10 | Pet Leprechaun | No (provisional) |
| Extractium Shard | 10 | Extractium Ore | No |
| Vaccine Drop | 100 | UV Vaccine | No (provisional) |
| Cloverleaf | 4 | Lucky Clover | No |
| Mutated Cell | 200 | Mutated Seed | No |
| Party Tunes | 100 | Party Boombox | No |
| Silk Thread - Red | 100 | Silk Bolt - Red | No |
| Silk Thread - Green | 100 | Silk Bolt - Green | No |
| Silk Thread - Blue | 100 | Silk Bolt - Blue | No |
| Silk Thread - Black | 100 | Silk Bolt - Black | No |
| Silk Thread - White | 100 | Silk Bolt - White | No |
| Silk Thread - Grey | 100 | Silk Bolt - Grey | No |
| Silk Thread - Yellow | 100 | Silk Bolt - Yellow | No |
| Silk Thread - Purple | 100 | Silk Bolt - Purple | No |
| Silk Thread - Aqua | 100 | Silk Bolt - Aqua | No |
| Wood Chips | 200 | Woven Wood Bolt | No |
| Wool | 100 | Wool Bolt | No |
| Teeny Wing Fragment | 16 | Teeny Devil Wings | Back |

The pinned [GTopia consumable definitions](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Configs/consumable_data.txt)
provide the first nine ingredient/result IDs, batch quantities and four `EQUIP`
flags. The local v5.33 catalogue independently matches item identities, result
families and wearable slots. Six ingredient descriptions explicitly corroborate
their quantities; confetti and dust quantities come from the community reference.
This is a documented compatibility implementation, not an exact online capture.

The additional recipe quantities/results are documented by the community wiki:
[Zorbnik DNA](https://growtopia.fandom.com/wiki/Zorbnik_DNA),
[Blarney Pebble](https://growtopia.fandom.com/wiki/Blarney_Pebble),
[Extractium Shard](https://growtopia.fandom.com/wiki/Extractium_Shard), and
[Vaccine Drop](https://growtopia.fandom.com/wiki/Vaccine_Drop).
The pinned catalogue also explicitly gives ten for DNA and Pebbles.
[GTPS3's conversion definitions](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/Base.h#L1898)
and its [activation handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L21963)
corroborate DNA and Vaccine recipes, adding the result to inventory without
explicitly equipping it. Automatic equipment for these three new wearable
results has not been verified against the official client/server; this
implementation leaves the current outfit unchanged. Each resulting wearable
can then be equipped using ordinary inventory activation. Crafting UV Vaccine
does not by itself implement its surgery consumption, nor does crafting
Extractium Ore implement DNA extraction. Those downstream behaviors remain
separate work.

Crafting replaces the applicable equipped slot without deleting the previous
wearable. Repeating a craft while its result is equipped does not toggle it off.
An insufficient source stack, full result stack, full backpack or catalogue
mismatch leaves the entire action unchanged. Consuming the last ingredient can
free the backpack slot needed for the result. The existing activation debounce
prevents an immediate duplicate request from producing a second batch.

Unit tests cover every recipe, capacity boundaries, invalid target definitions,
immutable staging and failed saves. Silent ENet integration exercises all twenty-eight
through their real activation packets, checks inventory/appearance and verifies
restart persistence. Original game rendering and crafting sound/effect cues
remain unverified; these tests never launch a game window or audio engine.

The Cloverleaf, Mutated Cell, and Party Tunes recipes were checked against
[Cloverleaf](https://growtopia.fandom.com/wiki/Cloverleaf),
[Mutated Cell](https://growtopia.fandom.com/wiki/Mutated_Cell), and
[Anniversary Week 2015](https://growtopia.fandom.com/wiki/Anniversary_Week/2015)
on 2026-09-14. The pinned catalogue independently states four leaves and
200 cells. Crafting retains the current outfit and does not activate the
resulting Lucky Clover, plant the Mutated Seed, or place the Party Boombox.
Those subsequent actions retain their own behavior paths and coverage gaps.
No event date gate is imposed on crafting already-owned ingredients.


All nine Silk Thread colors consume 100 threads into one matching-color bolt,
as stated by the pinned catalogue and the
[Silkworms update reference](https://growtopia.fandom.com/wiki/Silkworms%21_%28update%29)
(checked 2026-09-14). Colors cannot substitute for each other. Silk Bolt - Floral
has no corresponding thread recipe and is excluded. This implements inventory
conversion; Silkworm care/harvesting and Sewing Machine recipes remain separate
behaviors. Crafting a bolt does not consume it in a Sewing Machine.


## Radioactive Bits and required equipment

Inventory activation also combines these batches into one Uranium Glowing Lure:

| Ingredient | Amount | Required outfit |
| --- | ---: | --- |
| Tiny Radioactive Bit | 50 | Full Hazmat outfit |
| Small Radioactive Bit | 25 | Full Hazmat outfit |
| Large Radioactive Bit | 10 | Full Hazmat outfit |

The community references for [Tiny](https://growtopia.fandom.com/wiki/Tiny_Radioactive_Bit),
[Small](https://growtopia.fandom.com/wiki/Small_Radioactive_Bit), and
[Large](https://growtopia.fandom.com/wiki/Large_Radioactive_Bit) specify these
quantities and the four equipped pieces. The pinned catalogue identifies
Hazmat Helmet (4652, hair), Hazmat Suit (4650, shirt), Hazmat Pants (4648, pants),
and Hazmat Boots (4646, shoes). Helmet belongs to the hair slot in this
catalogue, even though its name might suggest the hat slot.

The server checks both ownership and the equipped slot of every piece at the
moment of activation. Carrying the suit, wearing only part of it, or stale
clothing referring to an unowned item cannot satisfy the requirement. A rejected
request leaves all ingredients and equipment unchanged and explains which
outfit is required. A successful conversion consumes exactly one batch, retains
the outfit, checks complete output capacity, and saves before publishing.

Unit coverage checks all three batches, every missing or unowned piece, full
output/backpack rejection, freed ingredient slots and unchanged input state.
The headless integration test equips and removes every Hazmat piece through
native activation packets, rejects each incomplete outfit, crafts all three
recipes and checks output/outfit persistence after restart. Radioactive fishing
itself and client crafting effects/sounds are not established by these checks.

[Wool](https://growtopia.fandom.com/wiki/Wool) consumes 100 into a Wool Bolt.
[Teeny Devil Wings](https://growtopia.fandom.com/wiki/Teeny_Devil_Wings) explicitly
states that consuming 16 Teeny Wing Fragments immediately equips the wings.
Both were checked on 2026-09-14 and their batch sizes match the pinned catalogue.
The same atomic inventory/outfit save handles the wing craft; failure preserves
both ingredients and the current back item, while repeated successful crafting
keeps the wings equipped. Exact crafting text/effects remain unverified locally.

Map Fragment conversion remains a gap: the
[Treasure Hunting guide](https://growtopia.fandom.com/wiki/Guide%3ATreasure_Hunting)
states that consuming 100 fragments can produce multiple random maps. A fixed
Treasure Map-only conversion would be incorrect. The reward distribution and
map progression require further evidence.

[Woven Wood Bolt](https://growtopiawiki.com/w/Woven_Wood_Bolt) documents
consuming 200 Wood Chips for one bolt (checked 2026-09-14). The pinned catalogue
confirms the ingredient and result identities; historical GTPS3 conversion
metadata corroborates the quantity. Unit checks cover the full-stack conversion,
occupied output and freed backpack slot. Native activation checks cover the
199-chip rejection, exact 200-chip consumption and persisted result. The Tea
Basket sewing recipe remains a separate unimplemented behavior.
