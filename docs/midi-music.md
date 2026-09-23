# MIDI to world music

The pipeline is **MIDI → arranged GMSF → ordinary world save**. `music:midi`
does both conversions, exports the intermediate arrangement, and optionally
installs the world. GMSF retains Audio Rack chords and volume; legacy `.gtmusic`
does not. You can edit or reuse the GMSF file and feed it into `music:import`.

## Select a range

```text
source:  --------[ selected section ]----------------
world:  [ selected section ] → loops
```

Start/end accept seconds or `MM:SS` (including decimal seconds). Start is
inclusive, end exclusive. The selected source range starts at column zero in
the new world, preserving silence within the selection. Notes already sounding
before the start are counted in the report but are not retriggered.

```sh
npm run music:midi -- --file runtime/midi-sources/burn-demo.mid --inspect

npm run music:midi -- --file runtime/midi-sources/burn-demo.mid \
  --name MYBURN --start 24.971359125 --duration 33.29472 \
  --channels 2,4 --lead-channel 4 --backing-percent 25 --dry-run

npm run music:midi -- --file runtime/midi-sources/burn-demo.mid \
  --name MYBURN --start 24.971359125 --duration 33.29472 \
  --channels 2,4 --lead-channel 4 --backing-percent 25 --install --owner 2
```

Use a new name/output directory for a new export. `--dry-run` creates no files.
`--inspect` prints duration, tempos, original track indexes, MIDI channels,
programs, pitch ranges and note counts. It also works without `--name`.
`--tracks 1,2` uses zero-based track indexes; `--channels 1,4` uses one-based
MIDI channel numbers. Channel filtering is useful for format-0 files such as
Burn, where several instruments share one physical track.

Each exported part produces:

- `NAME.GMSF`: reusable arrangement with rack notes and volume.
- `NAME.world.json`: native game-world save, including entrance and World Lock.
- `report.json`: provenance/hash, options, source tracks/tempos, counts,
  pitch adjustments, timing error, warnings and installation results.

Exports default to ignored `runtime/midi-converted/NAME/`. A pre-existing
output directory is refused. `--install` additionally publishes worlds through
the existing atomic no-replace installer and requires an explicit owner ID.
G5V is UID 2 in this workspace. No existing world is replaced. Without
`--install`, saves are exported for inspection but do not appear in the game.
For example, an exported arrangement can be installed later with:

```sh
npm run music:import -- --file runtime/midi-converted/MYBURN/MYBURN.GMSF \
  --name MYBURN --owner 2
```

## Capacity and timing

A world holds 400 time columns, each lasting `60 / (4 × BPM)` seconds.
At 100 BPM this is 60 seconds; at 173 BPM it is about 34.68 seconds.
The default grid BPM is the source tempo at the first selected melodic note,
rounded and bounded to 20–200. Every note onset is converted through the full
MIDI tempo map into seconds, then rounded to the nearest grid column.

`--bpm` changes grid resolution while preserving the source's elapsed timing.
It does not simply speed up the source song. A finer grid may better preserve
short notes but consume more world space. For example, the Für Elise test uses
144 BPM instead of its source's 72 BPM to reduce timing rounding. Later changes
to the installed World Lock BPM do speed up or slow down that fixed arrangement.

Tempo changes are flattened onto the fixed grid and reported. Maximum and mean
onset error are measured in milliseconds. The output ends on a column boundary;
a note rounded onto the requested end can require one additional column.
Silent boundary markers preserve leading/trailing rests during native playback.

An oversized selection fails with its required column/world count. Choose a
shorter range or explicitly request splitting:

```sh
npm run music:midi -- --file runtime/midi-sources/burn-demo.mid \
  --name BURNPARTS --split
```

Splitting creates `BURNPARTS01`, `BURNPARTS02`, etc. Each is a separate looping
world. There is no automatic or seamless playback across worlds.

## Musical adaptation

By default the converter uses Audio Racks for melodic notes, allowing multiple
instruments at the same pitch and time. Up to five notes share one rack; at
most 14 racks fit in one time column. Overflow fails rather than dropping
notes. The racks fit the same four-staff 100×60 layout as existing presets.

`--lead-channel 4` gives that channel a fixed-volume piano sheet-music melody.
`--backing-percent 25` scales the other selected channels to a quarter of their
MIDI mix (the default with a lead). Zero removes the backing. Muted lead notes
stay silent. Lead accidentals colliding on a sheet row spill into a rack;
backing racks use unoccupied rows so they cannot overwrite the melody.

GM bass, guitars, strings, brass, reeds and flute families map to nearby game
instruments; unsupported families fall back to piano. `--instrument` can
override this with `P` piano, `B` bass, `G` Spanish guitar, `E` electric guitar,
`S` sax, `F` flute, `T` trumpet, `V` violin or `L` lyre.

The default pitch reference maps MIDI 60 (C4) to the game's low c and MIDI 83
to high B. This is a notation reference; native instrument samples have their
own registers/timbres and have not been aurally calibrated here. Each part gets
an octave shift that fits as many notes as possible. Remaining outliers fold
by octaves, preserving pitch class but potentially changing melodic contour.
`--transpose` applies a global semitone shift first. `--base-midi` chooses the
low-C reference. `--pitch-policy reject` disables octave fitting/folding and
fails on any pitch outside the selected two-octave range.

All adjustments are explicit in the report:

- Rack gain combines velocity, channel volume (CC7) and expression (CC11) at
  note-on, with 5% steps and a minimum of 1% for nonzero gain. Exact zero is
  silent. CC121 resets expression; volume defaults to 100 and expression to 127.
- Duplicate instrument/pitch onsets merge after quantization, retaining the
  louder level. Source, emitted and merged counts reconcile exactly.
- GM channel-10 percussion is omitted because its drum-kit mapping does not
  directly match the game's pitched drum palette.
- Notes trigger once. MIDI duration, sustain, pitch bend, subsequent expression
  fades, aftertouch and SysEx are not reproduced by the game's fixed samples.
- Malformed framing, invalid running status, unsupported format-2/SMPTE timing,
  excessive event counts/duration, and truncated payloads fail explicitly.

The parser uses the MIT-licensed
[midi-file](https://github.com/carter-thaxton/midi-file) package pinned at 1.2.4.
The repository contains converter code and source manifests; downloaded MIDI,
generated arrangements, audio and private saves stay out of Git.

## Test inputs and installed worlds

The cache can be reproduced with `npm run music:midi-sources`. Downloads are
validated against the hashes in `src/midi-test-sources.json` before caching.

| Installed world | Input selection | Grid BPM | Columns | Rack blocks | Mean / max onset error |
| --- | --- | --- | --- | --- | --- |
| `MIDIBURN` | Buildup and chorus, 00:24.971–00:58.266 | 173 | 385 | 70, plus 88 sheet notes | 6.88 / 29.61 ms |
| `MIDIMINUET` | Complete Minuet in G MIDI | 140 | 384 | 137 | 0.26 / 49.12 ms |
| `MIDIELISE` | Für Elise, 00:00–00:40 | 144 | 385 | 204 | 0.30 / 47.76 ms |

All three belong to G5V, UID 2. The entrance is `(2,56)`, lock `(4,56)`.
They appear in ordinary world discovery. These test names are not added to
the first-visit pinned preset collection.

- [Burn — Ellie Goulding, Hit Trax demo offered by MIDI DB](https://www.mididb.com/ellie-goulding/burn-midi/):
  the downloaded file is approximately 58.61 seconds, 1,530 note-ons, MIDI
  format 0. It is a demo, not the complete song. The installed version selects
  the buildup and repeated chorus hook. Channel 4 becomes 88 piano sheet notes;
  channel 2 becomes 70 bass racks at 15–20% volume. All 158 selected notes survive,
  with no folded outliers or merged onsets. The approximately 33.4-second loop
  uses 385 of 400 columns at 173 BPM, including the final quantized onset.
  Its current export is `runtime/midi-converted/MIDIBURN-LONG/`.
  Earlier all-instrument exports remain available for comparison.
- [Minuet in G, BWV Anh. 114, Mutopia edition](https://www.mutopiaproject.org/ftp/BachJS/BWVAnh114/anna-magdalena-04/):
  approximately 41.14 seconds, 204 notes across two musical tracks.
- [Für Elise, Beethoven, Mutopia edition](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931):
  approximately 130.42 seconds, 905 notes across two musical tracks. Full-file
  conversion and splitting are also tested separately from the installed clip.

```sh
node --test test/midi-music-import.test.mjs test/midi-music-cli.test.mjs
npm run test:midi-worlds
```

Generated fixtures cover running status, note-off encoding, overlapping notes,
tempo changes, half-open selections, rests, pitch folding, transposition,
chord overflow, malformed MIDI, dry-run and no-overwrite installation.
Regression tests also cover CC7/CC11 mute state before a selected range, quiet
velocity, expression changes, lead/backing collisions, and Burn's exact mix.
Real inputs are checked for hashes, exact note accounting, bounded timing
error, GMSF parsing and JSON/native world round-trips. Missing cached sources
skip only those unit cases; `test:midi-worlds` requires all three.

Headless ENet tests load all three converted worlds, independently decode
rack payloads, edit tempo, exercise failed-save rollback, restart, and reject
visitor edits. Audible quality is unverified: the game was not launched and
audio was not played while GUI testing is paused.
