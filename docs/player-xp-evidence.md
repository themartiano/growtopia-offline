# Earned player XP: evidence and integration requirements

The runtime has configurable profile levels from 1 through 125, defaulting to
125 for the creative sandbox. It does not persist earned player XP or advance
levels from ordinary gameplay. This remains a common gameplay gap, not a
completed feature. No XP formula has been enabled in the runtime.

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

A candidate pure model was evaluated locally for transitions, overflow and cap
handling, then kept outside the repository because passing arithmetic tests does
not settle these gameplay differences. Do not count it as runtime coverage.

## Rewards and feedback still to establish

GTPS3 World.h line 19866 awards `max(1, floor(rarity/5))` for ordinary breaking
only in a branch where the item has a nonzero maximum gem yield. Line 17779
similarly awards harvest XP, gated by the source block's gem yield but using
the seed rarity. Neither should be generalized to every item without checking
exceptions and corroborating actual reward values. Provider, building,
firefighting and achievement XP are separate paths. Boosted XP involves
additional playmods and randomness whose exact behavior remains unverified.

Its level-up feedback uses a world-scoped bubble, console line and particle 46,
with staggered effects for repeated levels. Mini-You at level 50 is an inventory
reward with its own entitlement state; it cannot be implemented as a cosmetic
level label change.

## Required local integration

Persist XP with the existing player after-image in the world/player transaction,
so failed or replayed breaks/harvests cannot grant XP independently of their item
and world results. Player saves currently use schema 6; migration must preserve
all existing data and explicitly handle unknown historical XP. Preserve users'
existing creative levels. Define how explicit profile-level edits interact with
earned XP before enabling awards. Surface the progress in native self-info and
status, then verify multi-level transitions, the cap, denied/replayed actions,
world-wide feedback, reward capacity failures, transaction recovery and restart.

Investigation used read-only public references and no GUI or audio playback.
