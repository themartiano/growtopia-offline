# Lucky Clover reward support

Checked 2026-09-22. Lucky Clover is the shared prerequisite for Pot O' Gold's
Rainbow Silk Scarf drop. It previously had inventory crafting support but no
consumable effect or reward implementation.

## Sources and limits

The public [Lucky Clover wiki, revision 240549](https://growtopiawiki.com/index.php?title=Lucky_Clover&oldid=240549)
states that consumption grants Lucky! for thirty minutes, with a ten-percent
chance of enhanced block drops and up to five times the gems. Rabbit's Foot and
Songpyeon do not stack with it. Those two effect sources, Apology Weekend stacking,
Money Aura's event drop, native luck particles and exact consumption/expiry
messages remain unimplemented; this checkpoint does not claim full luck parity.

The public [GTopia ItemInfo.cpp](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Item/ItemInfo.cpp),
`GetBlockSpawnInfo`, supplies the compatibility policy for a successful luck roll:
return the block unless DROPLESS, independently return its eligible seed with a
one-in-four roll, and continue into gem calculation. It sets the base gem to one
and multiplies the rarity-based reward by five when that rarity branch applies.
Low-rarity blocks with no rarity amount retain one gem. SEEDLESS/GEMLESS/special
exclusions remain intact. This code is community evidence, **not proof of exact
current official probability distributions**. In particular, a successful luck
roll produces one block rather than adding another copy to the ordinary block
roll. That choice follows the reference and remains subject to verification.

The [Pot O' Gold wiki](https://growtopiawiki.com/w/Pot_O%27_Gold) confirms up to
200 gems and a chance of Ride'O'Gold, plus Rainbow Silk Scarf with active Clover.
It provides no rare-drop probabilities, while its automatic infobox shows the
ordinary rarity-derived range rather than the described special reward. Treasure
placement and approximate drops are now implemented separately; see
[treasure evidence](treasure-evidence.md) for the remaining uncertainty.

## Implementation

The existing temporary-consumable transaction consumes one owned Clover and
persists its absolute 30-minute deadline with inventory and consumption XP.
Reusing Clover refreshes one effect rather than stacking it. Existing direct-use,
inventory activation, Guardian and Xenonite checks apply. Player Info shows the
remaining Lucky! timer and whether world restrictions suppress it.

The final authorized ordinary block break rolls luck once, only while the effect
is effective and unexpired. A failed roll preserves the existing ordinary loot
path. A successful roll stages block, seed and gems in the same world after-image;
invalid entropy or exhausted object capacity rejects the complete break. Ordinary
lock protection, permanent-item returns, growing trees and catalog exclusions
remain authoritative. Mature tree harvesting has no new luck modifier.

Gemmin' Juice's separate doubling roll applies after the lucky gem calculation.
This stacking is a local compatibility choice; the sources above do not establish
the interaction. The bounded tile gem staging limit grows from 498 to 2,490,
the largest admitted ordinary rarity reward with both effects, and retains native
1/5/10/50/100 denominations. There is no direct balance credit: gems remain ground
objects and use normal pickup. Persistence precedes destruction and reward packets.

## Verification

1,079 unit tests pass. New tests cover consumption, refresh, deadline/reload/expiry,
Player Info, Xenonite suppression, the exact 10% and 25% boundaries, eligible
block/seed/gem combinations, exclusions, combined gem upper bounds, rejected
entropy, object-ID exhaustion and no source mutation.

Native `--lucky-clover-only` passes activation, deadline-preserving restart,
block/seed/gem drops, Gemmin' Juice stacking, an interrupted player-file save,
exactly-once reward and XP recovery, no reward packets before persistence,
replayed empty punches, expiry and Xenonite restrictions. All testing is headless;
no client GUI or sound playback was launched. Native luck presentation remains
pending and is not simulated with an invented character flag.
