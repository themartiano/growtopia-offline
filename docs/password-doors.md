# Password Door and Haunted Door

Password Door (762) and Haunted Door (4190) now require a password reply before
travel. Ordinary subtype-7 activation cannot bypass the prompt. Source lock
access is checked before prompting and again before accepting travel.

Wrenching either type shows **Password** in place of the ordinary Door ID field.
The editor uses the pinned reference's 23-character input limit; server settings
and saved worlds preserve up to 24 ASCII alphanumeric characters, matching its
server-side ceiling. Settings normalize to uppercase. Multiple password doors
may share a password. Ordinary door IDs retain their existing limits/checks.

Activation releases the client freeze, restores position/camera and opens an
empty `password_reply` input. The prompt and map tile payload do not contain the
saved password. An authorized wrench editor can view and change it. Passwords
remain in local world save data; they are game settings, not account credentials.

- A matching password is case-insensitive and allows the configured same-world,
  cross-world or `EXIT` destination. Success uses the existing travel feedback.
- Wrong replies preserve position and emit the wrong-password bubble without an
  opening sound. Leading/trailing spaces and embedded separators do not match.
- With no password set, activation explains that setup is needed. With a correct
  password but no destination, the door reports that nothing is behind it and
  does not teleport or play the opening sound.
- Cancel/Close discard the prompt. Replies bind to the opened world, coordinates,
  foreground and saved settings; changed, forged or replayed replies cannot
  authorize travel. Activating another tile/door or changing worlds also expires
  the pending interaction. Removing lock access prevents subsequent entry.
- The reply distance follows the reference: distance between the player's tile
  origin and the door's tile origin is truncated to an integer number of tiles,
  then must be at most two. Invalid/out-of-world positions are rejected.

World saves preserve long passwords through normalization, staging, restart,
and failed-save retry. Traversal does not change inventory, clothing, or gems.
The existing source-lock rules and destination-ID lookup still apply; see
[door access](door-traversal-access.md).

## Evidence and verification

The pinned [GTopia DoorDialog](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/Dialog/DoorDialog.cpp)
identifies both password-door items, exposes the password editor and prompt,
checks case-insensitive replies and distance, and handles missing destinations.
[TileActivateRequest](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileActivateRequest.cpp)
requires a prompt before normal traversal.
[GamePlayer](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp)
defines the tile-origin distance and integer truncation. These are public
interoperability references, not verification against the current official
server. The local implementation does not reproduce obvious pointer/precedence
bugs in that reference.

`test/password-doors.test.mjs` checks both families, input boundaries, shared
passwords, prompt/map secrecy, source permission, empty/unset states, binding,
reach, failed saves and reload. `npm run test:integration -- --password-doors-only`
checks native wrench/activation/reply packets, cancellation, wrong/distant/forged/
replayed replies, freeze/camera feedback, same/cross-world travel, access
revocation, 24-character password persistence and unchanged inventory/gems.
The full native suite includes this scenario.

This pass is headless. Exact rendered dialog layout, colored bubble styling,
animations and audible playback still need GUI verification. The reported
[profanity-to-`WALT` replacement behavior](https://growtopiawiki.com/w/Password_Door)
is not implemented; a verified current
filter/rule set is still needed. Current official edge cases and other special
door mechanics remain to audit.
