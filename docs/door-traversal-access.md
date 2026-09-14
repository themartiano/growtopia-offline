# Door traversal access

Entering a closed Door or Portal now checks the lock governing the **source**
tile before resolving any destination. The lock owner, a listed player, public
lock access, or an unlocked area permit traversal. A private stranger is denied.
Inside an area lock's coverage, its ownership/access overrides the World Lock.
An open source door allows visitors regardless of the lock's private setting.

The guard applies before same-world travel, loading another world, `EXIT`, and
an empty Portal's Main Door fallback. Denial preserves the current world and
position, releases the client's freeze state, restores the configured camera,
and sends the locked-door talk bubble and console explanation. It emits no
`door_open.wav` event. Successful travel retains its existing opening feedback.
Both canonical Main Door variants still exit to the world selector.

Access is re-evaluated on every activation. `/unaccess` immediately revokes entry
to a private closed door. Traversal does not debit inventory, alter gems, or
change the source/destination tiles. Saved locks and door flags remain effective
after restart.

Destination-ID lookup is a separate rule. It still skips closed destination
doors and falls back to the Main Door if no eligible ID matches. This matches
the pinned GTopia lookup; source access does not bypass that selection rule.

## Evidence

The pinned [GTopia TileActivateRequest](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileActivateRequest.cpp)
checks the source's closed flag before parsing its destination and restores
camera/freeze state with a locked-door bubble on denial.
[GTPS3 Source.cpp](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/Source.cpp)
around lines 5258–5264 allows source traversal through `block_access` or the
source's open flag. Its [block_access helper](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h)
around line 5084 includes public lock access. This is the public-access rule used
locally; GTopia's access helper differs, and exact current online mixed-lock and
public-lock edge cases have not been directly verified.

The pinned [GetMapStartWorldPos](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/WorldTileManager.cpp)
explicitly skips closed destination IDs. Other public implementations differ;
current official arrival behavior remains a verification gap.

## Verification and remaining work

`test/door-access.test.mjs` covers every locally supported Door/Portal variant,
owner/listed/public/unlocked/private roles, area precedence, access revocation,
explicit player identity, early rejection before world loading and fallback,
and preservation of destination selection. `npm run test:integration --
--door-access-only` checks actual subtype-7 activation packets, seven ownership
configurations, same/cross-world travel, empty portals, blocked exits, talk
bubbles, camera/freeze/position packets, opening-sound admission, `/unaccess`,
and restart persistence. The full native suite includes this scenario.

This is headless protocol/state verification. Rendered bubbles, camera animation
and audible playback remain unverified. Password Door/Haunted Door now have
[password prompts and validated replies](password-doors.md); their remaining
filter/presentation gaps and other specialized door gameplay still need work.
