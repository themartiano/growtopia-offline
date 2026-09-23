# Imported-world restoration progress

The user's 22-family list comes from the original import report. Support means
working native data and gameplay, not merely changing the replacement sprite.
Remaining work is ordered by prevalence in the imported collection, with related
mechanics grouped where useful. Missing original sign text, links and event
configuration are not recoverable from planner layouts alone.

## Acid: enabled and restored (2026-09-22)

The pinned catalog has one type-136 item, Acid (726). The private v5.55 ARM64
constructor dispatch at `0x1012be3e2`, indexed by item type minus two, sends
types 16 (lava), 25 (pain) and 136 (Acid) to `0x100aa42c0`: the epilogue with
no extra record. Acid therefore uses an ordinary eight-byte tile. Placement,
normalization, persistence, full-world serialization and planner conversion now
admit this type. No copied game assets are included in Git.

Acid collision is separate from generic pain: `0x1009bfb6c` selects the Acid
branch, `0x1009c02a0` calls `0x1009beacc`, and `0x1009beb18` ORs movement bit
`0x10000000`. The server previously ignored this bit. It now applies two points
of damage from the existing normalized ten-point health model, killing after
five contacts and recovering after five seconds of inactivity. Heat resistance
and temporary heat immunity do not suppress Acid damage. These base behaviors
agree with the [Acid wiki entry](https://growtopiawiki.com/w/Acid).
Client-owned collision knockback and `audio/ouch.wav` remain native. Krampus
Crampons' Acid Proof bonus still needs implementation; final rendered/audio
fidelity remains unverified while GUI testing is paused.

`node tools/restore-planner-acid.mjs` previews restoration from the original
installed-world report and checksum-pinned planner layouts. With the server
stopped, add `--apply` to publish. It only changes recorded Acid replacements
whose complete tile still matches the imported baseline, skips edited tiles,
preserves other save fields and writes exact original files under ignored
`data/planner-restoration-backups/`. A repeated run makes no further changes.

The actual local saves were restored after verifying no live server on the
project/default ports: PARKOUR 44, BLARNEY1 59, BLARNEY2 57, BLARNEY3 8,
BLARNEY4 4, BLARNEY5 15, BLARNEY6 78, BLARNEY7 330 and BLARNEY8 105.
All 700 original IDs are present; comparing against the backups proves all
other save fields unchanged. START remains untouched.

Verification: 1,052 unit tests pass, including pinned executable byte evidence,
literal Acid tile bytes, four-fist/three-Pickaxe durability, independent contact
damage, safe/idempotent restoration and all 700 original planner tiles.
`--acid-only` passes native placement, destruction events, restart and five-hit
death with and without Fireproof boots. All 16 imported worlds pass the separate
native map-entry/restart/menu suite. No client GUI or audio was launched.

## Evil Eye: enabled and restored (2026-09-22)

Evil Eye (1226, type 45) now has ordinary placement, native punch toggling,
lock permissions, contact death, break rewards and persisted state. It starts
closed. Each surviving permitted punch toggles ON and accumulates normal
catalogue damage: six Fist hits or five Pickaxe hits, healing after three seconds.
The client receives type 8 for native cracks/toggling; the final hit uses the
ordinary destruction event. Closed eyes are safe; active eyes trigger the shared
death/respawn path. Existing collision-type-9 rules also handle drop placement,
pickup obstruction and seed support according to ON state.

Evidence:
- [Evil Eye wiki](https://growtopiawiki.com/w/Evil_Eye), fetched through the public
  MediaWiki parse API: punching opens/closes it; only the open state is deadly.
- The pinned private client constructor maps type 45 to the no-extra epilogue
  `0x100aa42c0`, so the tile is exactly eight bytes. Its damage handler checks
  type 45 at `0x100a8f1a0` and XORs flag `0x40` at `0x100a8f1c8`. Steam Spikes
  and Angry Adventure Gorilla have explicit exclusions immediately before it.
- Collision at `0x1009bfaec` checks type 45; ON bit 6 branches to the same death
  handler as type-6 hazards. Byte-level regression assertions pin these branches.
- [GTopia PunchTile](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileInfo.cpp)
  independently corroborates simultaneous damage and ON toggling.

Only the reviewed Evil Eye member is admitted from type 45. Steam, proximity,
adventure and airlock triggers remain separate work. Evil Eye's catalogue does
not mark it wrench-editable; no unsupported settings dialog was added. Automatic
Growganoth/Carnival switching is event-specific and remains pending. Planner
files contain no original switch states, so restored eyes begin closed rather
than inventing event timing. Native GUI/audio fidelity remains unverified.

`node tools/restore-planner-tiles.mjs` now previews all audited restorations;
`--apply` requires the server stopped. The Acid-only command remains compatible.
These two families share their placeholder's no-extra, initially-off baseline;
future families with extra data must supply a separately verified baseline.
Only unchanged recorded tiles are replaced, with exact backups and idempotence.

The actual saves restored **164 Evil Eyes**: BLARNEY5 137 and BLARNEY8 27.
Comparison against backups confirmed only those foreground IDs changed. START
and all previous Acid restorations are unchanged. The collection now has
**864 / 1,173 original tiles restored (74%)**, with 309 replacements remaining.

Verification: 1,057 unit tests pass. `--evil-eye-only` checks owned placement,
closed/active contact, broadcast toggles, restart, death/respawn, six/five-hit
breaking and visitor rejection through native ENet. All 16 imported worlds pass
native entry and restart checks. The full `--mechanical-interactions-only`
regression also passes for all 133 toggle items and their applicable editors;
its older fixtures now move into valid range before punches and after reconnect.
No client GUI or audio was launched.

## Silkworm: core care enabled and restored (2026-09-22)

Silkworm (3316, type 72) now has its native extra record and timer projection,
owned placement with the 40-pet cap, lock-protected feeding/watering, Wrench
rename, illness/Antidote, Soul revival, maturity-checked silk harvesting,
supercharging, and Leash/Saddle wearable conversion. Food colors come from all
56 rows of the pinned wiki guide. Exact supply increments, color blending,
ordinary random payouts and revival state are documented local approximations;
Toy/decorations and final native animation/audio parity remain pending. See
[Silkworm evidence and limitations](silkworm-evidence.md).

Restored all **75 UGLYCOMP Silkworms** from unchanged Daisy placeholders. Their
original layout is retained despite exceeding the ordinary placement cap.
Planner files have no pet history, so they begin newborn and grey with the native
six-hour initial supplies. Rerunning restoration leaves existing pet care state
unchanged. Exact backups and tile-by-tile comparison confirmed no other save
fields changed; START remains untouched.

The collection now has **939 / 1,173 original tiles restored (80%)**, with
**234 replacements across 19 families** remaining. Restored appearance/core
behavior does not imply complete parity for every event or special interaction.

Verification: 1,075 unit tests, native Silkworm care/harvest/rename/access/restart
and interrupted-save recovery, and native entry/restart for all 16 planner worlds
pass. No client window or audio playback was launched.

## Pot O' Gold: enabled and restored (2026-09-22)

Pot O' Gold and the related Mystery Block now use their native no-extra format,
owned placement, catalog durability, normal crack/destruction packets and
transactional ground gems. Pot supports facing, Ride'O'Gold and Clover-gated
Rainbow Silk Scarf rewards. The reward wearables now have their documented
Speedy or Double Jump + Slow Fall powers, including the related Silk Scarf family.

The wiki verifies reward identities and gem ceilings, but not exact distributions
or rare odds. The centralized local policy currently uses uniform base gems
(Mystery 10–50, Pot 0–200), 0.1% independent rare-item chances, and the shared
luck/gem multipliers. These are explicitly **provisional**, not exact online
parity. See [treasure evidence](treasure-evidence.md) for the sources and limits.

Restored all **50 original pots**: BRETZRAEI 2, MONEYCHANGER 4, BLARNEY1 2,
BLARNEY3 8, BLARNEY4 14, BLARNEY5 2, BLARNEY6 2, BLARNEY7 4 and BLARNEY8 12.
Three source-facing flips were recovered. Exact backups and comparison confirmed
only those foreground IDs/facing flags changed. START and earlier restorations
were untouched; repeating the restoration produces zero changes.

At the treasure checkpoint, **989 / 1,173 original tiles were restored (84%)**, leaving
**184 placeholders across 18 families**. This measures the recorded layout
substitutions, not overall gameplay parity.

Verification: 1,086 unit tests, native treasure placement/hit counts/gem and rare
rewards/pickup/equip/restart/interrupted-save recovery, and all 16 imported world
entry/restart checks pass. GUI and audible output remain unverified and paused.

## Angry Adventure Gorilla: enabled and restored (2026-09-22)

Added native adventure inventory packets for all seven collectible sources and
separated them from generic world switches. Feeding a Gorilla consumes a carried
Adventure Banana, permits passage for ten seconds, then rearms its hazard.
Backpack stacks are separate. Ground pickup respects the feeding player's
passage; death breaks Crystal Goblets; world exit/reconnect clears temporary
progress. Shared world updates retain private quest state, and destroyed source
blocks invalidate carried items. Gorilla placement and 5 Fist / 4 Pickaxe
hardness use the audited native no-extra format.

The native five-slot format and wiki ten-second duration are verified. Per-player
Gorilla feeding, one instance per kind and full-slot rejection are explicit
local compatibility policies pending online edge-case comparison. Other
adventure gates, triggers and timing objects remain unfinished; see
[adventure evidence](adventure-evidence.md).

Restored all **35 Gorillas in UGLYCOMP**. Backup comparison confirmed only their
foreground IDs and initial ON flags changed. Existing save data, START and other
worlds were untouched, and a repeat restoration changes zero tiles.

At the Gorilla checkpoint, **1,024 / 1,173 original tiles were restored (87%)**, leaving
**149 placeholders across 17 families**. This is layout restoration coverage,
not overall game parity. Verification passes: 1,093 unit tests, two-player native
adventure gameplay, the existing 126 mechanical toggle regressions, and all 16
imported world entry/restart checks. GUI and audible playback remain paused.

## Howler: enabled and restored (2026-09-22)

Added the exact one-byte native TileExtra, persistent Wrench speed/interval
settings, and shared native NPC_BLAST projectiles. Blasts use the client's own
animation, particle and positioned sound paths. The server enforces the ten-blast
world cap and lethal swept contact, including stationary players. Late joiners
receive an NPC snapshot without replaying launch sounds. Settings require direct
lock access and save before acknowledgment. Normal permanent-item pickup takes
10 Fist / 8 Pickaxe hits and retains inventory conservation.

Restored all **31 Howlers in UGLYCOMP**, preserving their facing. Backup comparison
confirmed exactly their IDs/default extras changed; every other world including
START stayed byte-identical. Repeat restoration changes zero tiles and preserves
future settings edits. Scheduling and boundary-removal choices remain explicit
local approximations; see [Howler evidence](howler-evidence.md).

At that checkpoint, **1,055 / 1,173 original tiles were restored (90%)**, leaving
**118 placeholders across 16 families**. This measures imported layout restoration,
not overall game completion. Verification: 1,102 unit tests, native multiplayer
Howler/settings/death/snapshot/limit/failed-save/restart tests and all 16 imported
world entry/restart checks pass. No GUI or audio playback was used.

## Heart Monitor: core presence enabled and restored (2026-09-22)

Added native owner/name TileExtra, account-linked online status, facing, persistent
ownership, the 32-per-world placement cap and 8 Fist / 6 Pickaxe permanent pickup.
Online state is projected into network bytes, not written to world saves. It
follows the account across worlds and the lobby, updates on disconnect/reconnect
and rename, and starts offline after a server restart without that account.
The native client reads the supplied name and ON bit for its status label and
animation. The exact heartbeat sound trigger remains unresolved and is **not**
claimed implemented. The one-second presence refresh is an explicit local timing
choice. See [Heart Monitor evidence](heart-monitor-evidence.md).

Restored **18 Heart Monitors**: PARKOUR 4, BRETZRAEI 12 and MONEYCHANGER 2.
Planner layouts omit the original placer; restored monitors link to the same
local account selected for import ownership (user 1 in this collection).
Backup comparison proved only those foreground IDs and owner/name extras changed.
START and every other saved world stayed byte-identical. Repeating restoration
makes zero changes and preserves later ownership edits.

At that checkpoint, **1,073 / 1,173 original tiles were restored (91%)**, leaving
**100 placeholders across 15 families**. This is layout restoration, not complete
item behavior or game parity. Verification: 1,107 unit tests, silent native
multiplayer presence/cap/pickup/save-failure/recovery checks, and all 16 imported
world entry/restart checks pass. No client GUI or audio playback was used.

## Core steam routing: enabled and Steam Gears restored (2026-09-22)

Added eleven audited steam conductors, directional routing, Stomper/Revolver
contact activation, Crank rotation/public access and persistent Steam Door
activation. Steam can open a private door; closing it kills an overlapping
avatar. Sources use the catalogue's two-second animation cooldown. Native steam
packets delegate particles, animation and catalogue sounds to the client; actual
audiovisual output remains unverified. Advanced steam devices and Sprocket drops
remain unfinished; see [steam evidence and limits](steam-evidence.md).

Restored **15 Steam Gears**: UGLYCOMP 2 and BRETZRAEI 13. Backup comparison
proved exactly those foreground IDs changed; every other tile, save field and
world, including START, stayed unchanged. Repeating restoration changes zero
tiles and preserves player edits. Original facing is retained when present.

At that checkpoint, **1,088 / 1,173 original tiles were restored (93%)**, leaving
**85 placeholders across 14 families**. This measures layout restoration, not
full behavior or game parity. Verification: 1,116 unit tests, native steam tests,
the complete 127-item mechanical regression and all 16 imported-world checks
pass. No GUI or audio playback was used.

## Portraits: core painting enabled and restored (2026-09-22)

Portrait and Posh Portrait now use the native appearance snapshot codec, paid
player/self painting, free caption/expression edits and four-Varnish erasing.
Paint is debited atomically with the world change; clothing is copied visually.
Permission, reach, stale/replayed dialogs and departed subjects are checked.
Snapshots persist independently of the pictured player. Special headwear tails
are framed correctly; complete transformed-avatar/customization and audiovisual
parity remain unverified. See [Portrait evidence and limits](portrait-evidence.md).

Restored **14 Portraits**: BRETZRAEI 12 and MONEYCHANGER 2. Planner data has no
original faces or captions, so these start blank. Backup comparison proved only
the recorded tiles' foreground IDs, default extras and any original facing
changed. START, every other world and all unrelated fields stayed unchanged.
Repeating restoration makes zero changes; later paintings/edited easels are
protected.

## Sungates restored

All 13 original Sungates now have their native Door extra and timed Obelisk
activation: BLARNEY3 (1), BLARNEY4 (1), BLARNEY5 (3), BLARNEY7 (8).
Links are blank because planner files do not contain destinations. Wrench them
to set local links. [Evidence and limits](sungate-evidence.md) document native
animation/audio routing, multiplayer synchronization and unverified phase details.

Backup: `data/planner-restoration-backups/1790077555309-ad3ed778-9edd-4895-8057-28716d5ee843`.
An exact comparison verified that only the 13 foreground IDs and their default
Door extras changed. START and all unrelated fields/worlds remained identical.
Repeating restoration produces zero changes or skips; later link edits are kept.

## Western Banners restored

All 12 original Western Banners in MONEYCHANGER now use the ordinary protected
sign editor and native text framing. [Evidence](western-banner-evidence.md)
records the wiki/native checks and headless access/persistence verification.
Messages begin blank because source layouts omit their text.

Backup: `data/planner-restoration-backups/1790077814905-80542c6c-0c41-469c-a298-58af505a64d6`.
An exact comparison verified that only 12 foreground IDs changed. START and all
other fields/worlds were unchanged. Repeat restoration makes zero changes/skips.

At that checkpoint, **1,127 / 1,173 original tiles were restored (96%)**, leaving
**46 placeholders across 11 families**. This measures layout restoration, not
complete gameplay parity. **1,133 unit tests**, native text-editor checks across
all lock roles, and all 16 imported-world entry/restart tests pass. GUI and audio
playback remain untested.

## Laboratories and E-Z Cook Oven restored

All 12 Laboratories in UGLYCOMP and the E-Z Cook Oven in BRETZRAEI now use the
shared chemical-combiner behavior. All five machine types support native
open/closed state and 415 sourced recipes, with machine, water, adjacent-block
and supported event requirements. See [evidence and remaining limits](chemical-combining-evidence.md).

Backup: `data/planner-restoration-backups/1790079083688-f86b0805-4921-4209-b3fc-ae9f5cb5da02`.
The exact comparison found only the 13 recorded foreground substitutions changed;
all other tile fields and the other 26 saved worlds, including START, were
unchanged. Repeat restoration makes zero changes or skips.

At that checkpoint, **1,140 / 1,173 original tiles were restored (97%)**, leaving
**33 placeholders across nine families**. This is layout coverage, not full
gameplay parity. The unit suite, silent native combining and 132-item mechanical
checks, and all 16 imported-world entry/restart checks pass. GUI and audio
playback remain untested.

## VIP Entrances restored

The original VIP Entrances are restored at PARKOUR (43,15) and BRETZRAEI
(20,28) and (79,28). Each has the import owner's ID and an empty access list;
source layouts contain no membership history. Wrench an entrance to manage its
list or public setting. [Evidence and limits](vip-entrance-evidence.md) cover
native framing, passage, permissions and persistence.

Backup: `data/planner-restoration-backups/1790080786346-5beeb6d5-dfba-4111-81f8-6a0683029f01`.
Exact comparison verified only the three foreground IDs, default VIP extras and
House Entrance public-default bits changed. Facing, all other fields and all
26 other saved worlds (including START) stayed unchanged. Repeat restoration
makes zero changes/skips and preserves subsequent access-list edits.

At that checkpoint, **1,143 / 1,173 original tiles were restored (97.4%)**, leaving
**30 placeholders across eight families**. This measures layout restoration,
not complete gameplay parity. Headless unit, two-player VIP protocol, existing
mechanical and all 16 imported-world entry/restart checks cover this checkpoint.
GUI and audio playback remain untested.

## Security Cameras restored

Five original Security Cameras are restored in PARKOUR (47,32), MONEYCHANGER
(44,38 and 54,38), and BRETZRAEI (44,25 and 55,25). They begin with empty logs;
source layouts contain no activity history. The entire type 50 family, including
Starship Security Camera and Pigeon, now records entries/exits, drops/pickups
and vending purchases with protected wrench access. See
[evidence and local policy limits](security-camera-evidence.md).

Backup: `data/planner-restoration-backups/1790081710340-cb0d31ca-e4a8-492a-9bbd-d40cdb96963a`.
Exact comparison verified only the five foreground IDs and default camera
extras changed. All facing, other tile fields and the 25 other saved worlds,
including START, remained unchanged. Repeat restoration makes zero changes or
skips and preserves future recordings/settings.

At the camera checkpoint, **1,148 / 1,173 original tiles were restored (97.9%)**,
leaving **25 placeholders across seven families**. Game objects were restored
in the next checkpoint below.

## Remaining replacements (19 tiles)

| Original family | Tiles | Current substitute |
| --- | ---: | --- |
| Crime In Progress | 6 | Sign |
| Challenge End Flag | 4 | Race End Flag |
| Challenge Start Flag | 4 | Race Start Flag |
| Challenge Timer | 4 | Wall Clock |
| Scoreboard | 1 | Sign |

These remain placeholders. Each needs its codec, placement, relevant interactions,
permission rules, persistence and protocol tests before restoring originals.

## Game objects restored

The five Game Blocks and one Game Generator now retain their native IDs. Game
pieces use discriminator 16 plus their team byte; the generator uses exact
discriminator 17 with its editable rules stored only in local save metadata.
World owners can assign team colors, configure and start or stop matches.
Staging platforms prioritize entrants; Game Blocks use configured hit counts;
flags, goals, scoring, reset rules, lives and deadlines use the recoverable game
world transition layer.

This reduces the preset placeholder total to **19**, across Crime In Progress,
Challenge Start/End Flags, Challenge Timer and Scoreboard. Player-punch combat,
late joining and native scoreboard presentation still need live adapter work;
they are not claimed complete by this restoration.

The current total is **1,154 / 1,173 original tiles restored (98.4%)**. The
1,220-test unit suite, native Game Generator match fixture, catalogue/save audit
and all 16 imported-world checks pass. GUI and audible playback remain paused.

Applied save migration backup:
`data/planner-restoration-backups/1790131655464-8156270e-aab5-4941-8c33-f8396c68b66f`.
It changed exactly five untouched UGLYCOMP placeholders and one untouched
PARKOUR placeholder. A repeated preview reported zero changes and zero skips.
