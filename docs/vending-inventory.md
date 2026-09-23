# Vending inventory, purchases and owner controls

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
  `readyAt` deadline. Stock, earnings, and this deadline remain in the private
  save; the client-read nine-byte wire extra carries only item ID and price.
  An unchanged price does not restart the deadline.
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

## Purchases

Visitors now receive a buyer dialog with quantity defaulting to zero. Choosing
Buy computes a quote without mutating inventory or the world. Confirmation
shows the actual item quantity and WL cost. For items-per-WL prices, the quoted
quantity rounds down to complete bundles; less than one bundle is rejected.
This follows GTPS3. GTOSLatest rounds differently, so official rounding remains
a fidelity question rather than a conclusion from passing local tests.

The server keeps the quote in the active dialog context. OK must match the
bound item, quantity and price; world, coordinates, machine type and offer
identity are rechecked. Changed stock/earnings can still admit a purchase if
the original offer remains valid and enough stock/capacity remains. A changed
item, price or restock deadline invalidates the offer. Cancel, stale replies,
replays, distant submissions and forged confirmation fields do not transact.

Both quote and confirmation check the saved warm-up deadline, stock, price,
item eligibility, current lock rules, earnings ceiling and backpack capacity.
World-Locked worlds admit buyers without build access. A public area lock
blocks purchases; making the world lock public alone does not. Successful sales
may bring earnings to exactly 1,000,000 WL but never above it. Selling the last
stock clears the displayed item, price and deadline and leaves earnings intact.

Payment accepts WL, DL and BGL at their existing 100:1 conversion ratios. It
pays the price's denominations, combining lower locks only when needed and
splitting higher locks for change. Untouched denominations stay as they were;
this extends the pinned WL/DL algorithm to BGL. Exact official BGL denomination
selection has not been independently observed. Both the change and purchased
items must fit before stock, earnings and inventory are saved together. A
currency stack consumed by payment can free a slot for the purchased item.

Success emits `audio/cash_register.wav`, a mode-5 item recovery effect, inventory
and tile updates. Native tests verify those packets and a full purchase/owner
collection cycle across restart; they do not establish actual playback or GUI
rendering. Deterministic randomized payment checks also verify value conservation
and valid stack sizes over 3,000 mixed WL/DL/BGL wallets.

## DigiVend upgrade

An ordinary Vending Machine's owner dialog offers a DigiVend upgrade. The
server checks lock ownership, proximity and a valid balance of at least 4,000
gems before displaying a separate confirmation. Confirmation repeats those
checks and binds the original world, tile type and complete vending contents.
Client-supplied cost or gem fields cannot change the fixed charge.

Successful confirmation changes only the foreground from 2978 to 9268 and
subtracts 4,000 gems. Stock, price, earned locks, warm-up deadline, tile finishes,
inventory and clothing are preserved. Tile and gem after-images are committed
through the existing transaction journal before publication. Cancel/Close,
insufficient gems, a changed machine, moving away, nonownership and replayed
replies make no transaction. Existing DigiVends do not expose another upgrade.

Feedback uses the gem-balance and tile updates plus particle effect 44 from the
pinned reference. A gem-only upgrade does not resend unchanged inventory. No
additional sound is invented. The tests also cover exact-cost-to-zero and
recovery after journal/world/player write failures.

## Original-client GUI check

A temporary-state launch was attempted on 2026-09-14/15. The original client
passed its pinned binary/bootstrap checks and the temporary server accepted its
launch capability. UI inspection was blocked: the computer-use tool reported a
locked Mac with automatic unlock paused after physical input. The exact test
client and server were stopped, and the original executable still matched its
pinned SHA-256 afterward. No rendered dialog, animation or audible
playback was verified. The launcher now accepts `--state-dir` to pair with the
server's existing isolated-state option without replacing normal server saves
or its launch ticket; client preferences are still shared with ordinary runs.

## Remaining

Vending Hub aggregation, global price estimates and exact
GUI/audio presentation remain incomplete. Modern BGL earnings payout, official
bundle rounding and edge-case ownership/area permissions still need direct
comparison with the original game. Stock/earnings left by the old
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
- Pinned [GTOSLatest Main.cpp](https://github.com/zKaan/GTOSLatest/blob/d2108f6e6c60f69f6e02cf1ae4cff98b375352bf/Main.cpp#L10007)
  provides a second WL/DL purchase implementation and cash-register feedback;
  its bundle rounding differs from GTPS3 and it does not establish BGL handling.
- `test/vending-extra.test.mjs`, `test/vending-inventory.test.mjs`,
  `test/vending-purchases.test.mjs`, `npm run test:integration -- --vending-only`
  and `npm run test:integration -- --vending-purchases-only` cover both families.
- `test/vending-upgrade.test.mjs` and
  `npm run test:integration -- --vending-upgrade-only` cover confirmed gem
  upgrades. The Wiki documents the 4,000-gem cost and the confirmation added in
  Player Appreciation Week 2020; the pinned GTPS3 upgrade branch supplies the
  foreground change and particle effect but does not implement that confirmation.
