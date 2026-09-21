# Recycling implementation evidence

## Repeatable coverage audit

Run `npm run audit:recycling -- --refresh-wiki` to refresh the public wiki index
and compare it with the local catalog. Later, `npm run audit:recycling` reuses
the cached index without network access. Reports are written to
`runtime/recycling-audit/coverage.md`, `coverage.csv` and `coverage.json`.
These ignored files contain per-item results; no player saves are read or
changed, and no game GUI or audio is used.

The September 21 index contains **985** main-namespace pages in
[Gem Store Items](https://growtopiawiki.com/w/Category:Gem_Store_Items).
Exact normalized name matching finds 894 local non-seed items, with 91
unmatched page names listed for review. The 894 comprise two explicit positive
refunds, 35 old-store inferences, 419 rarity estimates, one disputed zero
(World Lock), 11 store-price estimates, and **426 unverified candidates**. The
initial audit had 437 unverified candidates, before the approximation below.
Category membership includes
items granted by packs and newer items; it does not imply a direct purchase
or eligibility for the historical 10% rule. Names and catalog versions may
differ; unmatched names must not be counted as proven missing items.

Across all **7,898 non-seed catalog records**, the implementation has:

| Status | Count |
| --- | ---: |
| Explicit positive wiki refund | 8 |
| Old-store rule inference | 35 |
| Conservative store-price estimate | 11 |
| Ordinary rarity estimate | 1,919 |
| Documented zero | 8 |
| Disputed (Vaccine Drop and World Lock) | 2 |
| Protected or catalog-gemless fallback | 31 |
| Unverified | 5,884 |

The other 7,898 records are seeds and are reported separately, including unused
special-item seeds. Non-seed records also include unobtainable items and NPCs.
These counts are **implementation coverage, not a percentage of real-game
recycling parity**. The real-game set of eligible items is still unknown.

### Is there a complete wiki payout table?

No complete public recycling-value table was found in this investigation:

- [Template:RecipeStore](https://growtopiawiki.com/w/Template:RecipeStore)
  supplies structured purchase prices, quantities and category membership,
  not recycling values.
- [Module:Item, revision 248453](https://growtopiawiki.com/index.php?title=Module:Item&oldid=248453)
  calculates the visible **Gems Drop** row from rarity and the Gemless flag,
  displaying N/A for rarity 999. It is not an independent recycling table.
  Its ordinary drop-bound formula agrees with our current estimated bounds;
  this does not verify recycling RNG weights or special refunds.
- API metadata advertises `gtwitems` and `gtwitemdetail`, but a read request to
  `gtwitemdetail` returned `permissiondenied` (GTW dashboard management access).
  No further access was attempted; its underlying item fields remain unknown.
- A fully paginated main-namespace `recycl*` search returns 32 pages, principally
  prose, history and exceptions already described below. The audit matches
  titles only, not all item references inside articles. Feature-page name
  collisions (e.g. Profile) are flagged for review, not treated as item evidence.

The audit never promotes category membership or search hits into reward data.
It is a repeatable research queue for filling coverage with supported rules.

## Approximation patterns and limits

The unknown candidates were compared against all 437 of their wiki page
revisions. Conservative extraction found 206 pages with a deterministic gem
purchase whose product name matched the item, excluding ambiguous nested
templates, random rewards and differently named packs. This is a candidate
count, not a complete store inventory or evidence of refund eligibility.

The useful general pattern is **acquisition cost per copy**, not item appearance,
untradeability, catalog type, or rarity 999. The small set of explicitly
documented special refunds ranges from 1 to 4,000 gems and includes different
types; documented zeroes share types with positive-refund items. That sample
cannot support a reliable generic clothing/consumable payout or a probability
that all special items give gems. Rarity 999 is a sentinel, not usable input
to the ordinary rarity formula.

For otherwise-unverified legacy direct purchases, the new offline approximation
is `floor(gem purchase price / copies received / 10)`, per recycled copy. The
source facts are in `src/recycling-store-estimates.json`; shared
`estimateStoreRefund` performs the calculation without item-name branches.
For example, Grow Spray Fertilizer is sold as five for 200 gems, so the estimate
is 4 gems each, not 20 each. Mixed packs, random rewards, Growtoken/USD costs,
resale prices and unused seeds are not assigned purchase values.

The configurable `latestReleaseYear: 2016` is a **conservative offline modeling
choice**, not a wiki-defined eligibility boundary. It keeps this first
approximation within the era of the existing legacy store examples and does not
extend the 10% assumption to newer premium items. If a known direct-sale date
is later than the item's release, that date controls eligibility. Harvest Moon
Blast therefore remains unverified: its 2013 introduction predates its move
from a mixed pack to a standalone store purchase in 2020. Missing release
evidence is not converted into an invented date.

Eleven additional items now use this labeled estimate: Grow Spray Fertilizer,
Pinata Whistle, Spiritual Resonator, Punch Jammer, Zombie Jammer, Party-In-A-Box,
Cosmic Cape, Riding Bumblebee, Cave Blast, Weather Machine - Stuff and Riding
Raven. Individual item-page prices can differ from aggregate Store-page prices
(e.g. Pinata Whistle), and price changes need not change recycling refunds.
These are explicitly estimates, not verified live values. All source revisions
are linked in the data. Known exact/zero refunds always take precedence.

The dialog labels the estimate and the final payout message retains
`(offline estimate)`. Normal rarity items continue using the existing random
range; store estimates pay the calculated amount per copy without RNG, matching
the fixed-refund model. Unit and headless native checks cover per-copy pack
normalization, preview/credit consistency, unused seeds, confirmation handling,
atomic save failure, overflow and persistence.

## Refund policy (September 21 wiki follow-up)

The client catalog does **not** encode a complete recycling economy. A special
rarity of 999 and a `Gems Drop: N/A` entry are not proof of zero recycling value.
The previous blanket special-item exclusion was too restrictive.

`src/recycling-policy.json` now holds source-linked reward data, checked against
the private catalog by tests. Shared `recycleRewardPolicy` resolution is:

1. Protect basic tools/tiles.
2. Apply an explicit fixed refund, including documented zero-value removals.
3. Apply the historical 10% rule to the curated old-store item list.
4. Estimate random rewards for ordinary rarities.
5. Apply the labeled legacy store-price approximation described above.
6. Mark remaining special/unpriced items **unverified**, with zero as the current
   offline fallback, not a claim that the real game gives zero.

Refunds belong to the actual item ID, not its unused seed. They take precedence
over breaking-gem flags. Both the quantity dialog and transaction use the same
policy. Fixed payouts are multiplied by quantity without RNG; normal rarity
rewards still roll separately after final confirmation. Regular accounts still
trash without gems. Atomic saves, untradeable confirmation and overflow checks
apply equally to both reward types.

### Coverage, not a game-wide total

The original **22** was our implemented positive-refund count: eight explicit
wiki values plus 14 applications of the old-store rule. It was never a claim
that only 22 special items pay gems in the real game. The follow-up expands
the curated old-store list to **35**, for **43 positive refunds implemented**.
This is still partial coverage; the real-game total is unknown. Unverified
specials still pay zero in this offline version and are labeled accordingly.
The approximation follow-up adds 11 separately labeled store-price estimates
to those 43, without increasing the count of explicitly documented refunds.

### Explicit positive refunds

| Item | Gems per item | Wiki revision |
| --- | ---: | --- |
| Tiny Horsie | 2,500 | [Store 249369](https://growtopiawiki.com/index.php?title=Growtopia_Store&oldid=249369) |
| Beach Blast | 50 | [230669](https://growtopiawiki.com/index.php?title=Beach_Blast&oldid=230669), changed July 19, 2024 |
| Egg | 1 | [32760](https://growtopiawiki.com/index.php?title=Egg&oldid=32760) |
| Familiar Leash | 2,500 | [248779](https://growtopiawiki.com/index.php?title=Familiar_Leash&oldid=248779) |
| Mini Growtopian | 4,000 | [44277](https://growtopiawiki.com/index.php?title=Mini_Growtopian&oldid=44277) |
| The One Ring | 2,000 | [63136](https://growtopiawiki.com/index.php?title=The_One_Ring&oldid=63136) |
| Mini-You | 4,000 | [68446](https://growtopiawiki.com/index.php?title=Mini-You&oldid=68446) |
| Handlebar Mustache | 250 | [195016](https://growtopiawiki.com/index.php?title=Handlebar_Mustache&oldid=195016) |

The old-store list contains Small/Big/Huge Locks, Signal Jammer, Turtle Hat, Door
Mover, Growley Motorcycle, Change of Address, Monkey On Your Back, Carrot Sword,
Red Bicycle, Vending Machine, Fire Truck and Pet Slime. The follow-up also
includes Pleiadian Star Ship, Dragon Hand, Little Red Corvette, Stick Horse,
Ambulance, Riding Raptor, Mid-Pacific Owl, Unicorn Garland, StarBoard,
Thermonuclear/Mars/Undersea Blasts, Deluxe Grow Spray, Geiger Counter, Silkworm,
and the Sunny, Night, Arid, Rainy City, Warp Speed and Snowy weather machines.
Their individual page
revisions document direct gem prices, and the Store page supplies the 10% rule.
Applying that rule to this curated legacy list is an **inference**, not a direct
online measurement of each refund. No cutoff is inferred from numeric item IDs,
no market price is used, and a new store item or bundle does not automatically
qualify. The wiki does not define a complete legacy eligibility boundary.

### Retired refunds and conflicting observations

- [Vaccine Drop, revision 174790](https://growtopiawiki.com/index.php?title=Vaccine_Drop&oldid=174790)
  records 250 gems, then 25, then removal on February 24, 2022. The user reports
  seeing Vaccine Drops award gems; the date, quantity and payout are not yet
  known. The current snapshot retains the dated wiki zero pending that detail.
  This is an unresolved source conflict, not verified current-game parity.
- The six Vile Vial pages record removal of their 250-gem refund on August 4,
  2022; each has an explicit zero entry with its source.
- Diamond and Blue Gem Locks were changed to zero during
  [Anniversary Week 2026, revision 240661](https://growtopiawiki.com/index.php?title=Update:Anniversary_Week/2026&oldid=240661).
- World Lock remains zero following Store trivia; the old store description
  still says 200. This inconsistency remains documented.
- Med-A-Check's old 50-gem refund predates its change to a splicable rarity-63
  item in 2022, so it uses the ordinary rarity estimate.

The public wiki search API returned 32 pages for `recycled`; `recycling` was
also checked, then item source revisions fetched directly. This is not a
complete reward table. For example, the November 14, 2014 update says Fistful
Of Rings began awarding gems but does not specify the amount; no value is
invented for that item or extrapolated from The One Ring to all rings. Exact
fish rewards and random weights remain unknown.

Tests validate every policy ID/name against the private catalog, no seed
inheritance, fixed-vs-random previews, current vs retired values, and RNG-free
fixed stack rewards. Native ENet tests cover special/store refunds, ordinary
zero/max rolls, regular trash, untradeable cancel/confirm/replay, save failures,
gem overflow and restart. All verification is headless and silent.

## Chance-based ordinary-item policy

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
item's rarity. Rarities 100–998 are no longer arbitrarily excluded. After refund resolution, missing or nonpositive rarities and the special/no-rarity
sentinel 999 and above use the unverified zero fallback. Explicit gemless flags
suppress the ordinary rarity estimate, and protected basic tools/tiles pay zero. An untradeable or seedless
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
  World Locks remain zero here. The separate versioned refund policy above now
  covers documented fixed refunds and a curated old-store list.

The generic bound is an inference from these examples and the low-rarity scaling
in the existing community gem model. Uniform sampling is explicitly an offline
approximation, **not verified original-server probability weights**. Exact fish,
remaining store exceptions and unusual gem-drop overrides remain fidelity gaps.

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

## Earlier research (before the source-backed refund policy)

Exact original-game recycling payouts remain unverified. The native client label flag,
trash action, quantity dialog, untradeable confirmation and durable player gem
balance are already available. The remaining gap is a complete verified payout policy
covering ordinary items, seeds, fish and all special/store exceptions.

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
