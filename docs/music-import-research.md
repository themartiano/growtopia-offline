# World music import research

Checked 2026-09-23. Research only: no gameplay changes, music installation,
existing-save edits, client launch, or audio playback.

Follow-up: World Lock controls and arrangement import are now implemented.
See [World music](world-music.md) for usage, presets and native compatibility
evidence. The observations below describe the pre-implementation state.

## Current implementation

The World Lock owner **cannot currently configure music through the local
lock dialog**. `buildWorldLockDialog` and `applyWorldLockDialogReturn` in
`src/interactive-tiles.mjs` have no BPM, disable-music, or hide-music controls.
The handler rejects non-owner edits, but ignores unknown tempo fields from an
owner. This is a missing configuration feature, independent of the user's
reported working sheet-music playback.

`sanitizeWorldLockExtra` in `src/tile-extra.mjs` preserves one legacy negative
access-list entry between -20 and -200. Serialization retains it as signed
metadata. This is a useful starting point, not fresh proof of how the installed
client applies tempo. Confirm the client consumer and music flag bits before
adding controls; preserve real access IDs and unrelated lock settings.

All 33 sheet-music items in the private pinned catalogue are ordinary type-28
background blocks supported by current placement and serialization. Audio Gear
(4630) and Audio Rack (4632) already support up to five notes and a raw 0–100
volume/attenuation field. The raw field's perceptual meaning needs verification
before mapping MIDI velocity to it.

## Does the world planner contain music?

Yes: the [planner](https://okass.net/growtopia/planner.php)'s current
[item data](https://okass.net/growtopia/js/planner/data.json?rev=160917) includes
33 sheet-music types plus Audio Gear and Audio Rack. It can represent placed
sheet backgrounds.

However, a direct scan of **all 16 cached world exports** found zero sheet-music,
Audio Gear, or Audio Rack blocks in either layer. This includes PARKOUR, START,
and every imported Blarney. The existing `.gtworld` format stores layout layers,
finishes, overlays, and weather; it has no BPM, music settings, or rack-note
payloads. Our importer creates default extras. Those files therefore cannot
restore the original worlds' songs. A different export containing actual note
blocks could preserve those placements, but still needs separate settings.

## Sources worth using

| Source | Best use | Evidence |
| --- | --- | --- |
| [Cernodile public music library](https://tools.cernodile.com/musicSim/library.php) | First collection of already arranged Growtopia songs | Live HTML lists 25 files: 15 `.gtmusic`, 10 `.GMSF`; examples include Frogparkour, Crystal Ship, Sea Shanty 2 and Lostfrogparkour. |
| [Cernodile simulator source](https://github.com/cernodile/GTMusicSim) | File-format reference | `Player.js` contains both readers, note mapping, repeats, rack records and tempo handling. |
| [GMSF web editor](https://kixnoway.com/) | Prepare or adjust MIDI arrangements externally | Its published feature list includes MIDI import/export, rack editing and showcase songs. Advertised functionality was checked; its converter was not executed. |
| [Mutopia](https://www.mutopiaproject.org/) | Additional MIDI presets | Downloadable MIDI with per-piece public-domain or Creative Commons licensing and attribution. |

The old MyLegGuy/GrowtopiaMusicSimulatorFinal repository URL returned 404 and
growtopia.conchord.app could not be retrieved. Do not depend on either for the
initial implementation.

Three actual library downloads were inspected as data, without running the
simulator:

| File | Tempo | Structure observed |
| --- | --- | --- |
| `frogparkour.gtmusic` | 100 | 400 time columns; 103 nonempty tokens including blanks; last occupied column 158 (zero-based). |
| `crystal_ship.gtmusic` | 100 | 400 time columns; 1,423 nonempty tokens including blanks; last occupied column 383. |
| `sea_shanty_2.GMSF` | 100 | Binary 400×14 grid; 286 nonempty cells, including two Audio Racks and repeat controls. |

These are source observations, not verified in-game renditions. In particular,
Frogparkour is a separate arrangement, not evidence of PARKOUR's original song.
Legacy text rows vary in field count, including trailing empty fields; a parser
must account for that. Downloaded files and reference code remain temporary
research inputs outside Git.

## Proposed converter

Implement a Node CLI in two stages, sharing an intermediate song structure:

1. **Growtopia arrangement import first:** `.gtmusic` and `.GMSF` → tempo,
   instrument/pitch events, rack chords and repeat markers → actual world tiles.
2. **MIDI import next:** parse tracks, tempo and note events with
   [Tonejs/Midi](https://github.com/Tonejs/Midi), then select instruments,
   quantize timings, transpose unsupported pitches and pack chords before using
   the same tile writer.

The recommendation is to implement World Lock BPM/disable/hide controls first,
then import a small set of existing Growtopia arrangements, then add MIDI.
This gives usable presets before taking on automatic musical arrangement.

A song cannot just be pasted into an arbitrary empty rectangle: vertical
position affects pitch and horizontal position affects time. Validate the
installed client's traversal between staff bands, repeat behavior, and
usable bottom rows before installing complete songs. The simulator's 400-column
timeline must be mapped into world coordinates; it is not a 400-tile-wide map.
Explicitly report songs that exceed capacity, tile collisions, unsupported
notes, and tempo changes. Never silently truncate or replace existing scenery.
MIDI sustain, expressive timing and instruments may require approximation.

Reuse the world importer approach: source URL/author/hash manifest, ignored
local cache, dry-run conversion report, ordinary `LocalWorld` saves, and
no-overwrite installation. Begin with dedicated music worlds. Applying a preset
to an existing world should later be a separate owner operation with collision
reporting and recovery. Store source attribution with presets; source-tool
licensing and song permissions are separate. Do not bundle downloaded client
images or sound samples.

For recordings, an optional later route is MP3/WAV → MIDI → the same converter.
[Spotify Basic Pitch](https://github.com/spotify/basic-pitch) supports audio-to-MIDI
and recommends one instrument at a time. Full mixed songs will need transcription
cleanup and arrangement; this is a weaker first input than MIDI or existing
Growtopia note files.

## Headless verification

- 40 tests passed across `audio-gear-extra`, `interactive-tiles`, `tile-extra`,
  and `lock-access`.
- An in-memory probe confirmed missing music controls, ignored owner tempo
  fields, non-owner rejection, and preservation of a -100 metadata entry in
  the serialized lock.
- Another in-memory probe placed all 33 sheet types and both audio blocks with
  chord metadata. JSON round-trip and complete world serialization were equal.
- These checks establish available infrastructure, not audible timing,
  volume, or complete-song conversion fidelity. GUI/audio checks remain paused.
