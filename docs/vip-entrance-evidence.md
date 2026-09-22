# VIP Entrance

VIP Entrance (3798, catalogue type 84) now has native placement, facing,
owner/list/public passage, wrench settings and persistent access for up to 26
players. Only the World Lock owner can place, edit or remove it; ordinary
covering area-lock permissions still apply. A VIP list grants passage, not
building rights. Public World Locks and world administrators do not bypass a
private VIP list.

## Evidence

The [wiki revision 96570](https://growtopiawiki.com/index.php?title=VIP_Entrance&oldid=96570)
describes the independent list, 26-player limit, public option, World-Locked
placement, facing and automatic backpack recovery. Its hardness is six fist
hits or five Pickaxe hits, with four seconds to heal. The private catalogue
agrees. The pinned [public placement reference](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileChangeRequest.cpp#L414)
also restricts placement/removal to the world owner; its collision stub is not
used as evidence for passage.

Read-only inspection of the installed client verifies the native format and
passage predicate. The universal binary SHA-256 is
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`;
ARM64 slice SHA-256 is
`8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.
Addresses below are ARM64 virtual addresses:

- `0x100aa4124`: type 84 constructs extra discriminator 44 and zero owner.
- `0x100aa0c38`, `0x100aa0c6c`, `0x100aa1b14`: extra 44 reads a reserved
  byte, unsigned 32-bit owner, unsigned 32-bit count and that many 32-bit IDs.
- `0x100a92310`: collision type 6 calls `0x100aa46dc` with owner checks enabled.
- `0x100aa46fc`, `0x100aa4704`, `0x100aa47b4`: public bit, extra owner and
  explicit list checks. This collision branch has no covering-lock fallback.
  The shared predicate also handles guild metadata, which extra 44 does not
  populate; VIP does not imply guild support.

No original binary, assets or save content is included in Git.

## Interaction and persistence

Wrench an entrance as its world owner. Add a player using the native player
picker, or enter an existing local account name, including an offline account.
The latter is an offline convenience. Uncheck names and save to remove them;
use the public checkbox to admit everyone. Adding a player takes effect
immediately without a lock invitation. Unknown names do not create accounts.

Picker replies are bound to the players/connections advertised when the editor
opened. The server checks current world, coordinates, reach, ownership and a
tile snapshot again on submission. Cancel consumes the editor without changes.
Settings are staged and saved before broadcasting; a failed write publishes
nothing. All local peers use the newly saved world state immediately. Native
map/tile packets carry the same owner/list/public fields used by server pickup
checks. Breaking uses ordinary damage feedback and automatic item recovery,
retaining the entrance if the backpack cannot accept it.

## Verification and limits

`test/vip-entrance.test.mjs` covers literal bytes, sanitization, list limits,
owner/area/admin/public permissions, passage and enclosed pickup routes,
settings, full backpack conservation, source restoration and pinned native
instructions. `npm run test:integration -- --vip-entrance-only` uses two native
ENet clients and isolated state to check actual placement, picker/name edits,
removal, public/private collection, no building rights, broadcast, cancellation,
replay/reach rejection, restart/late join, failed-save atomicity and six-hit
recovery. It is included in the full native regression.

The online editor's exact wording/layout has not been captured. Movement uses
the original client's collision implementation; no GUI walkthrough or sound
playback has been performed. The server's general movement validation is not a
complete physics simulator. World transfer/reownership of an existing VIP list
is not implemented or verified; normal edits rebind its stored owner to the
current World Lock owner. Access lists start empty on planner import because
source files contain no account history. This checkpoint does not establish
complete game parity or support for other special entrances.
