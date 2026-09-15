# Dice and Roshambo interactions

Dice (456) and Roshambo (1300) now use the common permission, damage, Restore
and atomic destruction rules. The former early-return handler made them
unbreakable, allowed private visitors to roll them, imposed an unsupported
three-second cooldown, and replaced the tile instead of emitting its native
roll animation packet.

Every permitted surviving punch saves a bounded result before emitting one
native type-8 packet. Dice symbols are 0–5; Roshambo symbols are 1–3. The symbol
occupies outer byte 7 (`punchRange` in the SDK), independently of actual damage
at outer offset 24. Repeated identical results still emit a roll. No additional
tile replacement, generic `switch.wav` or numeric console announcement is sent.
The original client owns presentation of this packet.

Both catalogue entries have 60 durability and a two-second Restore interval:
ten ordinary Fist hits or eight Pickaxe hits destroy them. A final hit uses
the shared removal/loot transaction without an intermediate roll. Fire Hose
can roll without causing damage, including with instant break enabled.
Covering world and area lock permissions govern damage; Builder build-only
restrictions still apply. Public use permits zero-damage rolling and does not
grant settings or destruction rights.

Both editable entries now use the shared `switcheroo_edit` Wrench dialog for
the public-use checkbox. Opening changes no state. Current covering-lock edit
access is required; explicit cancellation, malformed values, stale contexts
and replay are rejected. The public flag and roll symbol survive restart.
Random blocks persist no ON/Silenced setting. The client owns their temporary
ON bit and animation deadline. These two additions bring the shared
mechanical editor family to 142, without adding random blocks to ON toggling.

## Evidence and limits

Read-only ARM64 disassembly of the installed v5.55 executable independently
confirms the packet fields. Executable SHA-256:
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
At `0x100aaae8c`, the world packet dispatcher selects subtype 8, loads damage
from body offset 0x14 (outer 24), and calls `0x100a8ef94`. It then checks item
type 36 at `0x100aaaec4`, loads the symbol from body byte 3 (outer byte 7), and
calls `0x100aa44f0`, which stores that symbol in the tile-extra record. The
damage function accumulates damage and updates the catalogue Restore deadline.
This inspection creates no client process or window. It establishes the native
field interpretation, not visually observed animation or playback. The type-36
path at `0x100a8f1f0` also uses a local animation deadline: repeated punches
still accumulate damage and replace the result, while `0x100a8f374` prevents
restarting the animation before its deadline. The server does not need to
block punches for that presentation timing.

The private pinned catalogue supplies type 36, editability, durability and
Restore. The public server references are interoperability evidence rather
than captures of the live service:

- [Gurotopia random-block handling](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/state/tile_change.cpp#L209)
  supplies both symbol ranges and combines rolling with ordinary damage.
- Its [damage packet writer](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/database/world.cpp#L393)
  stores the result in the high byte of the type word and damage separately.
  The [state structure](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/database/peer.hpp#L177)
  establishes their outer offsets. The local implementation uses actual tool
  damage and avoids that reference's assumptions about fixed Fist damage.
- [GTPS3](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L20352)
  independently supplies the roll byte, including a zero-damage roll. Its
  duplicate damage notification and uniform range for both items are not used.
  Its [generic public editor](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L20885)
  supplies dialog fields. Applying that editor to these two items is inferred
  from their editable metadata and the shared interaction model; it still
  needs original-game comparison.

No GUI animation or audible playback is certified by the headless tests.
Exact online drop probabilities, animation timing, equipped-hand packet
presentation and multiplayer behavior remain outside this checkpoint.

## Verification

Unit tests cover every symbol interval, both normal/Pickaxe destruction
sequences, exact Restore boundary, Fire Hose, instant break, denied entropy
consumption, world/area/Builder permissions and immutable planning. Shared
editor tests cover all 142 editable members and reject malformed submissions.
Loot tests preserve the symbol and tile when object IDs are exhausted.

`npm run test:integration -- --random-blocks-only` exercises both items over
native ENet: packet byte 7 versus offset 24, single notifications, repeated
rolls, all normal/Pickaxe hits, permission roles, zero-damage public use,
Restore, Fire Hose, instant break, exhausted loot IDs, inventory/gem balances,
Wrench cancellation/invalid values/replay/visitor rejection and saved state
through server restart. Focused fixtures include active WinterFest and Lunar
New Year notices and fence login completion before asserting the absence of
roll console feedback; the full-suite run exposed that arrival-order race.
The full native suite includes this group.
