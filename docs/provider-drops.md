# Collectible provider rewards

Cow, Chicken, Buffalo, Coffee Maker, Well, Sheep, Tea Set and Science Station
produce world objects on harvest. A full backpack does not block production.
The existing pickup transaction admits what fits and leaves any remainder in
the world; collection feedback belongs to pickup, not harvest.

## Evidence

- [Gurotopia, pinned 74603b4](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/state/tile_change.cpp#L145)
  routes classic item providers and Science Station through `add_drop`.
- [GTopia, pinned caaddd8](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L2768)
  routes its implemented Science Station reward through `DropObjectOnTile`,
  with a separate direct-balance branch for gem rewards.
- The [2016 balance-patch Gazette reproduced on City Pack](https://growtopiawiki.com/w/City_Pack)
  specifically changed ATM payouts to direct collection. That currency
  exception does not justify direct backpack credit for ordinary item providers.

This corrects the previous backpack admission policy. It does not establish
official probabilities: the existing conservative classic quantities and
documented community Science Station weights remain unchanged. ATM remains
unsupported because its available payout distributions conflict. Its charge
is retained; do not adopt the obsolete ground-gem behavior from Gurotopia.

## Transactions and packets

`stageProviderHarvest` clones world and inventory, stages the entire chosen
reward through the shared dropped-object merger, then resets the cloned timer.
Inventory is unchanged. Object limits, exhausted UIDs, invalid positions, or
other admission failures discard the after-image, preserving charge and loot.
Merging into an existing stack can succeed even when no further UID is available.

The existing durable world/player transaction saves drop objects, UIDs and
timer together. Only after commit does the server send native object delete,
modify and spawn packets, followed by the provider tile update. Harvest sends
no inventory update or synthetic collection sound. Native pickup uses its
existing ownership, capacity and persistence checks. The native collector
packet owns animation and sound; no duplicate sound variant is added. See
[object pickup](object-pickup.md).

Production uses the shared 16-pixel loot scatter policy. Exact online scatter,
XP, probabilities and rendered/audio fidelity
still need comparison. Provider access and damage now follow the shared rules;
see [provider punches](provider-punches.md). Unit and native packet checks do not
prove GUI fidelity.

## Verification

Unit coverage includes all eight provider outputs with full reward stacks,
Sheep Shears, cooldown, immutable inputs, merged stacks, exhausted UIDs,
all-or-nothing overflow, and durable failure/reload behavior. The full native
ENet suite checks Cow and Science Station harvest-to-pickup, repeat-punch
cooldown, and Buffalo production with a full Milk stack followed by pickup.

`npm run test:integration -- --provider-drops-only` checks exact native spawn
and merge fields with Sheep Shears, full-stack harvesting, dropped objects and
cooldown after restart, and native collector feedback without duplicate sound
variants. It does not run an audio engine.
