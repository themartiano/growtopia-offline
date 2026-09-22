# Silkworm implementation evidence

Status: native data/timers and playable core care are implemented. Placement,
feeding, watering, rename, Antidote/Soul, harvesting, supercharging and
Leash/Saddle conversion use permission checks and durable transactions. The 75
recorded UGLYCOMP placements are restored. Exact nutrition/color/revival rules
remain explicit local approximations; Toy/decorations and rendered/audio effects
are pending. This is not a claim of full Silkworm parity.

## Native framing

The pinned catalog identifies Silkworm 3316 as type 72. The private, read-only
v5.55 executable has SHA-256
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`;
its ARM64 slice is
`8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.
No client assets or executable are included in Git.

The constructor table at `0x1012be3e2`, indexed by type minus two, sends type 72
to `0x100aa3fb8`, which stores extra discriminator 31. The codec table at
`0x1012be340`, indexed by discriminator minus one, selects `0x100aa12e4`.
The write branch and mirrored read branch (`0x100aa2168`) establish this record:

| Wire field | Native object field | Encoding |
| --- | --- | --- |
| Discriminator | +0x08 | u8 = 31 |
| Flags | +0x09 | u8; bit 0 means dead |
| Name | +0x10 | u16 UTF-8 byte length, bytes |
| Age | +0x5c | u32 seconds |
| Silk production | +0x64 | u32 seconds |
| Activity countdown | +0x0c | u32 seconds |
| Activity state | +0x60 | u8 |
| Food remaining | pointed object +0x00 | u32 seconds |
| Water remaining | pointed object +0x04 | u32 seconds |
| Color | pointed object +0x08 | four bytes A, R, G, B |
| Illness duration | pointed object +0x0c | u32 seconds |

The extra is 33 bytes plus the UTF-8 name. The normal eight-byte tile header
sets HAS_EXTRA_DATA (bit 0), and retains ordinary background/paint/parent framing.
`tile-extra.mjs` routes normalization and serialization through this codec;
ordinary owned placement is enabled with the documented 40-pet world cap.
The independent public [Growtopia-Things parser](https://github.com/badewen/Growtopia-Things/blob/main/parsers/world_parser.ksy)
agrees on field widths/order and food, water, age, color and illness meanings.
It labels the activity byte `can_be_fed`; exact values and their corresponding
client reactions have not yet been established. Nonzero activity is therefore
preserved and timed, not generated as an invented animation.

## Timers and presentation

`0x100aa36f4` updates whole seconds and retains the fractional remainder.
The type-31 branch begins at `0x100aa3820`. It decreases both supplies with
unsigned saturation, records illness when either runs out, and sets the dead
bit when illness exceeds 86,400 seconds. Already-dead pets stop aging. Living
pets become dead after 1,728,000 seconds (20 days). Silk begins accumulating
after the first day and normally caps at 86,400 seconds, giving a first harvest
at 48 hours. Illness prevents further normal production. The temporary activity
countdown clears its byte on expiry, and already-dead pets clear that byte.

The native deprivation branch has an important exception: when an interval
crosses from supplied to deprived, it credits the healthy portion directly to
the silk counter, even on a young worm and without the normal cap. This is
client presentation behavior, not sufficient evidence for a server reward.
`silkwormHarvestReady` separately requires 48-hour maturity, no illness, a living
pet and a full production counter. The care handler awards matching-color threads
only after this check, then resets production and consumes any supercharge.

Constructor `0x100aa40bc` initializes both supplies to 21,600 seconds (six hours).
The constructor generates random color channels; actual newly placed server
color is not established by that constructor. The local default is grey,
consistent with the wiki's initial grey-thread description. Color transitions,
other flags, and activity values need separate gameplay evidence.

Projection does not mutate the stored record. It advances `updatedAtMs` only by
whole elapsed seconds, leaves state unchanged on clock rollback, and can be
saved/reloaded without restarting timers. Invalid values use bounded defaults;
large arithmetic saturates rather than reproducing native unsigned overflow.
Names are limited to 64 UTF-8 bytes and stripped of dialog controls. This name
limit is a local validation policy, not a verified original naming limit.

## Care evidence and next work

The public [Silkworm care guide, revision 240618](https://growtopiawiki.com/index.php?title=Guide:Silkworm_Care&oldid=240618)
documents daily feeding/watering, two-day maturity, daily harvests of 1–10
threads, illness/Antidote, old age, revival, food-dependent colors, and the
special items. The individual public pages establish:

- [Gruel](https://growtopiawiki.com/w/Gruel) feeds without recoloring;
  [Water Bucket](https://growtopiawiki.com/w/Water_Bucket) quenches thirst.
- [Silkworm Soul](https://growtopiawiki.com/w/Silkworm_Soul) revives a dead worm.
- [Silkworm Toy](https://growtopiawiki.com/w/Silkworm_Toy) causes dancing and
  sometimes breaks; its probability and duration remain unknown.
- [Silkworm Leash](https://growtopiawiki.com/w/Silkworm_Leash) and
  [Silkworm Saddle](https://growtopiawiki.com/w/Silkworm_Saddle) permanently
  convert the placed animal into the matching-color wearable pet or mount.

The guide maps food colors and identifies guaranteed-ten-thread supercharging
from Spike Juice/Experience Potion, plus illness from Rotten Egg/Green Beer.
Exact supply additions, color blend/classification thresholds, revive state,
cosmetic flag meanings and random reward distributions remain unverified.
They must not silently become claims of exact game behavior.

The [Silkworm page](https://growtopiawiki.com/w/Silkworm) lists a maximum of 40
placed in a world and feeding access restrictions. UGLYCOMP has 75 original
planner placements; future restoration should retain that historical layout,
while ordinary new placement enforces the cap. Planner files contain no names,
ages, colors or care history; their initial state needs an explicit import
policy. Restoration must compare against the original Daisy baseline, not a
Silkworm tile with its extra data merely relabeled as Daisy.

## Implemented care and explicit approximation policy

`silkworm-foods.json` records all 56 food/color rows in the pinned guide, with
canonical catalog IDs and names. Gruel retains color; Water Bucket changes only
water supply. Care is routed before ordinary player food, Experience Potion and
water-tile actions, so the intended pet receives the use. Feeding and watering
award the wiki's ten XP. Rotten Egg/Green Beer cause illness; Antidote cures it;
Soul revives a dead pet. Leash/Saddle remove the placed pet and return its
matching-color wearable. These actions require ownership or explicit access to
the covering lock; public build permission alone does not grant pet care.

The guide does **not** establish numerical nutrition, color blending, ordinary
harvest probabilities or revival state. `SILKWORM_CARE_POLICY` currently uses
six hours of supply per use, a three-day supply ceiling, and a 32/255 step toward
the listed RGB endpoint. Nearest RGB palette color selects the reward. Ordinary
harvests draw uniformly from 1–10; supercharged harvests give ten. Revival keeps
name/color and resets to newborn/default-supply state. These are local gameplay
approximations, not verified original formulas. The supercharge boolean persists
in the save but has no invented native visual flag. Replace these policies when
better evidence becomes available.

Inventory debit/rewards, XP and pet state commit in one world/player journal.
Full stacks/backpacks reject without consuming the tool or resetting production.
Wrench renaming binds the reply to the opened tile and snapshot; cancellation,
replays, stale state, malformed names and unauthorized edits cannot rename it.
Toy, Devil Horns, Golden Halo and Devilfruit effects reject without consumption
until their native activity/decoration mapping is established. Their animations
and sounds, a native-looking care dialog, and exact illness/old-age reward
side effects are remaining work. Timer projection is currently evaluated at
serialization and care actions; it is not a periodic persistent lifecycle job.
GUI and audio fidelity remain unverified while GUI testing is paused.

Restoration adds a newborn grey pet at each unchanged recorded Daisy coordinate,
with six hours of initial food/water. Planner layouts supply no historical pet
state. The guarded restorer strips extra data when constructing the old Daisy
baseline and leaves already-restored pets untouched, including their subsequent
names, ages and care. UGLYCOMP's original 75-pet layout is grandfathered; the
40-pet cap applies to new ordinary placements. Exact original save files are
backed up under ignored `data/planner-restoration-backups/`.

Verification: 1,075 unit tests pass. Silkworm tests cover pinned native bytes and
timers, all 56 food rows, owned placement/cap, illness/revival, permissions,
color/supply policy, 1–10 and charged rewards, inventory rollback, wearable
conversion, staged naming and idempotent restoration. Native `--silkworm-only`
passes real ENet placement, shared care updates, XP, potion routing, rename
replay/stale protection, charged harvest, repeated punches, wearable conversion,
public visitor rejection and restart. A forced player-file write failure proves
harvest reward and production reset recover together exactly once without an
early success packet. All 16 planner worlds pass native map entry and restart.
The actual restoration changed exactly 75 foreground IDs and their new pet
records; all other save fields, worlds and START remained unchanged.
