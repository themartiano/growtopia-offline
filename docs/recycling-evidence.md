# Recycling implementation evidence

## Chance-based offline policy (September 21 correction)

Supporter and Super Supporter accounts recycle; Regular accounts trash without
rewards. `/account regular`, `/account supporter`, `/account super-supporter` and
`/controls` (tiers 0, 1, 2) configure the saved player account. Super Supporter has
no extra payout multiplier. Other supporter perks are not implied.

The earlier deterministic `max(1, floor(rarity / 10))` policy was wrong. It has
been removed, including the guaranteed one-gem minimum. Dirt Seed and Daisy are
regression examples, not item-specific reward rules.

`estimatedRecycleGemMaximum` now derives a possible upper bound from the normal
catalog rarity: start with `floor(rarity / 4)`, scale that integer by 3/4 and floor
again below rarity 31, then add one. `rollRecycleGems` independently samples an
integer from zero through that bound for **each** item at final confirmation.
Thus zero remains possible, while larger normal rarities increase both expected
returns and the chance of receiving gems. The dialog previews the range and
full-stack upper bound, never a promised payout. Opening or cancelling a dialog
does not roll rewards.

The policy applies across normal item types, including clothing, platforms,
consumables, backgrounds and ordinary foreground blocks. Seeds use the base
item's rarity. Rarities 100–998 are no longer arbitrarily excluded. Missing or
nonpositive rarities, the special/no-rarity sentinel 999 and above, explicit
gemless flags and protected basic tools/tiles pay zero. An untradeable or seedless
flag alone does not make an otherwise ordinary item gemless; untradeables retain
the separate confirmation step. No market-price estimate is used.

### Wiki evidence checked September 21, 2026

- [Recycle Tool, revision 58372](https://growtopiawiki.com/index.php?title=Recycle_Tool&oldid=58372)
  describes random rarity-based rewards, Supporter access and an untradeable
  warning. It does not provide exact probabilities.
- [Rarity, revision 240251](https://growtopiawiki.com/index.php?title=Rarity&oldid=240251)
  describes roughly one additional gem per four rarity and 999 as the sentinel
  for special items without rarity.
- Published ranges include [Dirt](https://growtopiawiki.com/w/Dirt) and
  [Daisy](https://growtopiawiki.com/w/Daisy) (rarity 1/3, 0–1),
  [Wooden Table](https://growtopiawiki.com/w/Wooden_Table) (6, 0–1),
  [Referee Shirt](https://growtopiawiki.com/w/Referee_Shirt) (10, 0–2),
  [Pickaxe](https://growtopiawiki.com/w/Pickaxe) (17, 0–4),
  [Note Block](https://growtopiawiki.com/w/Note_Block) (30, 0–6),
  [Steel Block](https://growtopiawiki.com/w/Steel_Block) (35, 0–9) and
  [Chandelier](https://growtopiawiki.com/w/Chandelier) (87, 0–22).
  The generic bound agrees with these examples; they are not a complete reward
  table. These are listed gem-drop ranges, used as recycling estimates because
  the Recycle Tool page compares recycling with breaking blocks.
- The Recycle Tool page's old World Lock 200-gem example conflicts with the
  [Growtopia Store](https://growtopiawiki.com/w/Growtopia_Store) trivia, which says
  its historical one-tenth refund no longer applies to World Locks or new items.
  World Locks remain zero here. Verified old-store fixed-refund exceptions still
  need a separate versioned policy; the implementation does not infer them from
  price or rarity 999.

The generic bound is an inference from these examples and the low-rarity scaling
in the existing community gem model. Uniform sampling is explicitly an offline
approximation, **not verified original-server probability weights**. Exact fish,
store exceptions and unusual gem-drop overrides remain fidelity gaps.

Inventory, equipment and gems are saved in one atomic player update. Cancel,
replayed dialogs, changes of tier during a dialog, insufficient quantities and
gem overflow cannot grant rewards. Failed saves publish no inventory or gem
update. The real native ENet regression (`--recycling-only`) covers regular and
both supporter tiers, command/control edits, block/seed zero and maximum rewards, zero-value World
Locks, cancellation/replay, tier changes, failed writes, overflow and restart.
The gameplay-feedback suite also forces mixed zero/one draws over low-rarity
stacks. Unit checks cover normal clothing and other types, high normal rarity,
gemless/special items, independently sampled stacks and malformed entropy. The client
OnSetBux third signed-int field switches the native label: the inspected 5.55
handler loads it at 0x1007f50c8 and selects TRASH/RECYCLE at 0x1007f51a0. Private
binary assertions and packet tests cover that contract; GUI testing stays paused.

## Earlier research and remaining fidelity gap

Exact original-game recycling payouts remain unverified. The native client label flag,
trash action, quantity dialog, untradeable confirmation and durable player gem
balance are already available. The missing part is a supported payout policy
covering ordinary items, seeds, fish and store exceptions.

The following primary implementations were inspected:

- [GTopia GamePlayer::TrashItem](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp#L1068)
  removes inventory without any gem reward, even though its dialog can show
  a supporter recycle label.
- [GrowServer TrashEnd](https://github.com/StileDevs/GrowServer/blob/3d3fdd2c8763f0a6686ded49ab7bf7827d8c95e7/apps/server/src/network/dialogs/TrashEnd.ts)
  implements removal and sound feedback without recycling rewards.
- [GTOSLatest](https://github.com/zKaan/GTOSLatest/blob/d2108f6e6c60f69f6e02cf1ae4cff98b375352bf/Main.cpp#L11014)
  assigns zero to ordinary rewards and a random 1–4 multiplier to fish weight.
  Its dialog's advertised maximum differs from that calculation.
- [GTPS3 confirmation](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L17130)
  performs separate random draws per recycled item, normalizes odd seed IDs
  to their base item, and applies fixed-value overrides. However, its
  [range initialization](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/Base.h#L2637)
  reads `db/items/informacija.txt`, which is absent from that repository tree.
  Its fixed table includes historical or custom values, so copying the code
  alone would not reconstruct a verified current reward schedule.

The next evidence needed is a versioned complete reward table or observed
reward distributions and exceptions. Do not infer that a generic rarity
division, zero-filled missing table, or a recycled label proves parity.
No game GUI or online account was used during this investigation.

## Fork-tree follow-up (2026-09-15)

The public GitHub fork listing returned 24 forks. Recursive default-branch tree
queries succeeded for 21 and returned 404 for three; none of the successful
responses was truncated. No successful tree contained a path matching
`informacija` or `recycl`. Their branch heads collapsed to four revisions:

- `ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e` (the existing pinned source).
- [`3355dce478dbf5c51dfc0b3d44cc19089ccd2a36`](https://github.com/iScriptx1/GTPS3/tree/3355dce478dbf5c51dfc0b3d44cc19089ccd2a36).
- [`71a7d1ffc5b4de9131853d07edf9373fd3f451bb`](https://github.com/blancos13/GTPS3-2/tree/71a7d1ffc5b4de9131853d07edf9373fd3f451bb).
- [`e634110d5404ac1a9444452f0e982013e7631ea2`](https://github.com/sundeiii/GTPS3/tree/e634110d5404ac1a9444452f0e982013e7631ea2).

The 404s were `wa8w1r3/GTPS3`, `5l1v3r1/GTPS3` and `Max-1230/GTPS3`.
This closes the obvious fork-path search, not all possible sources: tables could
be renamed, generated, embedded or distributed separately. No payout values were
established by this search, and no recycling rewards were added. Further research
should seek an independent primary table or direct versioned observations, rather
than repeat the same fork search or assume the historical fixed overrides apply.
