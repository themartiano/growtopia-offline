# Vending inventory and owner controls

Vending Machine (2978) and DigiVend Machine (9268) now store owned inventory.
Their old raw-number editor could create arbitrary stock and earnings; ordinary
wrench controls no longer accept those balances from the client.

## Implemented

- A World Lock is required. Only the owner of the governing lock may stock,
  retrieve, collect earnings or change the price. Area-lock ownership takes
  precedence; listed/public access alone does not grant vending management.
- The inventory picker deposits the selected owned stack. Restocking transfers
  the same item and leaves any excess above the machine's stock cap in the
  backpack. Limits follow the pinned reference: 5,199 ordinary / 9,999 DigiVend.
- Untradeable items, fish, Fist/Wrench, World/Diamond/Blue Gem Locks and the two
  reference-excluded key items cannot be deposited. These checks apply across
  the catalogue, not an item-name allowlist. Depositing the last worn copy
  unequips it in the same world/player transaction.
- Emptying returns as much stock as fits in the item's backpack stack, leaving
  the rest in the machine. A full backpack rejects without deleting anything.
  Taking the last stock clears the displayed item, price and warm-up deadline;
  earnings remain available separately.
- Withdrawals first try a World Lock stack. If that cannot hold the payout,
  earnings split into Diamond Locks and the World Lock remainder, with at most
  200 Diamond Locks per withdrawal. Excess stays in the machine. Both output
  stacks must fit before either is published. Existing backpack currency is
  not silently recombined. This follows the pinned older reference; modern
  BGL payout behavior remains to be checked.
- Prices support 0 (disabled), 1–20,000 WL per item, and 1–200 items per WL.
  Exactly one mode must be selected. Negative signed wire prices represent
  items per WL; old unsigned two's-complement saves also load correctly.
- Deposits/restocking and changed prices record a persistent 15-second
  `readyAt` deadline. This private save field does not extend the 17-byte wire
  extra. An unchanged price does not restart the deadline.
- Wrench opening and final submissions require standing within 15 pixels of
  the machine's tile origin on both axes, following the pinned server check.
  Cancel/Close does nothing. The server binds replies to the current world,
  coordinates, foreground and saved extra, consumes the context, and rejects
  stale/forged/replayed replies. Stock changes reopen the updated owner dialog.
- Price changes emit a price announcement, `audio/terraform.wav` and legacy
  particle effect 44. Tests verify packets; their rendered appearance and
  audible playback have not been checked in the original client.
- A filled machine or one holding earnings rejects normal breaking before
  damage accumulates. The lower-level removal guard also protects contents
  from ordinary tile removal and creative overwrite. Empty machines return to
  inventory only when capacity permits; listed/public visitors cannot break
  another owner's machine.

World/player after-images use the existing durable transaction journal. Tests
interrupt journal, world and player writes and verify recovery without losing
or duplicating stock or currency. Gems remain unchanged.

## Remaining

Purchases are still unavailable and visitor dialogs say so. Next work is buyer
quantity entry and confirmation, payment/change across WL/DL/BGL, enforcing
warm-up during purchase, earnings limits and purchase permissions. DigiVend
upgrades, Vending Hub aggregation, global price estimates and exact GUI/audio
presentation remain incomplete. Original game stock/earnings left by the old
editor are preserved; their historical provenance cannot be reconstructed.

## Evidence and validation

- Pinned [GTPS3 World.h](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h):
  owner/buyer dialog builders near 10474, transaction handler near 13175,
  stocking/retrieval/earnings near 13400–13760 and wrench distance near 20510.
  This is a community server with custom features and known bugs, not proof of
  exact current official behavior. Developer stock grants and unsafe incremental
  mutations are deliberately excluded from the offline transaction path.
- Pinned [GTopia VendingMachineDialog.cpp](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/Dialog/VendingMachineDialog.cpp)
  independently shows proximity, owner selection and the stock item picker,
  but its transaction handler is unfinished.
- [Vending Machine](https://growtopiawiki.com/w/Vending_Machine) and
  [DigiVend Machine](https://growtopiawiki.com/w/DigiVend_Machine), read
  2026-09-14, corroborate owned stack vending, World-Locked worlds, price modes,
  warm-up, machine recovery and the remaining upgrade/hub features.
- `test/vending-extra.test.mjs`, `test/vending-inventory.test.mjs` and
  `npm run test:integration -- --vending-only` cover both machine families.
