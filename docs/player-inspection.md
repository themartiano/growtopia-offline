# Other-player Wrench inspection

Wrenching another avatar previously redirected to the self-profile warning.
It now opens a native dialog showing that player's name and level, with
**Add as friend**, **Trade**, **Send Message** and **View worn clothes**. The clothing page reads all nine equipment slots from
the live session, including changes made after opening the menu, and offers
Back and Close. Empty equipment has an explicit empty state. Inspection never
writes saves or exposes the target's inventory, gems or profile-edit controls.

Both pages now use the same current formatted name as the target's avatar,
including lock-access colors, Dr./Legendary and temporary title suppression.
The pinned GTopia popup uses `GetDisplayName(true)` for its heading; that name
formatter includes world owner/admin colors and titles. The server computes
the heading when each page opens, so a rename or title change is not cached.

The native `action|wrench` net ID selects an avatar in the same world.
The server binds the menu to that avatar's connection and the current world.
Replies must match the issued dialog and target; travel and disconnect clear
the context, so returning to a world or reusing an avatar ID cannot revive it.
Self-Wrench retains the existing dashboard.

## Evidence and limits

The pinned [Gurotopia Wrench handler](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/action/wrench.cpp)
uses the `popup` dialog, embedded `netID`, `WrenchMenu` popup name and
`show_clothes` button for other-player inspection. The clothing page here uses
the existing native icon-label dialog primitives. Its exact official layout,
transmuted-item presentation, item-detail links and original-client rendering
have not been established. Equipment lists actual equipped item IDs.
Trade now opens the native negotiation flow; see [trading](trading-evidence.md).
Send Message opens a guarded native composer; see [private messages](private-messages.md).
Add as friend now supports reciprocal local requests; see [friendships](friendships.md).
The pause-menu Friends list now supports local management; report and moderation
actions remain missing.

### Pull permission conflict

Pull was investigated before implementation. The pinned
[GTPS3 command handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L10004)
checks world owner/admin access, then moves the target to the actor's position,
sends `OnSetPos` and an overlay, and emits `audio/teleport.wav` to other players.
Its permission check does not actually inspect area-lock coverage, despite its
denial text referring to the area where the target stands.

The pinned [GTopia permission routine](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp#L1470)
instead resolves the **actor's** tile and covering lock, requires listed/owner
access, and protects that lock's owner. Its
[popup handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/Dialog/PopupDialog.cpp#L42)
advertises Pull/Kick but does not implement these actions. These references
do not settle actor-versus-target area checks or owner precedence across
overlapping locks. Pull/Kick remain pending stronger evidence; do not treat
either reference's partial implementation as verified official behavior.

## Verification

- `npm test`: 882 passing tests. Inspection cases cover nine slots, empty clothing,
  text escaping, omission of private fields, and world/avatar/connection binding.
- `npm run test:integration -- --local-identities-only`: passes real ENet
  other-player Wrench, Back, live equipment changes, forged-target rejection,
  unchanged player saves, and invalidation after target travel and reconnect.
  Existing inventory, lock, self appearance and restart checks also pass.
- `npm run test:integration -- --lock-invitations-only`: passes existing
  self-Wrench invitation, acceptance, revocation and persistence checks.
- `npm run test:integration -- --world-chat-only`: title selection, rename,
  owner/admin colors and Doctor Repulsion are checked across chat and both
  inspection pages using native packets. Access removal updates chat color.

No GUI or audio testing was performed. The subsequent complete native suite
passed all 111 groups at `4675c57`, including the expanded inspection checks.
