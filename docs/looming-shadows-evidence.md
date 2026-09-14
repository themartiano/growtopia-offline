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

Unfinished: exact contact geometry, multiplayer/shared timer synchronization,
the immunity branch's timer adjustment, server-authoritative stationary contact,
and rendered/audio verification. The server currently accepts client respawn
actions but does not independently reproduce this timed hazard. This evidence
does not claim that the block is fully implemented.
