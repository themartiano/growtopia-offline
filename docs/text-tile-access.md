# Sign, door and marker editor access

Wrench editing now checks the covering lock for all locally supported editable
Signs, Doors, Portals and Path Markers. Unlocked tiles, the owner, listed players,
and public lock access permit edits. Private visitors receive a read-only view.
Sign text and door labels remain readable, but these views contain no text
inputs, public-access checkbox, destination address or marker/door ID fields.

The permission is checked again when a reply arrives. Removing access after
opening an editor cannot authorize a later submission. An area lock takes
precedence over World Lock access using the shared local permission resolver.
This is ordinary text/destination editing; it does not grant the owner-only
Display Block or storage operations.

**Cancel** and **Close** discard submitted values, including replies containing
native trailing separators. Server dialog context binds the world, coordinates,
foreground item and original extra data. A changed tile, forged coordinates,
world change or repeated reply cannot reuse a previous editor. Accepted edits
are staged on a separate world and saved before acknowledgement. Inventory,
clothing and gems do not change.

## Evidence and verification

The pinned [GTPS3 World.h reference](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h)
checks owner/listed/public access for `door_edit` around line 13119. Its
`sign_edit` handling around line 17056 uses the `block_access` helper around
line 5084, and handles Path Marker and Carnival Landing IDs in the same sign
submission path. This supports applying the rule across those local families.
Some older mixed World Lock/area-lock branches differ from the local shared
resolver. Exact current online mixed-ownership and Builder limited-admin editor
behavior remain unverified.

`test/text-tile-access.test.mjs` tests the supported variant sets under unlocked,
owner, listed, public and private roles, including area overrides. It also checks
read-only contents, cancellation, access revocation, failed-save isolation and
successful retry. `npm run test:integration -- --text-access-only` exercises the
native ENet wrench/reply path for Door, Sign and Path Marker, cancellation,
forged/repeated replies, `/unaccess`, seven ownership configurations and restart.
It runs as part of the full regression suite.

This pass verifies permissions, dialog payloads and persistence headlessly.
Read-only layout and native visual feedback have not been inspected in the GUI.
Password Door and Haunted Door now have [password prompts](password-doors.md);
other specialized door gameplay remains incomplete. The
[TileActivateRequest reference](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileActivateRequest.cpp)
checks the source door's closed flag against access before traversal; that
check is now implemented with owner/listed/public access and denial feedback;
see [door traversal access](door-traversal-access.md). The existing arrival resolver skips closed
destination IDs, matching the pinned
[GetMapStartWorldPos reference](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/WorldTileManager.cpp).
Exact current online arrival behavior remains unverified. Editor permission
coverage does not prove travel parity.
