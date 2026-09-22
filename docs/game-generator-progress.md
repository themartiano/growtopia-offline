# Game Generator implementation progress

This is a foundation checkpoint, not enabled gameplay. Game Generator and Game
Block remain unsupported for placement/import; the recorded substitutes remain
in saved worlds. No live server handler imports `game-rules.mjs` or
`game-tile-extra.mjs` yet.

## Evidence gathered

The [Game guide, revision 195992](https://growtopiawiki.com/index.php?title=Guide:Games&oldid=195992)
specifies configurable teams, lives, duration, score target, team capacities,
six signed score values, scoring respawns/resets, owner participation, late
joining, block-team permissions, and punch thresholds. Zero disables the
corresponding lives/time/score/capacity constraint. Staging platforms prioritize
selection; team graves and goals supply respawn/scoring positions. Flags can
be stolen and dropped on death. The linked
[official guide](https://www.growtopiagame.com/game-generator) returned HTTP 403
and has not been used as a verified source.

The private catalogue identifies Game Block as **1618/type52** and Game
Generator as **1660/type53**. The earlier planner test fixture had mixed these
names/IDs; it now uses the correct Game Block record. Type52 also covers staging,
flags, graves, goals, temporary broken/carried forms and Bunny variants.

Read-only client inspection establishes type52's extra16 with one team byte,
defaulting to grey4. Other colors are 0–3. Constructor table target
`0x100aa3e88` writes discriminator16 and grey4 at extra object offset0x60.
Extra16 codec target `0x100aa0334` selects that byte, copied at
`0x100aa0bf0` and advancing one byte at `0x100aa0bfc`. The pinned native test
uses universal SHA-256
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
Type53 constructs discriminator17; its full runtime contract needs further
inspection before a live serializer is enabled.

## Implemented foundation

`src/game-rules.mjs` requires explicit complete settings; it does not guess
online defaults. It provides detached, deterministic transitions for selection,
team/individual score totals, signed awards, deadlines, deaths and elimination,
last-puncher credit, and requested respawn/reset/restoration effects. Selection
accepts an externally ordered lottery, prioritizes staged candidates, honors
eligible staging colors, and balances remaining slots. The adapter must supply
the lottery and authorized candidates. Unlimited lives are distinct from zero
remaining lives. Match transitions do not modify their input and reject score
overflow before adoption. Score-caused respawns request no life deduction.

`src/game-tile-extra.mjs` defines the complete catalogue family and verified
extra16 codec but is intentionally not wired into general tile placement yet.

Unit coverage includes invalid configuration, owner exclusion, staging priority,
capacity and minimums, free-for-all, unlimited lives, team aggregation, ties,
exact deadlines, positive/negative scoring effects, block permissions, death
credit/elimination, last-standing awards, arithmetic conservation and pinned
native instructions.

## Unverified decisions and next integration work

Stable team-color tie breaking, full staged-team overflow rejection, signed
32-bit configuration bounds, automatic finish on the last remaining side, and
returning all tied leaders are provisional local decisions. Last-standing
awards are credited once to the team through one member's score; final native
scoreboard representation still needs verification. These choices must be
checked while implementing the server adapter, not described as proven online
parity. Exact defaults are still unknown.

Remaining work includes generator/tile editors and ownership, persistent
configuration, staging selection from actual positions, late joins and exits,
player punches, flag stealing/carrying/drops/delivery, goal contact debouncing,
team grave respawns, game-block temporary replacement/restoration, native
team/score/timer/effect/audio packets, and durable interrupted-match recovery.
Then run multiplayer native protocol tests before restoring the six associated
Game Block/Generator placeholders. Challenge timers/flags are a separate system
with prize inventory and supporter eligibility; Scoreboard opens world rankings
and is not the Game Generator's score display.

GUI and audio playback remain paused. All 25 remaining placeholder tiles are
unchanged by this checkpoint.
