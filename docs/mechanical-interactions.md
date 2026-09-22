# Switch, audiovisual and Gateway interactions

The previous server returned after toggling a switch or audiovisual block. That
made all 131 supported members impossible to break through normal Fist use,
allowed private visitors to toggle them, and replaced the tile on every hit.
Gateway Wrench use also immediately changed its public-access bit.

The current shared punch path covers the 23 supported type-31 SwitcherROOs,
61 audited type-12 props and all 47 pinned type-122 audiovisual furnishings.
Signal Jammer (226) now adds one dedicated type-12 toggle, bringing the punch
family to 132; its active state masks private-message locations. Evil Eye adds
one audited type-45 member (133 total), using the same punch path and an
ON-gated contact hazard; see [restoration progress](planner-restoration.md). Jammer Wrench
settings remain pending; see [private messages](private-messages.md).
Surviving punches save the next ON state before retaining damage or notifying
the client. Normal damage uses native type 8 with the player ID, coordinates
and actual damage value; it does not send a crack-resetting tile replacement or
an additional generic `switch.wav` instruction. Final hits enter the ordinary
atomic block-removal/reward path, including auto-pickup capacity rejection.

Permission to use a switch and permission to break it are separate. Covering
lock owners, access lists and public locks follow shared permissions. A tile's
public-use bit allows visitors to toggle it without accumulating damage or
using creative instant break. Builder restrictions still control damage when
a listed player can edit. A private visitor cannot change settings merely
because the switch is usable by the public. Zero-damage interactions, including
Fire Hose, update the saved ON flag and send the resulting tile state.

Ordinary Fist does 6 damage; Pickaxe does 8. Catalogue durability and Restore
apply across the family. Fire Hose cannot destroy these blocks even with
instant break enabled. Failed auto-pickup preserves the block and its saved
state. Foreground removal now clears its facing bit unless the surviving
background is flippable, so the immediate tile frame agrees with restart state.

## Wrench behavior

The 143 editable members are 16 Gateways, 16 SwitcherROOs, 61 type-12 props and
47 type-122 furnishings, plus Dice, Roshambo and Guardian Pineapple. See
[random block interactions](random-block-interactions.md) for their separate
punch path and the editor mapping evidence, and
[Guardian interactions](guardian-interactions.md) for its healthy-hit exception. Catalogue item flag 0x2 means editable; it is not
the item-public flag 0x1000 or the tile-public flag 0x80.

Opening the editor changes no state. Gateways and switches use `switcheroo_edit`
with `checkbox_public`; audio props use `boombox_edit` and also offer
`checkbox_silence`. The latter preserves bit 0x200, the foreground alternate-mode
bit used for this audio setting. ON, facing, environmental flags, background
and inventory remain separate from these edits. Public and silence flags now
survive the world sanitizer and restart.

Locked-area editors require current covering-lock edit access. An unlocked
object explains that its additional properties require a lock. Visitors receive
a view without editable controls. Replies bind to world, coordinates, object
and flag state; replay, stale contexts, invalid checkbox values and explicit
Cancel/Close are rejected. Both explicit OK and native submissions without a
button label are supported when the required checkbox fields are valid.

## Evidence and limits

- The private pinned catalogue supplies family membership, editability,
  durability and Restore. Its seven non-editable adventure collectibles are
  excluded from generic Wrench settings.
- [GTopia TileInfo::PunchTile](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileInfo.cpp#L219)
  combines ordinary damage with ON toggling for chests, SwitcherROOs and both
  boombox families. Its [damage packet writer](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L629)
  supplies the native type-8 fields. The local code sends the actual tool damage.
- [GTPS3 public switch handling](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L18341)
  distinguishes public interaction from subsequent destruction. Its Wrench
  [audio settings](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L13024)
  and [switch/Gateway settings](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L13067)
  provide the dialog fields and flag meanings. Local permission checks use
  covering-area precedence and the existing Builder rules rather than copying
  its world-owner shortcuts.

These community implementations are interoperability evidence, not an exact
online-service capture. GTopia's broader boombox access exception is not used
to grant unauthorized damage. The family-wide settings mapping follows the
audited types and editability metadata; special-item exceptions still need
original-client comparison. Native animation, sound selection and Silenced
playback remain unverified in the GUI.

Adventure items still need per-player temporary acquisition, loss on leaving,
and quest/gateway behavior. WOTD Coin, Monster Nian, Cactus Pot and Portals still
need their specialist gameplay. This checkpoint restores common interaction
and destruction; it does not establish full behavior for those items.

## Verification

`npm test` exercises every supported family's normal/Pickaxe damage and all
143 editable members' setting round-trips, plus permissions, Restore, Fire Hose,
malformed submissions and foreground/background facing.

`npm run test:integration -- --mechanical-interactions-only` punches every one
of the 133 toggle blocks through destruction over real ENet, checks ordinary
versus auto-pickup inventory results and restart state, and covers visitor,
listed/public, public-use-only, Pickaxe, instant-break, Fire Hose and full-stack
cases. Gateway, switch and both audio-family editors are exercised for opening,
Cancel, invalid input, save, exact flag packets, replay, restart and visitor
privilege rejection. The full integration suite includes these checks.
