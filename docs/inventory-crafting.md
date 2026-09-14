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

The pinned [GTopia consumable definitions](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Configs/consumable_data.txt)
provide the nine ingredient/result IDs, batch quantities and four `EQUIP`
flags. The local v5.33 catalogue independently matches item identities, result
families and wearable slots. Six ingredient descriptions explicitly corroborate
their quantities; confetti and dust quantities come from the community reference.
This is a documented compatibility implementation, not an exact online capture.

Crafting replaces the applicable equipped slot without deleting the previous
wearable. Repeating a craft while its result is equipped does not toggle it off.
An insufficient source stack, full result stack, full backpack or catalogue
mismatch leaves the entire action unchanged. Consuming the last ingredient can
free the backpack slot needed for the result. The existing activation debounce
prevents an immediate duplicate request from producing a second batch.

Unit tests cover every recipe, capacity boundaries, invalid target definitions,
immutable staging and failed saves. Silent ENet integration exercises all nine
through their real activation packets, checks inventory/appearance and verifies
restart persistence. Original game rendering and crafting sound/effect cues
remain unverified; these tests never launch a game window or audio engine.
