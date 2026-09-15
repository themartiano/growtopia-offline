# Growing-tree removal

A Fist punch on a growing tree now follows ordinary lock permission and raw
catalogue damage. It no longer returns before damage or sends an unchanged tile
update that clears the client's predicted cracks. Mature trees still harvest
before damage, including when a previously damaged tree becomes ready after a
growth spray. Successful removal preserves the background and stages its loot
with the removed tile in one world after-image.

Dirt Seed has 120 damage units and a two-second inactivity restore time in the
pinned catalogue: 20 ordinary punches or 15 with Pickaxe's eight damage units.
The shared damage helper supplies other seeds' own catalogue values, equipment
modifiers, healing and creative instant break. Fire Hose remains unable to cause
block damage. Permissions and persistence use the existing shared helpers.

## Evidence and limits

The [pinned GTopia punch handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileChangeRequest.cpp#L720)
returns early only for a mature seed, then passes growing seeds into ordinary
damage. [Pinned Gurotopia](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/state/tile_change.cpp#L185)
and [pinned GTPS3](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L19114)
corroborate that ordering.

GTPS3's immature-seed destruction branch at lines 19936–19946 returns one copy
of the same seed on half its rolls, suppressing recovery when the paired fruit
is dropless or rarity 999. This is the explicit local compatibility policy;
**the live game's probability has not been verified**. GTopia's seed reward
handler is a TODO, and Gurotopia skips seed rewards; neither supplies a complete
alternative probability model. Local eligibility also requires a canonical,
safe seed and valid fruit pair. The bundled catalogue admits 1,199 seed records
to this recovery policy; that count is not a claim that every such tree has its
other special gameplay implemented.

Removal never grants early fruit or gems and does not use the persisted mature
harvest decision. It can yield zero rewards. A full backpack does not prevent a
ground seed drop; object-capacity/UID failure preserves the entire live tree.
Mature harvesting retains its separate persisted rewards and modifiers.

## Verification

`test/immature-trees.test.mjs` checks half-open probability boundaries, ineligible
pairs, canonical data, damage/healing, background retention, lock rejection,
no early fruit/gems, and object UID exhaustion rollback. The full catalogue loot
test separately counts block, block-to-seed and growing-tree recovery policies.

`npm run test:integration -- --immature-trees-only` runs the actual server over
native ENet with isolated state. It verifies 20/15-hit removal, no unchanged
crack-reset packets, full seed stacks, world/background persistence after restart,
a 19-hit tree becoming mature via an owned growth spray, private locks, instant
break and Fire Hose. The full native suite includes this check. No renderer or
audio engine runs; visual crack stages and actual sound playback remain unverified.
