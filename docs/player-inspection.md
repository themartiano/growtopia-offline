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

### Target-area follow-up (2026-09-15)

The current community [lock guide](https://growtopiawiki.com/w/Lock_(block_category))
explicitly gives lock owners and listed users Kick/Pull control over players
standing inside that lock's area. The [command guide](https://growtopiawiki.com/w/Chat)
also describes Pull in terms of the target's location, and says that only a
World Lock controls players on the White Door or Bedrock. Kick returns its
target to the White Door, bypassing a saved Checkpoint. These are community
gameplay descriptions, not official-server captures or independently verified
protocol implementations.

This strengthens target-area checking over the actor-area predicate in GTopia's
unfinished handler. The local `governingLock` helper can resolve the target's
ordinary covering lock, but its general editing policy must not automatically
grant player-control privileges to public visitors. Native integration must
recheck the target's live world/position and current lock access when an action
is submitted; an old Wrench menu cannot preserve revoked access or a departed
avatar. Pull and Kick must also cancel any pending trade involving a moved player.

Remaining rule questions include precedence for a world owner inside another
owner's area, protections for owners/admins, Builder's Lock restrictions and
avatar overlap at area boundaries. The special White Door/Bedrock rule also
requires its own cases instead of blindly using a tile parent. Implementation
and native action tests remain pending; this evidence does not turn the current
inspection menu into functioning Pull/Kick controls.

The pure `playerControlLock` helper now resolves the target's current top-left
tile, follows live area-lock parents, and falls back to world-lock coverage.
White Door variants and Bedrock bypass area parents and require a world lock.
Negative, non-finite and out-of-world positions return no controlling lock.
Tests cover adjacent area boundaries, changing parents, world-lock removal and
the special tiles. This helper is not yet connected to native player actions;
actor authorization, target protections, movement and trade cancellation remain
required before Pull/Kick can be considered implemented. Exact avatar-overlap
selection at boundaries remains unverified against the original client.

## Pull integration

`/pull <local handle>` and eligible other-player Wrench menus now use the live
target-area lookup. Exact account handles take precedence over unique prefixes
of at least three characters; ambiguous matches are rejected. The actor must
own or have listed access to the controlling lock. Public editing does not grant
Pull privileges. The controlling lock's owner is protected, following GTopia's
owner guard. Same-world presence, target position and access are checked again
on submission. Consumed menu contexts cannot be replayed.

A successful pull cancels the target's trade, clears their interactive context,
moves them to the actor's current position and sends the native position update,
observer movement and pulled overlay. Other same-world players receive the
announcement and teleport sound cue, with individual sound settings respected.
Inventory, XP, profile and saved checkpoint are unchanged.

All 1,011 unit tests pass. Native `--player-pull-only` passes command/Wrench
movement, position broadcast, overlay, stale-menu rejection, trade cancellation,
unchanged saves, target movement out of an area and access revocation after a
menu opens. Another world receives no position/overlay updates. Unit checks
cover listed access, public denial, owner protection and command ambiguity.

This implements the documented ordinary permission model; it does not establish
official mixed-owner area precedence, Builder's Lock variants or avatar-boundary
selection. Native sound/render fidelity also remains unverified. Kick is implemented in the later checkpoint below. The live full regression at `4c56ff7` predates this addition.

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


## Kick integration

`/kick <local handle>` and eligible Wrench menus now kick the target to the
Main Door using the existing death/respawn packet sequence. The saved Checkpoint
is bypassed for this action and preserved for the next ordinary respawn. The
[community command guide](https://growtopiawiki.com/index.php?title=Chat&oldid=249445)
describes this White Door behavior. Worlds without an entrance use the existing
local fallback spawn; this fallback is local behavior, not an online parity claim.

Kick uses the same current target-area, direct-access and controlling-owner
protection checks as Pull. Public editing does not grant Kick. Permission is
rechecked when the button is submitted, and target movement or revoked access
invalidates authorization. The earlier cross-lock/Builder's Lock and avatar
boundary questions remain unresolved rather than being treated as verified.

Before moving a target, the server cancels their trade and invalidates open
inspection/interactive contexts. Inventory, gems, profile, XP and the saved
checkpoint are unchanged. The existing respawn path handles adventure-goblet
loss, contact-health reset, unfreezing and camera reset. No new guessed sound
asset is sent; native `OnKilled` feedback uses the same path as existing hazards.
Rendered death effects and audible feedback remain unverified while GUI testing
is paused.

The native `--player-kick-only` test covers command and Wrench activation,
position/death/overlay packets, observer movement, other-world exclusion,
checkpoint bypass followed by an ordinary checkpoint respawn, stale replies,
trade cancellation, unchanged saves, moving out of an area and access removal
while a menu is open. The existing `--player-pull-only` remains a regression
check. Command-resolution tests cover self-kick, invalid input and local handles.
The full unit suite passed 1,203 tests before the additional focused Kick
resolution test, which also passes. Kickall now has [delayed world-control support](kickall.md). Temporary world bans now have command and
Wrench support; see [world ban coverage](world-bans.md).
