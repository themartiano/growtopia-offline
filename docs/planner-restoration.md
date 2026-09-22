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

## Remaining replacements (473 tiles)

| Original family | Tiles | Current substitute |
| --- | ---: | --- |
| Evil Eye | 164 | Olmec Head |
| Silkworm | 75 | Daisy |
| Pot O' Gold | 50 | Golden Block |
| Angry Adventure Gorilla | 35 | Olmec Head |
| Howler | 31 | Olmec Head |
| Heart Monitor | 18 | Television |
| Steam Gear | 15 | High Tech Block |
| Portrait | 14 | Painting Easel |
| Sungate | 13 | Dragon Gate |
| Laboratory | 12 | Stove |
| Western Banner | 12 | Sign |
| Crime In Progress | 6 | Sign |
| Game Block | 5 | High Tech Block |
| Security Camera | 5 | Television |
| Challenge End Flag | 4 | Race End Flag |
| Challenge Start Flag | 4 | Race Start Flag |
| Challenge Timer | 4 | Wall Clock |
| VIP Entrance | 3 | House Entrance |
| Scoreboard | 1 | Sign |
| Game Generator | 1 | High Tech Block |
| E-Z Cook Oven | 1 | Stove |

These remain placeholders. Each needs its codec, placement, relevant interactions,
permission rules, persistence and protocol tests before restoring originals.
