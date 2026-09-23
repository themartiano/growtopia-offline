# Imported planner worlds

The local collection imports all 16 presets published by
[Cernodile's World Planner, hosted by healLV](https://okass.net/growtopia/planner.php).
The manifest in `src/planner-presets.json` records each source URL, attribution,
local world name, and SHA-256. Preset files were fetched on 2026-09-22.
These are the planner's historical replicas, not live snapshots of today's worlds.

| Local world | Planner preset / author |
| --- | --- |
| START | Old START by @Jenuine |
| PARKOUR | PARKOUR by Artemis |
| BRETZRAEI | BRETZRAEI by BretZraei |
| MONEYCHANGER | MONEYCHANGER by MoneyChanger |
| BLARNEY1–BLARNEY8 | Blarney worlds by @Hamumu |
| UGLYCOMP | topazi's ugly world competition winner — ChuckinDuckins |
| EMPTYWORLDNOGRID | Empty World [Default] |
| EMPTYWORLD | Empty World with numbers |
| DIRTWORLD | Default dirt world |

BLARNEY9 and HONORS are not offered by this planner. All imported maps are 100×60.
START_OLD is installed as START because local world names allow only letters and
numbers. Existing destinations always win; the importer never replaces a save.

## Installation

The planner is a layout data source. A standalone script converts its exports
to ordinary offline world saves; the running server does not connect to the
planner or execute its code.

To create a local world from an individual Cernodile `.gtworld` export:

```sh
npm run worlds:import -- --file "/path/to/export.gtworld" --name MYWORLD --dry-run
npm run worlds:import -- --file "/path/to/export.gtworld" --name MYWORLD
```

The first command validates and reports substitutions without writing files.
The second installs the world if the name is unused. This works entirely from
the exported file and local item catalogue. The import report retains the input
path, SHA-256 and original item coordinates. `--owner ID` selects the local owner
for imported locks. An export must use the Cernodile format; other generator
formats need their own data adapter. No existing save is overwritten.

To install the pinned collection of 16 presets:

```sh
npm run worlds:import -- --download
```

This explicitly downloads the pinned public files through curl into ignored
`runtime/planner-presets/`, validates the entire collection, then installs missing
worlds into ignored `data/worlds/`. It does not launch/restart the game or server.
Files already cached can be re-imported with `npm run worlds:import`. For a check
without publishing saves, use `npm run worlds:import -- --dry-run`.

Optional `--source-dir DIR`, `--data-dir DIR`, `--catalogue FILE`, and `--owner ID`
select input/output locations and the local lock owner (default user 1). The
normal pinned local catalogue is the default. Every download must match the
manifest checksum; source changes require review, not silent replacement.
Generated maps and downloaded layouts are private local data, never Git content.

Publishing uses a flushed private temporary file and a no-replace hard link.
Even if a live server creates a destination during import, its save wins. Rerunning
is safe after partial I/O failure. Per-run reports in `data/planner-import-reports/`
record installed/skipped worlds, source hashes and every conversion difference.
No inventory, credentials, profile settings or existing builds are modified.

## First visit

Players with empty persistent world history see the available imported presets
under **Explore Imported Worlds** after login. Active Signal Jammers still hide
worlds from shared discovery. The first successful world visit uses the existing
history writer, after which the standard saved-world, owned-world and recent-world
sections behave as before, including after restart. Existing players retain their
normal menus. An installation without presets falls back to the normal list.

## Fidelity limits

The `.gtworld` format contains foreground/background item names, per-layer paint
and facing, water, glue and a weather name. It has no sign text, door/portal links,
container/display contents, original ownership/access, switch state or event logic.
The importer creates safe local default extra records. Imported locks are private,
owned by the selected local user, and have no inferred area-lock coverage.
Heart Monitors link to the selected import owner; the source does not retain the original placer.

The pinned PARKOUR layout has no Sheet Music note blocks in either exported
layer. The planner export has no separate song track, BPM, or playback settings,
so the original world's song cannot be reconstructed from this layout alone.
Growtopia's sheet music is made from placed music blocks and World Lock music
settings; those are distinct from a background audio file.

The client-read Vending Machine map record is nine bytes (kind 24, item ID,
price). An earlier local serializer also appended server-owned stock and
earnings, shifting all later tiles by eight bytes. That made saved PARKOUR
objects appear under different client UIDs and look uncollectable. Native
headless coverage now decodes all 16 preset tile streams independently through
the object footer and collects a block and gems in a temporary PARKOUR copy.
Portraits start blank because source layouts contain no captured faces or captions.
Switches/jammers start off. Doors without source destinations remain unlinked;
Blarney objectives and rewards are not reconstructed. These are explorable layouts,
not complete working copies of the online activities.

Every name in this collection matches the local item catalogue. Objects without
an audited placement codec use explicit substitutes from `PLANNER_SUBSTITUTIONS`;
for example Crime In Progress becomes Sign. Reports
retain each original name/ID and coordinate for future restoration. New support
for an original item takes precedence over its substitute on future conversions.
Unknown items or unsupported items without a reviewed substitute abort conversion.

Old START requires zero block substitutions. On this checkpoint, the collection
originally used 1,173 substitutions across 96,000 tiles. Acid, Evil Eye, core Silkworm, Pot O' Gold, Angry Adventure Gorilla, Howler,
core Heart Monitor, core steam, core Portrait, Sungates, Western Banners and
chemical combiners, VIP Entrances and security cameras now remove 1,148 of those substitutions, leaving 25. Their original tiles have also been
restored in the affected saved worlds, with exact backups and unrelated
save state verified unchanged; see [restoration progress](planner-restoration.md).
The native protocol has one paint/
facing set per tile; the planner has independent sets per layer. Foreground wins
at 31 conflicts (19 in START, 10 in MONEYCHANGER, 2 in PARKOUR), with both source
values recorded. Nonflippable item overrides are also reported. MONEYCHANGER's
Undersea Blast weather falls back to clear because it is not in the server's
supported weather list. No artwork or client resources are downloaded.

## Verification

`npm test` includes parser validation, literal tile bytes, coordinates, overlays,
substitutions, no-overwrite persistence and first-visit menu behavior. When the
private catalogue and cached source layouts exist, it also validates the hashes
and all 16 complete save/reload/serialization paths.

`npm run test:planner-worlds` runs the real server and native ENet transport with
temporary saves and random loopback ports. It enters every imported world,
checks map headers/dimensions, verifies the new-user list and subsequent normal
list, restarts to verify history, and checks a separate new identity. It requires
the private runtime/catalogue and cached source files. It opens no game window
and plays no audio. Rendering and parkour completion remain unverified while GUI
testing is paused.

Preset main World Locks offer **Take ownership** when wrenched by a nonowner.
Taking ownership clears player access and public editing; the new owner can
re-enable public editing normally. Older imported saves may still have public
editing enabled by the former importer defaults. Their owners can disable it,
or a local player can claim the preset to make it private. Ordinary worlds do
not offer takeover.
