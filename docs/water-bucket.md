# Owned Water Bucket

Normal water use now stages inventory with the tile change:

| Action | Inventory result |
| --- | --- |
| Fill a dry tile | Consume one bucket |
| Scoop a wet tile | Keep the held bucket; recover one on a successful scoop |
| Scoop while holding 200 | Keep 200; remove water without another bucket |
| Extinguish fire | Consume one bucket; retain existing lifetime fire progress and reward rules |

All uses require an owned Water Bucket (822). Failed targets, missing supplies
and Guardian protection leave tile and inventory unchanged. Normal filling and
scooping reject Main Doors and type-15 strong tiles. Owners and listed players
can edit water in the governing world/area lock.
Area-lock access takes precedence over world-lock access. A public build flag
alone does not grant water-edit access, matching the pinned
`PlayerHasAccessOnTile` path. Fire extinguishing precedes the tile-ownership restriction, matching the reference firefighting
path. Access invitation/acceptance UI and multiple local identities remain
unfinished.

The [Water Bucket reference](https://growtopiawiki.com/w/Water_Bucket) documents
scoop recovery, spill chance, the 200-bucket cap, ownership restrictions and
extinguishing. The pinned GTopia [Water Bucket handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L3007)
consumes on fill/fire and credits a scoop when `RandomRangeInt(0, 100) < 75`.
Its [random implementation](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Math/Random.cpp)
includes both endpoints. The local roll therefore uses 101 equally likely
integer outcomes, 75 returning a bucket. This is a reference-server policy;
the current online game's exact probability remains unverified.

Fire removal, the bucket debit, lifetime count and the 100-fire reward save in
one transaction. As in the reference, reward capacity is checked before the
bucket is consumed. A full backpack drops the earned box beside the fire even
if consuming the last bucket subsequently frees a slot. Fire Hose continues to
use its reusable-tool path. Existing splash routing and fire particles remain;
no additional guessed sound or effect was introduced.

Unit checks cover fill/debit, both sides of the scoop boundary, full stacks,
unchanged inputs, rejected supplies/targets/ownership/Guardian, last-bucket fire
rewards and full-backpack reward drops. Journal, world and player write failures
are exercised for fill, scoop and firefighting; recovery or retry restores the
complete inventory/world/count/reward result without duplicate rewards.

`npm run test:integration -- --water-only` runs real native ENet requests for
protected targets, final-bucket fill, exhausted fill/fire attempts, full-stack
and ordinary scoops, Guardian, last-bucket milestone reward and restart. It is
also included in the full suite, whose older water fixtures now own sufficient
supplies and check debits. Native stochastic scoop checks accept either valid
outcome; deterministic unit checks verify the exact reference roll boundary.
Neither establishes current-online probability or rendered/audio fidelity.
Silkworm watering and other special target interactions remain to implement.
