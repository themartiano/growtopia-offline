# Western Banner evidence

Checked 2026-09-22 against the [Western Banner wiki](https://growtopiawiki.com/index.php?title=Western_Banner&oldid=35775).
It is an editable sign with horizontal rendering, no collision, three Fist or
Pickaxe hits, and two-second damage healing. The pinned catalogue agrees.

The read-only private v5.55 native executable has SHA-256
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
ARM64 constructor table `0x1012be3e2` maps item type 10 to `0x100aa3d7c`,
which selects discriminator 2. Western Banner therefore uses the existing sign
codec: u16-length UTF-8 text and the mandatory four-byte tail. Its placement,
protected wrench editor, byte-bounded text, saved message and contact display
use the same paths as ordinary signs. The installed client owns horizontal
texture connections and sign presentation; neither was visually tested.

Unit checks cover exact empty/Unicode/parent map framing, save reload, hardness,
source restoration and pinned native constructor bytes. The existing all-sign
permission matrix now includes Western Banner. The native text-editor test also
includes the banner across owner, listed, public, unlocked, private and area-lock
roles, including Cancel, forged coordinates, replay, persistence and inventory/gem
conservation. All 16 imported worlds pass native entry/restart checks. No GUI or
audio playback was used; this change adds no speculative sound events.

The twelve MONEYCHANGER source banners had blank messages. Restoration changes
only untouched Sign foreground IDs, preserves written replacement signs and
leaves future banner messages alone on repeat runs. Source layouts contain no
original messages to recover.
