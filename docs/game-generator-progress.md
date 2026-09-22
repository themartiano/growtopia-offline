# Game Generator implementation progress

This is a foundation checkpoint, not enabled gameplay. Game Generator and Game
Block remain unsupported for placement/import; the recorded substitutes remain
in saved worlds. No live server handler starts matches yet. The shared world
codec now understands `game-tile-extra.mjs`, so staged game worlds can retain
their team fields through serialization and reload.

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
extra16 codec. It is wired into world serialization/normalization, but general
tile placement remains disabled until the match adapter is ready.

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
team/score/timer/effect/audio packets, and use of the durable transition saver.
Then run multiplayer native protocol tests before restoring the six associated
Game Block/Generator placeholders. Challenge timers/flags are a separate system
with prize inventory and supporter eligibility; Scoreboard opens world rankings
and is not the Game Generator's score display.

GUI and audio playback remain paused. All 25 remaining placeholder tiles are
unchanged by this checkpoint.

## World transition checkpoint

`src/game-world.mjs` now stages actual world/runtime after-images for Game Block
hits and temporary replacement, flag/egg ownership and death drops, goal entry
scoring, player hit thresholds, stop/reset, and time expiry. It uses the real
LocalWorld team codec. No transition credits inventory or creates ordinary
item drops. A dropped game flag remains a distinct match object, preserving
whatever foreground is at its drop location.

Cleanup restores only recorded game foreground IDs, preserving backgrounds,
paint/water flags, area-lock parents, world objects and unrelated tiles. An
unexpected game foreground/team replacement rejects the transition instead of
overwriting the edit. Starting over an unrecovered temporary tile is rejected.
A mid-match world plus runtime JSON round trip retains a carried flag and
partial block damage, and can then restore the original game tiles.

The Game Block catalogue supplies its two-second damage-healing interval.
Goal contact is tracked per player so repeated movement on the same goal does
not repeatedly award points; leaving and re-entering does. Multiple awards from
one contact are calculated together before the victory check. A positive award
still requests a scoring respawn when another award cancels its score value.
Reset clears game damage/contact state and returns flags to their sources.

Additional provisional decisions requiring live/reference validation are:
one carried flag per player, additive goal and flag points on delivery,
captured flags remaining missing until reset/end, ordinary-flag/egg goal-family
matching, and rejecting friendly-team punches. These match the current reading
of the catalogue/guide but are not proven by an online capture. Do not restore
the imported Game Block/Generator substitutes based only on these tests.

The engine produces requested effects; the adapter still must resolve player
positions, enforce normal punch reach/death cooldown, choose team graves,
complete score-caused respawns (including flag handling), send native packets,
and commit transitions through the durable saver. Late joins/exits and the actual network UI
remain unfinished. Existing imported worlds and all 25 placeholders are unchanged.


## Interrupted-match recovery checkpoint

`src/game-recovery.mjs` and `LocalSandboxStore.saveGameTransition` now persist
original game foregrounds in the same atomic world save as temporary blocks and
flags. A finished match removes the marker only after its originals are restored.
Player membership, score and partial damage remain transient: a server restart
cancels an interrupted match rather than resuming its clock or players.

Server startup first rolls pending world/player transactions forward, then
restores interrupted games before admitting players. Ordinary world inspection
and loading preserve the recovery marker and do not cancel active matches.
Recovery validates every record before writing, rejects conflicting tiles or
teams, and restores only the recorded foregrounds. Unrelated raw save fields,
backgrounds, flags, players and world objects remain intact. A partial multi-world
cleanup is retryable; completed worlds are not rewritten on the next attempt.

Seven isolated persistence tests cover successful recovery, finished matches,
failed writes without cache adoption, malformed records, player transaction
ordering, preservation and partial recovery. The native headless
`--game-recovery-only` test confirms startup fails readiness on an unwritable
recovery save, retries successfully, and restores blocks/flags before admission.
The existing native checkpoint-recovery test also passes with this startup order.
These tests do not enter a Game Generator world or verify its live gameplay/UI.
The six Game Block/Generator substitutes and all 25 remaining placeholders stay
in place pending the live adapter and native feedback contract.
