# Shared tile damage

Punch damage now belongs to the world tile. All connected local profiles use
one transient damage record for its world, coordinates and foreground/background
material. Each player's tool contributes its actual damage to the same total.
The catalogue's inactivity restoration timer is measured from the last damaging
hit. Travel, disconnect, respawn, tool selection, rejected punches and edits to
other tiles do not heal the block. Server restart clears transient damage.

Replacing or removing either material clears that coordinate's damage after the
durable tile change is published. Creative reset clears the world's damage.
Metadata changes such as opening a chest, rolling Dice, toggling a switch or
harvesting a provider preserve damage. Public use without breaking permission
and Fire Hose interactions add no damage and do not extend the timer.

Ordinary foreground/background and provider punches send native type-8 damage
packets to every avatar, including the actor, carrying the server-assigned actor
ID and raw damage. The September 21 playtest exposed that relying on local
prediction left the punching player without visible damage feedback. Chests, Guardian,
random blocks, switches and weather machines retain their established native
interactive packet paths, now driven by shared health. Final removal uses the
existing staged world/player transaction and publishes the resulting tile and
rewards once; another finishing request sees the new material.

Auto-pickup items can receive their initial healthy hit with a full backpack.
While damage remains active, an actor who cannot hold the recovered item is
stopped before another damaging hit. The existing damage and timestamp remain
available to another authorized player with room. Once space is freed, the same
player can continue. This corrects the older behavior that accumulated a full
break attempt and then erased its progress on inventory failure.

The pinned GTopia reference stores `m_damage` and `m_lastDamageTime` on
[TileInfo](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileInfo.h).
Its [tile implementation](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileInfo.cpp)
applies restoration before accumulating damage. Its
[punch handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileChangeRequest.cpp)
checks auto-pickup capacity before further damage to an already damaged tile.
The server retains the lab's existing catalogue and native-client durability
contracts; community code is interoperability evidence, not visual certification.

`npm run test:integration -- --shared-damage-only` drives three native clients
through alternating punches, mixed tool strength, denied punches, Fire Hose,
public use, world separation, travel/disconnect, replacement, elapsed healing,
restart, and concurrent finishing requests with reward conservation. Covered
families include Dirt, Cave Background, Treasure Chest, Cow, ATM, Guardian
Pineapple, Dice Block and Cannon. The test verifies packet fields and saved
outcomes without launching a renderer or playing sound.

Rendered crack stages, late-join crack presentation, and audible material cues
remain unverified. Metadata tile refreshes can still reset native crack
presentation even though server damage remains correct; that client rendering
contract needs explicit GUI verification.

`--gameplay-feedback-only` now verifies actor and observer packets on every
surviving hit, with no full-tile refresh resetting damage: Dirt and Cave
Background break after three ordinary hits, while Rock requires ten. The shared
damage fixture explicitly sets extended creative range to exercise its distant
tiles; normal and modified reach are covered separately by the feedback suite.

Checkpoint validation: 865 unit tests pass, plus the focused native shared-damage,
provider-punch, Guardian, mechanical-interaction, weather-punch, chest and
random-block groups. The full native suite now contains 109 groups; no complete
109-group run was repeated for this checkpoint.
