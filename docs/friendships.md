# Local friendship implementation

## Implemented foundation

`src/friendships.mjs` represents each relationship once using a sorted pair of
stable local user IDs. Each direction has independent `mute` and `blockTrade`
settings. Addition is idempotent, removal erases both directions, and changing
one player's settings preserves their friend's settings and unrelated pairs.
The strict schema rejects duplicate/self pairs, invalid IDs, unknown fields and
coercible settings. Plans return independent after-images without changing input.

`src/friendship-store.mjs` stores the complete graph in `data/friendships.json`.
A single-writer atomic rename saves both sides together with file/directory
flushing and mode 0600. A failed temporary write preserves the prior graph;
retry does not create duplicate relationships. Invalid existing state throws
instead of being silently replaced. The server must treat a save exception as
fatal before publishing success, consistent with existing inventory transactions.
No player inventories, profile records or worlds are touched.

## Native friend requests

Wrench another local avatar and choose **Add as friend**. A single request
notifies the target but does not change saved friendships. The target accepts
by choosing Add as friend on the sender. The controller saves the complete
relationship before publishing either success message or acceptance sound.
Repeated requests do not duplicate notifications or saved relationships.

Pending consent binds both connection IDs, both user IDs and the current world.
Travel and disconnect clear requests involving that connection. Returning or
reconnecting cannot revive them. The first request follows the reference's
horizontal distance check: players must be less than three tiles apart.
Reciprocal acceptance checks the outstanding same-world request. Exact official
vertical reach remains unverified. Self, unlogged and other-world targets reject.

Request and acceptance cues honor each recipient's local Feedback sounds setting.
Spectators receive neither. Startup validates the social ledger before publishing
readiness. Save failures stop the server before success feedback; existing
friendships survive failed writes and restart. Player assets remain untouched.

The friends-list menu is not available yet. Remaining work includes native list
and options, removal UI, online status, location sharing, notifications, mute
and trade-block enforcement. The store supports those directional settings, but
the server does not expose or enforce them yet. Full friendship parity is pending.

## Primary evidence

The pinned [GTPS3 friend-add handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L15709)
uses reciprocal `friend_add` actions to create both records, initially unmuted
and permitting trades. It sends `audio/tip_start.wav` on a request and
`audio/love_in.wav` to both players on acceptance. It checks horizontal distance
for new requests; this does not yet establish complete official reach rules.
The [removal routine](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L7575)
removes the counterpart from an online session or its offline profile as well.
The [friend options](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L14985)
expose location sharing and notifications. Mute and trade-block preferences are
per-friend properties in the same implementation.

These public implementations support interoperability research, not a claim of
exact current official behavior. The local ID-based single-file format is our
persistence design, replacing name-based independent profile writes. Capacity,
invisibility, status timing, complete ignore behavior and original-client UI
fidelity still need verification. The native request and acceptance packets are now implemented; original-client
rendering and audible playback have not been tested.

## Tests

Six focused tests in `friendships.test.mjs` and `friendship-store.test.mjs` cover
bilateral add/remove, independent settings, alias isolation, invalid schema and
IDs, reload, failed writes, retry and unchanged corrupt files. The full unit
suite passes 931 tests. Three request-controller tests verify consent, connection/
world expiry, initial reach, directional sound suppression and save-before-feedback.
`--friend-requests-only` verifies the actual native Wrench flow, travel invalidation,
restart, unchanged player assets, sound recipient scope, failed saves and corrupt
startup state. Existing `--local-identities-only` also passes. All are headless.
