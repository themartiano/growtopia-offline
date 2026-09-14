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
