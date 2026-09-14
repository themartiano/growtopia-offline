# Looming Shadows timing evidence

The [Looming Shadows reference](https://growtopia.fandom.com/wiki/Looming_Shadows)
describes intermittent deadly contact and immunity while wearing Demented Cowl.
The local catalogue identifies Shadows as item 5238, type 17, no collision;
the Cowl is 5234 in the hair slot. A generic always-deadly type-6 rule would
therefore be incorrect.

Read-only inspection of the pinned Mac ARM64 slice on 2026-09-14:
SHA-256 `8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.

- `0x1009b7b38` selects item 5238.
- `0x1009b7bf4` reads its timer. Zero reaches the 3000 timer setup at
  `0x1009b7db8`.
- `0x100a8f340` stores current clock plus duration at tile offset `0xa0`.
  `0x100a92728` returns remaining time, saturating at zero.
- `0x1009b7c04` excludes remaining values above 1499;
  `0x1009b7c14` excludes those below 1001. This leaves the inclusive
  1001–1499 interval for the clothing/deadly checks.
- `0x1009b7c1c` reads the clothing value at player offset `0x2ac`, compares
  5234, and bypasses the deadly path on a match.
- The other branch reaches `0x1009af280`, whose checked overlap calls
  `0x1009af2cc`; that routine contains the `OnTouchedDeadly` diagnostic.

These findings imply a 3000 ms contact-triggered cycle with a short danger
window, rather than instant death. The client also adjusts its timer on the
immunity branch; this behavior needs to be included when designing server
synchronization. Tests pin the actual instructions and slice hash, without
launching the client.

The local server now reproduces this countdown per session/world, checks the
existing 20×30 avatar rectangle on movement and every 25 ms while stationary,
and respawns during the danger window. Cowl immunity requires an owned item
in the hair slot and includes the <=1020 remaining-time adjustment to 1500.
Leaving contact is safe; removed tiles and expired timers are discarded.
World entry/exit resets transient timers, matching their absence from world
saves. The ordinary death cooldown prevents repeated death packets.

Unit tests cover the precise countdown boundaries, rearming, invalid positions,
leaving contact, removal, Cowl ownership/slot and immunity timer adjustment.
Native tests stand on Shadows without further movement packets, verify death,
equip the Cowl through inventory activation, verify survival, then unequip it
and verify renewed danger.

Unfinished: exact official contact geometry, agreement between the client's
local animation clock and server contact time, multiplayer/shared timer
synchronization, and rendered/audio verification. This is a tested local
reproduction of the pinned timer rules, not proof of frame-exact client parity.
