# Earned player XP: evidence and integration requirements

The runtime has configurable profile levels from 1 through 125, defaulting to
125 for the creative sandbox. It persists tracked XP and now awards one base XP
per extinguished fire, successful supported-provider harvest, or consumed
supported temporary-effect item. Broader XP progression remains a common gameplay gap;
ordinary break/harvest base awards are now integrated as described below;
boosts and milestone items remain unimplemented.

## Base farming awards (2026-09-22)

Successful ordinary block destruction and mature-tree harvesting now award
`1 + floor(rarity / 5)` XP, using the removed block or harvested seed's rarity.
This follows the explicit formula in the [wiki Leveling page](https://growtopiawiki.com/w/Leveling)
and the pinned [GTopia tile handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileChangeRequest.cpp#L726)
(harvest at line 726; destruction at line 958). The wiki's older prose says
round up, which disagrees at multiples of five; the explicit formula and this
independent implementation agree on adding one. This replaces no previously
earned credit. It is a source-backed base policy, not observed official-server
validation of every special item or XP modifier.

As in that reference, rarity 999 is excluded, permanent blocks do not earn break
XP, and breaking immature trees earns none. Awards do not depend on the random
gem/item drop outcome. Placement, planting and gem collection grant no additional
farming credit. Provider harvest remains its separate one-XP action.

The XP/profile after-image is saved with the removed tile and rewards, including
ordinary ground loot and Tea Basket inventory harvests. Partial hits, rejected
actions and empty-tile replays cannot award credit. Level-up feedback is published
only after commit. At level 125 the existing capped balance policy applies.

`--farming-xp-only` passes against the real headless server: foreground/background
finishing hits; a rarity-15 boundary; ordinary/Basket harvest; denied, partial,
replayed, immature-tree, special-lock and placement exclusions; same-world
level-up feedback; both world-write and player-write interruption with exactly-once
XP/reward recovery; and restart. The complete unit suite passes 1,047 tests.

## Conflicting progression representations

Pinned [GTPS3 add_peer_xp](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L3030)
adds to a current-level balance, checks `50 * (currentLevel² + 2)`, increments
level and subtracts a cost. It can loop across multiple levels, but its
`required` variable is calculated before that loop, so copying it literally
would subtract an outdated cost on later iterations. Its `level <= 125` guard
also permits reaching 126. Those are not reliable cap/overflow semantics.

Pinned [GTopia GiveXP](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp#L968)
instead keeps a cumulative progress value and derives level using a square root
of `XP / 50 - 2`, capping at 125. Its initial progress is 150. This is materially
different from summing per-level costs and cannot be treated as an equivalent
implementation.

The [Growtools calculator](https://gt.kbab.lt/pages/level-calculator) describes
summing per-level costs, but its worked example uses levels 6 through 10 for a
player advancing from 5 to 10. GTPS3's loop instead checks current levels 5
through 9. This introduces another indexing discrepancy. The calculator is an
independent implementation, not official-server validation.

A candidate pure model was initially kept outside the repository because the
cost indexing was unresolved. The independent calculator follow-up below now
corroborates the current-level indexing. The model has since been integrated
with the limited gameplay awards documented below.

## Rewards and feedback still to establish

GTPS3 World.h line 19866 awards `max(1, floor(rarity/5))` for ordinary breaking
only in a branch where the item has a nonzero maximum gem yield. Line 17779
similarly awards harvest XP, gated by the source block's gem yield but using
the seed rarity. Neither should be generalized to every item without checking
exceptions and corroborating actual reward values. Provider, building,
firefighting and achievement XP are separate paths. Boosted XP involves
additional playmods and randomness whose exact behavior remains unverified.

Its level-up feedback uses a world-scoped bubble, console line and particle 46,
with staggered effects for repeated levels. Its Mini-You-at-50 reward is also
disputed: the community [leveling guide](https://growtopia.fandom.com/wiki/Leveling)
distinguishes Mini Growtopian at 50 from Mini-You at 50 plus two years of account
age. The catalogue confirms these are distinct IDs (1400 and 2278). Therefore
do not copy the reference's reward branch without establishing entitlement
conditions. Rewards cannot be implemented as cosmetic level label changes.

## Required local integration

Persist XP with the existing player after-image in the world/player transaction,
so failed or replayed breaks/harvests cannot grant XP independently of their item
and world results. Schema-7 persistence below preserves existing data and
explicitly handles unknown historical XP and creative level edits.
Surface the progress in native self-info and
status, then verify multi-level transitions, the cap, denied/replayed actions,
world-wide feedback, reward capacity failures, transaction recovery and restart.

Investigation used read-only public references and no GUI or audio playback.

## Independent calculator follow-up (2026-09-15)

The [Sevynix level calculator](https://www.growtopiacalculator.com/level-calculator)
publishes its arithmetic in
[`level-calculator.js?v=1.0.1`](https://www.growtopiacalculator.com/js/level-calculator.js?v=1.0.1).
The fetched script has SHA-256
`57413f4d3679f8302ae9b9e000b69fd9d51e696fd52759b2a11d4d01d6898005`.
It indexes costs by the current level, starting at level zero, and sums
`50 * level * level + 100` for current through target-minus-one. This independently
agrees with GTPS3's current-level cost indexing, rather than the earlier
Growtools worked example or GTopia's cumulative square-root representation.

Evaluating that arithmetic gives 100 XP from 0 to 1, 150 from 1 to 2,
13,250 from 5 to 10, and 32,175,000 from 0 to 125 (32,174,900 from 1 to 125).
These are reproducible calculator results, not observed official-server
transitions. The source's stated real-data derivation is not accompanied by
captures or a versioned measurement dataset. Its level-zero start also differs
from the local editable profile's minimum level one. This narrows the model
choice but does not establish all reward rules, boosters or migration policy.

## Tested progression model

`src/player-xp.mjs` now implements that corroborated cost schedule for levels
0 through 125, with a pure award transition and strict state validation.
It recomputes cost for each crossed level, returns every level-up for later
feedback, and saturates at level 125 with no residual credit. This is the
model's bounded representation; it does not claim an exact official at-cap
UI or save representation. Awards up to the largest safe integer remain safe
because subtraction is bounded by the 125 possible transitions.

Tests cover known totals, all 125 boundaries, split versus combined awards,
multiple levels, residual credit, immutable input, cap handling and corrupt
state. Earned rewards, UI updates and atomic action integration remain required.
The model-only checkpoint passed 993 unit tests; it did not claim native XP
awards or level-up behavior.

Further reward research also found a concrete discrepancy: the community guide
and a [2016 player calculation](https://growtopia.fandom.com/wiki/User_blog:LightningWizardz/GROWTOPIA_FORMULA_(Rough_Calculation_Mode))
describe `1 + floor(rarity / 5)`, while GTPS3 uses `max(1, floor(rarity / 5))`.
These differ for ordinary rarities of five and above; rarity 100 gives 21
versus 20. The guide's own introductory rounding description also differs from
its formula. This remains unresolved reward evidence, not a runtime award rule.

## Player save and recovery integration

Player schema 7 adds nullable `progression`: either unknown historical credit
(`null`) or the validated `{level, xp}` state. Its level must match the saved
profile. Schema 1-6 migration preserves existing levels and records unknown
credit without inventing past XP; schema-6 originals receive a schema-7 backup.
Missing, malformed, out-of-range or level-mismatched schema-7 progress rejects
before writes. Existing single-player and two-player journals carry progression
in the same player after-image, and legacy journals still migrate during recovery.

Ordinary inventory saves and world/player transactions preserve tracked XP by
default. Creative profile edits preserve it for name/skin changes; an explicit
level change clears it to unknown. Player defaults remain creative level 125.
No XP has been granted merely by login or migration.

The complete unit suite passes 996 tests. New persistence cases cover migration,
paired players, an interrupted level transition, idempotent recovery, corrupt
journals and byte preservation. Native `--wide-inventory-only` passes with a
tracked XP fixture through inventory transfers, restart, rejected oversized
saves, name/skin edits and a creative level override. Gameplay awards and their
native level-up feedback were still unimplemented at that persistence checkpoint;
the later sections document their subsequent integration.
The existing native `--trade-recovery-only` group also passes with schema 7,
including admission blocking, both participant saves and a second restart.

## Player information display

Player Info and requester-only `/status` now read the saved progression and
show current XP, the next-level cost and remaining amount. Unknown historical
credit stays explicitly unknown; a tracked capped state shows maximum level.
Both use the same validated formatter and existing text primitives. This does
not claim the original client's exact XP-bar layout.

The additional unit case covers unknown/zero/partial/capped progress across
both displays and preserves its input. Native inventory checks verify both
pages before and after name/skin edits, creative level changes and restart.
All 997 unit checks are verified: 995 passed in the main invocation; the two
native compiler checks passed separately using the installed Command Line
Tools after the selected Xcode toolchain reported an unaccepted license.
No GUI or audio playback was performed at that checkpoint.

## First gameplay award: firefighting

Successful Fire Hose or Water Bucket extinguishing now awards one base XP,
corroborated by the community leveling guide and the linked 2016 player
calculation. Rejected or already-extinguished targets grant nothing. An unknown
balance begins counting from zero at the existing profile level when its first
award occurs; historical earnings are not reconstructed. Capped creative
profiles earn no further XP and retain unknown history.

The fire removal, water/tool inventory result, fire count, progression and
updated profile level are committed in the same player/world journal. Only
after durable success does the server publish the new appearance and, upon
crossing a level, the reference's same-world bubble, console line and effect 46.
The established native particle codec supplies its spatial framing. This award
is only one XP, so a single action cannot cross more than one level.

All 998 unit tests pass. Native `--fire-xp-only` verifies the 2-to-3 transition,
one additional XP, duplicate-punch rejection, same-world feedback and exclusion
of another world, restart, and recovery after an actual player-save failure.
The packet tests do not prove rendered effects or audible feedback. Bonuses,
level-50 item entitlements and other XP-earning actions remain unfinished;
this is base firefighting XP, not complete XP parity.

The native fire-XP fixture now also exercises Water Buckets directly. A missing
bucket leaves the fire and XP unchanged; extinguishing with one bucket removes
that bucket and awards one XP. A replay without another bucket and a successful
ordinary water fill earn no XP. A forced player-save failure then verifies that
startup recovery completes the bucket debit, extinguished tile, fire count and
XP together before native login, without publishing a premature inventory
update. The expanded `--fire-xp-only` group passes. Unit coverage remains 1,000
passing tests; this follow-up changes the native fixture, not runtime behavior.

## Supported-provider harvesting

Successful harvests of the eight implemented provider reward mappings now award
one base XP, as documented in the community
[leveling table](https://growtopia.fandom.com/wiki/Leveling). The reward objects,
provider cooldown, player progress and any level change share one transaction.
The same post-commit feedback path handles provider and firefighting level-ups.
Charging, unauthorized and reward-rejected harvests grant nothing; breaking a
provider is not treated as a successful harvest.

All 1,000 unit tests pass. Native `--provider-xp-only` verifies a Cow reward and
level-up, charging/repeated/unauthorized punches, restart and a forced save
failure: no reward object is published before failure, then recovery restores
the reward, cooldown and XP exactly once. This adds base XP only to already
implemented provider harvests; unsupported providers, XP bonuses and milestone
rewards remain incomplete. Original-client effects and audio are unverified.
The existing native provider-punch regression also passes its owner/listed/public/
private permissions, Cow/Science Station damage, ATM recovery, instant-break and
Fire Hose cases. The expanded fire-XP/Water Bucket recovery group passes after
sharing the level-up publication helper.

## Partial-save regression

The complete run at `9fb79d5` stopped after 67 groups when an inventory-only
world/player save omitted `profile`. Its default `{}` normalized to creative
level 125 while saved progression retained a lower level, correctly triggering
the XP/profile consistency check. Both partial save entry points now default to
the existing saved profile. Explicit profile changes keep their existing rules.
This also prevents inventory-only writes from resetting names or skin colors.

The persistence test now exercises both omitted-profile paths with nonzero XP
and a renamed level-2 profile. All 1,000 unit tests pass. A new complete native
regression is still required; the failed run is terminal, not a passing baseline.

The follow-up partial-write audit extended preservation to equipment, controls
and respawn. Omitting those fields now retains their saved values; explicit
empty objects or a null respawn still clear them. A new test checks both save
entry points with equipped clothing, customized settings, a saved respawn,
nonzero XP and gem/fire balances, then verifies explicit clearing. All 1,001
unit tests pass. The native wide-inventory fixture now performs both partial
writes before login and still verifies equipped flags above slot 255, saved XP,
profile edits and restart successfully. The isolated full run remains at the
earlier `206dfbc` checkpoint and does not verify this follow-up yet.

## Temporary consumables

The existing temporary-effect consumption path now awards one base XP for each
item actually consumed, following the community leveling table's consumable
award. The inventory debit, effect/deadline, XP and profile level share the
existing journal. Guardian and Xenonite rejection precede this award. Exhausted
stacks cannot award XP. Ordinary consumption and level-up consumption each
publish one appearance update after the committed inventory.

All 1,001 unit tests pass. Native `--consumable-xp-only` checks Blueberry
consumption across a level boundary, a second consumed item, stack exhaustion,
one appearance update, restart and a failure writing the effect sidecar. Recovery
completes the debit, XP and effect once before login; a second restart grants
nothing again. This does not add XP to every consumable family yet, and XP
bonuses and milestone item rewards remain separate gaps.
The existing native `--guardian-only` regression also passes its blocked-use
checks, including unchanged player inventory, XP and temporary effects.

Experience Potion (1488) was also checked against the private catalogue and
GTPS3's pinned handler at World.h line 21826. Both specify 10,000 XP and the
catalogue restricts use to oneself. The reference consumes at the cap but uses
the previously identified broken level-up loop; that does not establish correct
official cap behavior. The implementation below uses that reference's capped
consumption behavior provisionally.

## Experience Potion and multiple level transitions

Inventory activation of Experience Potion (1488) now consumes one item and
awards exactly 10,000 XP in one player/world transaction. It is bound to the
requesting player and rejected before writes when a Guardian blocks consumables
or the stack is exhausted. The planner recomputes each crossed level's cost.
The reference's capped consumption is retained: a level-125 player consumes
the potion without further XP or level-up effects. That cap policy remains
reference-derived, not official-server verified. XP bonuses and milestone item
rewards remain incomplete.

The shared post-commit level-up publisher now sends a bubble, console line and
particle for every crossed level, with 500-ms increments. The existing native
particle dispatcher evidence identifies its signed millisecond delay at outer
packet offset 24; the same field schedules variant callbacks. Appearance is
published once at the committed final level. No server timers can follow a
player into another world after the award.

All 1,004 unit tests pass. Native `--experience-potion-only` verifies a level-2
balance of 299 becoming level 8 with 2,749 XP, all six notices and particle
delays for two same-world clients, exclusion of another world, exhausted and
Guardian-blocked activations, restart, capped consumption and forced-save
recovery without premature success feedback or replayed XP. The existing
fire-XP regression also passes after the shared feedback change. No GUI or
audio playback was used.

The full native run at `206dfbc` failed after 103 groups: the older local-identity
fixture replaced a level-73 profile with a default-level profile while retaining
its XP. That fixture now explicitly clears XP when seeding its independent
profiles. Its focused native regression passes with pre-existing level-73 XP;
the production profile/XP consistency guard is unchanged.

Direct tile use of Experience Potion now shares the inventory-activation
transaction. The catalogue's self-only restriction is enforced using the
existing 20-by-30 avatar overlap geometry: the selected tile must overlap the
requesting player's current position. The packet's claimed avatar ID cannot
select a different recipient. This geometry is the local targeting model;
official-client edge targeting remains unverified without GUI evidence.

The expanded native potion check passes direct self-use, air and other-avatar
rejection, forged avatar IDs, Guardian blocking through both entry points,
exhaustion and restart. All 1,004 unit tests pass. The isolated full regression
remains frozen at `1edb911`; it does not cover this later direct-use extension.

## Cuddly Bunny consumption

Cuddly Bunny (616) now awards the same one base XP used for supported temporary
consumables. Its existing self-targeted action and inventory activation share
one handler, committing the debit, profile and XP before its Awwww/love feedback.
Inventory activation selects the requesting avatar's tile. Guardian blocking,
empty targets and exhausted stacks grant no XP and consume nothing.

All 1,004 unit tests pass. The expanded `--consumable-xp-only` native check covers
both bunny entry points, a level transition, Guardian and air rejection, last
item use, exhausted replay, restart and a forced player-save failure. Recovery
completes the debit and XP once, with no premature inventory or love action;
a second restart grants nothing again. This does not establish the XP rules of
every remaining consumable, and bonuses/milestone rewards remain unfinished.
The full regression at `1edb911` does not include this follow-up.

The next targeting audit inspected GTPS3's `616_0` cutewords mapping and
[recipient handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L22672).
It selects a clicked player, debits the giver, and directs the bubble, love
action and eating cue to that recipient. The local handler now accepts other
connected avatars in the same world, prioritizing the giver if avatars overlap.
Avatar selection uses actual session positions, never the packet's claimed ID.
Only the giver's inventory and XP change; the recipient receives presentation.

The expanded native consumable check passes with three clients: giver, recipient
and another world. It verifies giver debit/XP, unchanged recipient save,
recipient-attributed bubble/action, exclusion of the other world and the
`audio/eat.wav` cue positioned on the recipient. Muted observers receive no cue.
The complete unit suite passes 1,004 tests; no audio was played.

The presentation follow-up adds the flying-item packet after commit and matches
the pinned reference's colored, quoted reaction text. The flight uses the
already verified subtype-19/mode-5 codec: source at giver position plus (10,16),
target at packet offset 12, item 616 at offset 48 and quantity one at offset 52.
GTPS3 places its giver ID in the quantity slot; the local packet instead keeps
the single-item quantity used by the corroborated GTopia codec. Existing private
client byte checks prove that codec's dispatch and recipient routing.

All 1,004 unit tests and the expanded native consumable check pass. Two
same-world clients receive the correct position/recipient/item/quantity fields;
another world receives no flight. The interrupted-save assertion also excludes
premature item-effect packets. Actual rendered motion and audible fidelity still
require GUI verification, which remains paused at the user's request.

## Full-suite fixture reset audit

The full run at `1edb911` stopped after 105 groups. World chat had earned XP at
level 17; world-power setup then replaced that profile with a default level-125
profile while retaining the level-17 balance. The consistency guard correctly
rejected the mismatched fixture. This run is terminal, not a passing baseline.

All 15 remaining fixture saves that explicitly replace a profile now explicitly
reset its XP history too. Omitted profiles and saved-profile round trips still
exercise normal XP preservation. No production validation was relaxed.

The new `--xp-fixture-transitions-only` native sequence passes world chat,
world powers, trade recovery and player trading consecutively, including the
observed custom-level transition. Both headless argument/filter unit checks
pass. A fresh complete regression is still needed for the current runtime and
all corrected fixture sequences.

Trading now has native checks with distinct nonzero progress for both players,
rather than unknown-history fixtures. Successful exchanges preserve level and
XP; interrupted final commits and startup recovery retain each player's balance
and show it through native `/status` after restart. The four-group fixture
transition sequence passes, alongside all three XP persistence unit tests. See
[trade XP coverage](trading-evidence.md#earned-xp-preservation). The live full
regression remains frozen at `4c56ff7` and does not include these stronger checks.
