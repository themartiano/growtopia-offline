# Chest punches and contents

All eight catalogue type-32 chests now share normal lock permission and damage:
Treasure Chest, Refrigerator, Giant Clam, Highly Combustible Box, Booty Chest,
Davy Jones' Chest, Cooler Box and Mage's Chest. A surviving punch opens or closes
the chest; the final damaging hit removes it through the ordinary atomic break
transaction. Existing stored items and gem value are preserved; ordinary break gems can
regroup the gem objects into new denominations. Special fire crafting
for Highly Combustible Box continues through its separate existing handler.

The catalogue gives the first seven 60 damage units (10 ordinary or 8 Pickaxe
hits), and Mage's Chest 36 units. Damage uses the shared healing/equipment rules.
Creative instant break removes the block. Fire Hose can still toggle the chest
but cannot damage it, including with instant break enabled. Owner, listed,
public, covering-area and Builder permissions use the shared break policy;
denial occurs before toggling or accumulating damage.

A surviving ordinary punch saves a cloned world before publishing the new state
or retaining its damage. It sends native type 8 with player net ID, tile position
and punch damage, rather than a full tile replacement that resets cracks.
Zero-damage Fire Hose toggles use a tile update. Final destruction uses the
existing removal/loot update. No extra generic sound is layered on these paths.

## Contents

Chest contents remain ordinary world objects. A closed chest now rejects item
and gem pickup requests even when they carry a valid UID, token and nearby
position. The check uses the object's center (sprite origin plus eight pixels)
and the chest's live on/off flag. Opening permits normal pickup, including
partial stacks, capacity rejection and gem balance limits. Closing blocks pickup
again. Destruction exposes the existing objects without returning, copying or
removing their value. Existing gem denominations may regroup with normal
break rewards. Visibility remains the native client's responsibility.

## Evidence and verification limits

- The pinned client catalogue descriptions explicitly describe punch-to-open
  storage with hidden contents when closed, and supply the type, collision,
  durability and facing data used here.
- [Pinned Gurotopia tile changes](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/state/tile_change.cpp#L201)
  toggle the chest, then call ordinary damage and remove the block at its hit
  limit. Its access gate precedes punch interactions.
- [Gurotopia's damage packet](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/database/world.cpp#L393)
  uses type 8, player net ID, damage 6 and the punched tile position.
  [GTopia's equivalent](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L629)
  corroborates those fields and accepts actual punch damage. Local Pickaxe sends
  8 to match its shared damage profile. GTopia also sends a full tile update after
  damage; the local surviving-chest route follows Gurotopia's damage-only path.
- [GTopia object pickup](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/ObjectActivateRequest.cpp#L25)
  resolves the object's center and rejects collidable destinations before credit.
  Its [collision check](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L1424)
  makes COLLISION_IF_OFF solid unless the on flag is set. All eight catalogue
  chests use this collision type (4). The local pickup check independently
  enforces that closed-chest boundary. General destination collision and path
  reachability now use the shared [pickup access check](pickup-access.md), with
  special passage families still pending.

`test/chest-pickup.test.mjs` covers all eight families, items and gems, partial
and full stacks, four tile-edge boundaries and preserved authoritative inputs.
`npm run test:integration -- --chests-only` checks every family's toggle/damage/
break cycle, raw type-8 fields, retained facing/background/items and exact gem
value conservation under a fixed rewarding roll, owner/listed/
public/private permissions, Pickaxe, instant break, Fire Hose, actual item/gem
pickup and restart persistence. It is also part of the full native suite.

Native packet checks do not prove visual crack stages, hidden-item rendering,
collision presentation or exact sound playback. Those remain original-client
GUI checks; no GUI or audio engine runs in the headless tests.
