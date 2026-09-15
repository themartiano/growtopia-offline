# Provider punches and Enhanced Digging

Providers now share ordinary lock permissions and block damage. A permitted
punch first damages the provider. If the block survives and its reward is ready,
the reward is harvested. The final damaging hit removes the block instead.
Charging providers retain damage and can be broken; unimplemented reward pools
do not make their blocks impossible to remove.

Owner, listed access and public access follow the shared covering-lock rules.
Area locks override world locks. Builder's Lock build-only and limited-admin
settings apply before harvesting or accumulating damage. The pure harvest
transaction independently checks these permissions so callers cannot bypass them.

## Evidence and limits

- The [pinned GTPS3 punch handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L18361)
  gates ordinary interactions on access. Its damage path at lines 19210–19263
  precedes the surviving-provider harvest branch at lines 20173–20177. Thus
  providers can break, and an ordinary harvest punch counts toward damage.
- [Pinned Gurotopia](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/state/tile_change.cpp#L37)
  likewise checks ordinary private-world access before provider rewards. Its
  commented-out provider timing/breaking path is incomplete and is not used
  as evidence for those transitions.
- The pinned catalogue supplies raw durability and restore time: Cow and
  Science Station have 36 damage units (six normal hits), ATM has 48 (eight).
  ATM's auto-pickup property routes removal through the existing atomic
  backpack recovery transaction. Full inventory preserves the tile and charge.
- GTopia's alternate provider branch returns before ordinary damage, and its
  access exception admits provider interactions without checking harvest
  ownership. Those incomplete paths are not retained as the local policy.

The exact online combination of partial damage, harvesting, and client crack
rendering remains unverified in the original GUI. Current server ordering follows
the pinned GTPS3 implementation; a full harvest update carries the changed timer.
Charging punches avoid unchanged tile updates that would erase predicted cracks.

## Pickaxe

The ordinary Pickaxe (98) previously rendered without a gameplay effect. It now
grants Enhanced Digging through the shared equipment table. GTPS3's same handler
reduces normal hit counts by one quarter for that mod. The raw-damage model uses
eight damage per punch instead of six, preserving damage already accumulated.
This gives three hits for Dirt, five for Cow/Science Station and six for ATM.
Player knockback and punch range are unchanged. Other variants and combinations
still require their own evidence; this change does not infer powers from names.

Creative instant break follows the final-hit removal path. Fire Hose continues
to cause no block damage, including with instant break enabled. Existing timer,
world-object reward admission, recovery, inactivity healing and persistence
helpers remain authoritative; no alternate provider-only save format is added.

## Verification

Unit tests cover access for all eight implemented reward providers, public and
listed roles, area precedence, Builder's Lock restrictions and invalid identities.
Pickaxe tests cover ordinary and provider durability without changed knockback.
`npm run test:integration -- --provider-punch-only` checks real native harvest
and repeated punches, denied private-world requests, six-hit Cow destruction,
five-hit Pickaxe Science Station destruction, full-stack ATM recovery rejection,
seven remaining hits after freeing space, restart persistence, instant break and
Fire Hose. The full integration suite includes these checks.

`--provider-drops-only` separately checks native drop/merge/collector packets and
persisted reward/cooldown state. No GUI or audio engine runs in either check.

Damage now accumulates across local profiles. For auto-pickup providers such as
ATM, a full backpack permits the initial healthy hit, then blocks further damage
without changing the existing damage or restoration clock. Freeing space allows
the remaining hits; another authorized player with room can also finish. See
[shared tile damage](shared-tile-damage.md).
