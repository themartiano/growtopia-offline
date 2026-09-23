# World music

World owners can wrench their World Lock to set **20–200 BPM**, disable custom
music, or hide music blocks. These controls also appear on every supported
world-lock style. Area locks do not control the world's music. Listed admins
and visitors cannot change these settings. Edits preserve positive access IDs
and unrelated lock flags, and are published only after a successful save.

## Presets

The pinned collection contains three arrangements from the
[Cernodile public library](https://tools.cernodile.com/musicSim/library.php):

| World | Source | BPM | Music blocks |
| --- | --- | --- | --- |
| `MUSICFROGPARKOUR` | `frogparkour.gtmusic` | 100 | 103 |
| `MUSICCRYSTALSHIP` | `crystal_ship.gtmusic` | 100 | 1,423 |
| `MUSICSEASHANTY2` | `sea_shanty_2.GMSF` | 100 | 286, including two Audio Racks |

These are separate music worlds, not reconstructions of music missing from the
planner worlds. The entrance is at `(2,56)` and the World Lock at `(4,56)`.
Saved presets appear in world discovery; first-time visitors get a Music Worlds
section alongside the planner suggestions.

Source URLs, credits and SHA-256 hashes live in `src/music-presets.json`.
Arranger names were not specified by the library. Source files stay in ignored
`runtime/music-presets/`, worlds and import reports in ignored `data/`.
No downloaded songs, client assets, audio samples or upstream simulator code
are bundled in Git. Public availability does not establish redistribution
permission for the songs.

## Import command

Download and validate the pinned collection without writing anything:

```sh
npm run music:import -- --download --dry-run --owner 2
```

Install it, assigning ownership to the desired local user ID:

```sh
npm run music:import -- --download --owner 2
```

Omit `--download` to use the cached files. The owner defaults to UID 1; pass
`--owner` explicitly for a different profile. The initial installation in this
workspace belongs to G5V, UID 2. This command does not restart a running server.
New server code takes effect on the next normal restart.

Import your own arrangement into a new world:

```sh
npm run music:import -- --file /path/to/song.GMSF --name MYSONG --owner 2 --dry-run
npm run music:import -- --file /path/to/song.GMSF --name MYSONG --owner 2
```

`--data-dir`, `--source-dir` and `--catalogue` support isolated installations.
The entire collection is parsed and checked before any world is published.
A source checksum mismatch aborts the collection. Publication uses the planner
importer's atomic, no-replace installer: an existing world always wins, including
a concurrent creation. Each normal run writes a private JSON report recording
the source, owner, conversion counts and installed/existing status.

## Format and layout

- Legacy `%cernmusicsim;` `.gtmusic` text, including variable empty fields,
  case-sensitive instrument/pitch tokens and accidentals.
- GMSF 1.15 headers with 14 pitch rows, row-major cells, five-note Audio Rack
  payloads, percentage volume and optional `META` trailer. Other header variants
  fail explicitly.
- Sheet backgrounds, repeat markers and blank controls are preserved. Racks
  become foreground blocks with native discriminator-56 note extras.
- At most 400 time columns at one integer BPM. For a source cell `(column,row)`,
  `x = column % 100`, `y = floor(column / 100) * 14 + row`.
  Rows run high B through low c: `BAGFEDCbagfedc`. Four staves occupy rows 0–55
  of a normal 100×60 world. Entrance and controls sit below the score.
- Unknown tokens, malformed/truncated binary files, unsupported rack instruments,
  invalid tempo/volume, oversize scores and colliding notes fail without silent
  substitution. The converter checks a JSON/native serialization round-trip.
- [MIDI conversion and range selection](midi-music.md) are available through
  `npm run music:midi`. Recordings and insertion into an existing built world
  remain future work.

## Native compatibility evidence

Read-only inspection of the installed macOS 5.55 arm64 client confirmed the
following addresses. The original universal executable's SHA-256 is
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
This inspection did not launch the client or play audio.

| Behavior | Client evidence |
| --- | --- |
| Disable music | World Lock settings bit 4 (`0x10`), `0x100b39e20–28` and `0x100b3aef8–f00`. |
| Hide notes | Settings bit 5 (`0x20`), `0x100b40ef0–f04`, `0x100b484ec–f0`, `0x100b4b69c–a8`. |
| Tempo | Negative signed access-list entry, `0x100b3ac0c–38`; interval `60 / (4 * BPM)`, default 0.15 seconds (100 BPM). |
| Staff traversal | `0x100b39e40–78`, `0x100b3a814–840`: advance x across world width, then advance a 14-row staff. |
| Pitch | `y % 14` in `0x100b3966c`; table at `0x1012c59fa` runs high B through low c. |
| Rack volume | `0x100b39768–8c` uses `volume / 100`; `0x100b3a1c8–208` skips zero volume. This is percentage gain, not inverted attenuation. |

Public cross-checks:
[lock flags and signed tempo](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileExtra.h),
[native dialog field names](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/Dialog/LockDialog.cpp),
and the [simulator format reference](https://github.com/cernodile/GTMusicSim).

## Verification

```sh
node --test test/world-music.test.mjs test/music-world-import.test.mjs test/music-import-cli.test.mjs
npm run test:music-worlds
```

Unit coverage includes all supported world-lock styles, access preservation,
atomic rejection, tempo boundaries, all four staff bands, instrument case,
rack serialization, all three pinned files, menu visibility, CLI dry-run,
checksum rejection and existing-save protection.

The headless ENet test uses disposable state to independently frame all three
maps, inspect owner dialogs and tile-update packets, inject a failed disk write,
restart the server, and reject a visitor's forged settings. Audible playback
and visual appearance have not been tested because GUI/audio testing remains
paused.
