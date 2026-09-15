# Weather-machine punching and recovery

The old server toggled weather on every punch and returned before damage or
lock checks. All 44 machines with a fixed weather mapping now use ordinary
durability, covering-lock permissions and atomic auto-pickup recovery.

A hit can toggle weather only when it starts at full health and does not destroy
the machine. Further hits accumulate damage without changing weather until the
catalogue Restore interval elapses. Ordinary machines have 60 damage units and
take 10 Fist or 8 Pickaxe hits. Neptune's Atlantis and Draconic Dragon's Keep
machines have 252 units and take 42 Fist or 32 Pickaxe hits. Restore is 2 seconds
except Atlantis, Dragon's Keep and Emerald City, which use 5 seconds.

Matching weather toggles off even if another identical machine or `/weather`
selected it. Otherwise the punched machine becomes the source and the previous
source's ON flag clears. Destruction of the active source returns to local
default weather; destroying an inactive machine leaves another source intact.
Each of the 44 mapped machines returns directly to the backpack. A full stack
rejects the entire destruction, preserving the machine, world weather, objects
and inventory. No ground reward or gem payout accompanies auto-pickup.

Owner, listed-access, public-lock and covering-area rules apply before use or
damage. Builder restrictions also apply. A stray tile-public flag does not grant
weather control. Fire Hose cannot damage or instantly break a machine. It can
toggle a healthy one; if equipped after damaging the machine, it must still
wait for Restore. Instant destruction emits no intermediate activation.

On a weather change, a cloned world is saved before adopting the new source or
sending updates. Source flag updates precede the native type-8 damage packet.
Subsequent partial hits send damage without replacing the struck tile or
repeating the weather Variant. Removal, auto-pickup inventory credit and source
cleanup share the existing world/player journal. Configurable TileExtra values
are retained through punches and saves.

## Evidence

The private pinned item catalogue supplies durability, Restore, auto-pickup
flags and the damaged-machine restriction in the ordinary descriptions.
[GTopia's weather punch handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileChangeRequest.cpp#L882)
checks pre-hit full health, surviving damage and the world's current weather
ID. Its [health calculation](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileInfo.cpp#L251)
applies the catalogue Restore delay before returning health.

Community references disagree: Gurotopia toggles on each hit, while GTPS3 uses
a fixed activation timer. The local behavior follows the catalogue's explicit
damage restriction and GTopia's health check, rather than an unrelated fixed
cooldown. Existing source tracking determines which machine's removal should
clear weather; this avoids removing another machine's active effect.

These sources are interoperability evidence, not a capture of the current
online service. Headless packets verify the emitted state and order, not the
exact original-client animation, rendered crack stages, environmental audio or
playback. In particular, visual crack handling on a different source whose ON
flag changes still needs original-client comparison.

## Verification and remaining work

`npm test` covers normal and Pickaxe damage for every mapped machine, exact
Restore boundaries, permission and Builder combinations, Fire Hose, instant
break, duplicate/current-weather toggling, full-stack rejection and all 44
auto-pickup transactions.

`npm run test:integration -- --weather-punches-only` sends real ENet punches
through destruction for all 44 machines and checks exact weather emissions,
source flags, damage packets, unchanged ground objects/gems, inventory credit
and restart. It also checks machine switching, identical machines, direct
weather commands, actual Restore waits, lock/area/Builder access, Pickaxe,
Fire Hose, instant break, capacity denial and preserved special extra values.
The full integration suite includes this group.

The fixed mappings include several machines with configurable extra records;
their controller dialogs and parameter-dependent rendering remain incomplete.
The lab still uses its inherited clear/default ID 41. The pinned
[GTopia weather enum](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/WorldInfo.h#L15)
defines default as 0, and Gurotopia's mapping falls back to 0. Resolve this
discrepancy against the original client next, including compatibility for old
saves and pending world/player transactions; the passing tests currently
verify the lab's existing default, not that ID's fidelity to the live game.
Infinity, Guild and Epoch behavior, world-lock default weather, seasonal world
overrides and exact v5.55 catalogue/media matching remain separate gaps. This
checkpoint does not claim those controllers or all weather effects are complete.
