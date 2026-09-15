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

This foundation is not yet called by the server. Friends are **not yet playable**.
Pending: reciprocal Wrench requests, consent/context invalidation, startup
validation, native friends list and options, bilateral removal UI, online status,
location sharing, notifications, mute enforcement, trade blocking and sounds.
Never call the planner's `add` operation without completed bilateral consent.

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
fidelity still need verification. No runtime request or sound is emitted yet.

## Tests

Six focused tests in `friendships.test.mjs` and `friendship-store.test.mjs` cover
bilateral add/remove, independent settings, alias isolation, invalid schema and
IDs, reload, failed writes, retry and unchanged corrupt files. The full unit
suite passes 928 tests. All are headless.
