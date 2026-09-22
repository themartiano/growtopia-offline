# Treasure block evidence and remaining limits

Checked 2026-09-22. Mystery Block (120) and Pot O' Gold (542) now have owned
placement, native facing/framing, catalog durability and atomic ground rewards.
Other type-5 treasure families remain disabled until their individual loot rules
are implemented; admitting the whole type would silently lose special rewards.

## Native data and common gameplay

The private read-only v5.55 client SHA-256 is
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
The ARM64 constructor dispatch at `0x1012be3e2` sends item type 5 to `0x100aa42c0`,
the no-extra epilogue. These blocks therefore use an ordinary eight-byte tile.
A regression pins that dispatch and literal tile bytes, including Pot O' Gold's
FLIPPED_X flag. Original assets are not copied into Git.

The catalog provides Pot O' Gold's 60 damage durability: ten Fist hits or eight
Pickaxe hits, healing after eight seconds. Mystery Block has 18 durability:
three Fist or Pickaxe hits, also restoring after eight seconds. Both match their
wiki pages. Existing placement ownership/debit, crack updates, final type-3
native destruction sound/particle event, and subsequent type-5 tile replacement
are retained. The pot's catalog/native rendering provides its rainbow; no
server-generated substitute image or sound was added. The client loads
`game/big_rainbow.rttex` at `0x100b36cbc`, but this alone is not rendered proof.
Final rainbow, crack and audible fidelity remain unverified while GUI is paused.

## Reward evidence and local estimates

- [Mystery Block, revision 11966](https://growtopiawiki.com/index.php?title=Mystery_Block&oldid=11966)
  gives a maximum of 50 gems and says neither block nor seed returns. The public
  [Gems page](https://growtopia.fandom.com/wiki/Gems) describes its range as 10–50.
- [Pot O' Gold](https://growtopiawiki.com/w/Pot_O%27_Gold) describes up to 200 gems,
  a chance of Ride'O'Gold, and a Rainbow Silk Scarf chance with active Lucky Clover.
  The automatic rarity-based gem ranges in these pages' infoboxes conflict with
  their specific Function descriptions; the specific treasure descriptions win.
- [Rainbow Silk Scarf, revision 227598](https://growtopiawiki.com/index.php?title=Rainbow_Silk_Scarf&oldid=227598)
  independently confirms Clover eligibility and its double-jump/slow-fall mod.

`TREASURE_POLICY` explicitly contains the **local estimates**, not official odds:
Mystery Block samples uniformly from 10–50 inclusive; Pot samples uniformly from
0–200 inclusive. The pot's minimum and both distributions are unverified.
Ride'O'Gold and eligible Rainbow Silk Scarf each independently use a 0.1% chance.
Those two numerical odds and their independence are entirely provisional; the
wiki establishes identities/eligibility, not probabilities or exclusivity.
Clover eligibility is checked from its active, effective timer, independently
of the ordinary 10% lucky reward roll. Merely owning Clover cannot yield the scarf.

Existing Lucky and Gemmin' Juice multipliers also apply to the base treasure gem
amounts as a local compatibility policy. Their precise treasure interaction is
unverified. Base documented ceilings are therefore not ceilings under modifiers.
Exact official distributions need stronger evidence or future online observation.
These approximations are centralized rather than buried in item-specific handlers.

Treasure rewards bypass normal seed/block recovery and commit with tile removal
and XP. Rare items and denomination-based gems remain ground objects, using the
existing pickup path; they do not directly increase inventory or balance.
Object-capacity, catalog or entropy failure preserves the entire original tile
and reward state. Successful breaks are journaled before any destruction/drop
packet, and restart recovery cannot reroll or duplicate them.

## Reward wearables

Public wiki revisions establish Speedy for
[Ride'O'Gold, revision 73663](https://growtopiawiki.com/index.php?title=Ride%27O%27Gold&oldid=73663),
and Double Jump + Slow Fall for the
[Silk Scarf, revision 230470](https://growtopiawiki.com/index.php?title=Silk_Scarf&oldid=230470),
[Golden Silk Scarf, revision 201072](https://growtopiawiki.com/index.php?title=Golden_Silk_Scarf&oldid=201072)
and Rainbow variant. Their existing shared movement powers are now enabled.
Golden previously had Slow Fall alone; the other scarf entries and Ride'O'Gold's
Speedy were missing. Exact item-specific messages/effects remain separate work.

## Imported worlds and verification

The guarded restorer accepts recorded Pot O' Gold → Golden Block substitutions.
Golden Block is not flippable, so the old baseline clears only FLIPPED_X before
comparison. Restoration recovers the source pot's facing and preserves paint,
background, overlays, parent and unrelated fields. Edited tiles are skipped and
repeat runs make no changes. Exact original saves are backed up outside Git.

1,086 unit tests pass, including native bytes, durability, owned placement,
reward range/eligibility/estimate boundaries, atomic rollback, wardrobe powers,
and all 50 original planner coordinates with repeat/edited-tile checks.
Native `--treasure-only` passes facing, ten/eight/three-hit breaking, destruction
events, base maximum gem rewards and collection, Clover rare rewards, pickup and
equip, persistence, and interrupted paired-save recovery without replay.
No game GUI or sound playback was launched. Probability and visual parity are
not established by these deterministic tests.

All 16 imported worlds also pass native entry/restart. The actual local saves
restored 50 pots in nine worlds, including three source-facing flips. Comparison
against exact backups confirmed only those foreground IDs and facing flags
changed, with START and all other tiles/save fields untouched. A second guarded
restoration made zero changes. The collection has 184 remaining placeholders.
