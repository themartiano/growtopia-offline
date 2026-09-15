# Recycling implementation evidence

Recycling remains an open gameplay requirement. The native client label flag,
trash action, quantity dialog, untradeable confirmation and durable player gem
balance are already available. The missing part is a supported payout policy
covering ordinary items, seeds, fish and store exceptions.

The following primary implementations were inspected:

- [GTopia GamePlayer::TrashItem](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp#L1068)
  removes inventory without any gem reward, even though its dialog can show
  a supporter recycle label.
- [GrowServer TrashEnd](https://github.com/StileDevs/GrowServer/blob/3d3fdd2c8763f0a6686ded49ab7bf7827d8c95e7/apps/server/src/network/dialogs/TrashEnd.ts)
  implements removal and sound feedback without recycling rewards.
- [GTOSLatest](https://github.com/zKaan/GTOSLatest/blob/d2108f6e6c60f69f6e02cf1ae4cff98b375352bf/Main.cpp#L11014)
  assigns zero to ordinary rewards and a random 1–4 multiplier to fish weight.
  Its dialog's advertised maximum differs from that calculation.
- [GTPS3 confirmation](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L17130)
  performs separate random draws per recycled item, normalizes odd seed IDs
  to their base item, and applies fixed-value overrides. However, its
  [range initialization](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/Base.h#L2637)
  reads `db/items/informacija.txt`, which is absent from that repository tree.
  Its fixed table includes historical or custom values, so copying the code
  alone would not reconstruct a verified current reward schedule.

The next evidence needed is a versioned complete reward table or observed
reward distributions and exceptions. Do not infer that a generic rarity
division, zero-filled missing table, or a recycled label proves parity.
No game GUI or online account was used during this investigation.

## Fork-tree follow-up (2026-09-15)

The public GitHub fork listing returned 24 forks. Recursive default-branch tree
queries succeeded for 21 and returned 404 for three; none of the successful
responses was truncated. No successful tree contained a path matching
`informacija` or `recycl`. Their branch heads collapsed to four revisions:

- `ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e` (the existing pinned source).
- [`3355dce478dbf5c51dfc0b3d44cc19089ccd2a36`](https://github.com/iScriptx1/GTPS3/tree/3355dce478dbf5c51dfc0b3d44cc19089ccd2a36).
- [`71a7d1ffc5b4de9131853d07edf9373fd3f451bb`](https://github.com/blancos13/GTPS3-2/tree/71a7d1ffc5b4de9131853d07edf9373fd3f451bb).
- [`e634110d5404ac1a9444452f0e982013e7631ea2`](https://github.com/sundeiii/GTPS3/tree/e634110d5404ac1a9444452f0e982013e7631ea2).

The 404s were `wa8w1r3/GTPS3`, `5l1v3r1/GTPS3` and `Max-1230/GTPS3`.
This closes the obvious fork-path search, not all possible sources: tables could
be renamed, generated, embedded or distributed separately. No payout values were
established by this search, and no recycling rewards were added. Further research
should seek an independent primary table or direct versioned observations, rather
than repeat the same fork search or assume the historical fixed overrides apply.
