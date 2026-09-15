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

## Friends menu and preferences

The native pause-menu Friends action now opens the local list. Its default view
shows online, unmuted friends; Show offline and muted too includes saved offline
identities. Entries use the reference's `add_friend_image_label_button` primitive
and online/offline icon coordinates. Handles come from the local identity
registry and are independent of editable display names. Friend detail pages show the target's current world only when that target has
Show location to friends enabled. Otherwise they show online status without
a world name; offline friends have no location. The world selector is `EXIT`.

Selecting a friend opens Mute/Unmute, Disable/Enable trading and Remove friend.
Each change requires a separate confirmation bound to the current connection,
friend and saved settings. Close/Back, forged tokens, replay and expired contexts
do not modify relationships. Removal updates both directions, including offline
friends, and notifies a connected counterpart after saving. Other friendships
and all player assets remain unchanged. Save failures terminate before publishing
success; prior settings survive retry/restart.

Mute suppresses incoming private messages and emotes from that friend, including
the private-message sound and reply-target update. The muted sender receives the
ordinary sent acknowledgement. Outgoing private messages to a muted friend reject
with an explanation. Unmuting restores delivery. Disable trading rejects new
incoming requests through both Wrench and `/trade`; it does not cancel a trade
already in progress. Preferences are directional and survive restart.

The friend detail page now offers Send message for connected, unmuted friends,
including those in other worlds. Its composer follows the reference's 80-code-point
input bound and uses the existing `/msg` delivery policy. A single-use token binds
the selected stable friend ID; submitted target IDs cannot redirect the message.
Close/Back, replay, sender travel, changed friendship settings and a friend going
offline prevent stale delivery. Message bodies are redacted from diagnostic logs.

Remaining: non-friend ignore behavior, and further
world-chat filtering evidence. Mute currently does not filter ordinary world chat.
Exact official layout, rendering and audible fidelity remain unverified.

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
suite passes 950 tests. Three request-controller tests verify consent, connection/
world expiry, initial reach, directional sound suppression and save-before-feedback.
`--friend-requests-only` verifies the actual native Wrench flow, travel invalidation,
restart, unchanged player assets, sound recipient scope, failed saves and corrupt
startup state. Existing `--local-identities-only` also passes. All are headless.

`--friend-menus-only` verifies the native list, offline identities, confirmation,
forged/replayed/canceled edits, incoming/outgoing mute, emote suppression,
Wrench and command trade blocking, restart, restoration after re-enabling,
failed menu saves and bilateral removal of an offline friend. Three menu tests
also check directional mutation, save ordering and failure feedback.

The pinned [mute confirmations](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L14254),
[private-message filtering](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L10130),
[emote filtering](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L9553)
and [trade-request filter](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L9122)
provide the implemented behavior. The local menu uses bound tokens instead of
trusting submitted names or mutable per-player selection indexes.

The pinned [friend-message composer](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L14249)
provides the Send message action, text input and 80-character limit. The local
composer uses its own bound dialog token and stable ID instead of trusting the
submitted friend name. `--friend-menus-only` additionally verifies cross-world
UTF-8 delivery, the 80-code-point bound, forged target rejection, cancellation,
replay, sender travel, target disconnect and log redaction. A fourth menu unit
test covers composer bounds and disabled offline/muted targets.

## Location sharing

Friends → Friend Options now exposes **Show location to friends**. The pinned
[Player defaults](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/Player.h#L84)
set it to true, and the [friend detail handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L7383)
checks the target's setting before including their world. Each newly opened
local detail page reads current presence and the target's saved option. Already
rendered text is not remotely recalled. This setting governs Friends-menu
location text; private-message world attribution still follows its separate
Signal Jammer rule. Message and management controls remain available.

Global per-user options live in the separately validated `data/friend-options.json`,
using the same atomic writer as friendship relationships. Missing records use the
reference default; reads do not create files. Changing one user's setting leaves
other users and relationships unchanged. The checkbox accepts only native 0/1
values, with token, cancellation and stale-setting checks. Startup validates this
file before publishing readiness; corrupt options are never silently reset.

Four model/store tests cover defaults, malformed state, directional isolation,
reload, write failure and retry. The expanded native Friends-menu test covers
visible/hidden/refreshed locations, cancellation, forged/replayed/invalid edits,
restart and corrupt-option startup rejection followed by successful recovery.
Notification options and automatic friend status alerts are covered below.

## Warp shortcut

A connected friend who is in a world and sharing their location now has a
**Warp to <world>** button. On click, the server rechecks the relationship,
current session, location-sharing preference and current world. A friend moving
after the menu opens changes the destination to their current shared world.
Hidden, offline, lobby and same-world targets produce no transfer; missing
friendships and forged/replayed tokens cannot travel. Arrival uses the existing
world-entry and checkpoint rules. The client cannot supply a destination name.

This follows the pinned [friend `goto` handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L14215),
which rechecks friendship, sharing, world presence and same-world state before
calling ordinary world entry. A fifth menu unit test covers current-world
selection and removed/hidden/lobby/same-world targets. Native tests check the
world-entry packets, moving targets, forged/replayed clicks and hiding location
after a visible menu was opened. No GUI or audio playback was used.


## Login and logout alerts

Friends → Friend Options now includes **Show friend notifications**, enabled by
reference default. Options schema 2 adds this boolean; schema 1 files retain
location sharing and acquire notifications enabled. Location-only requests
preserve the current notification setting. The existing token, stale-setting,
cancel, atomic save and startup validation rules apply to both preferences.

The server sends one friend login alert on first `enter_game`, with first
successful world entry as a fallback for protocol clients that skip that action.
Disconnect sends one logout alert. Repeated entry, travel and returning to the
world picker do not create status changes. Recipients must be entered, connected
local friends. Notification opt-out suppresses text and sound; feedback-sound
opt-out suppresses only sound. Per-friend message mute is independent. A fresh
native connection-state check prevents sending to peers already disconnected
while their disconnect events are still queued.

This follows the pinned [login handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/Source.cpp#L4136)
and [logout handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L2724),
using `audio/friend_logon.wav` and `audio/friend_logoff.wav`. The local alerts use
canonical handles without world locations. Hidden moderator/radio presence is not implemented. Unlike the reference login loop, the
local recipient must have entered the game, matching the logout lifecycle.

Three controller tests cover connection lifecycle, recipient scope and both
preferences. `--friend-notifications-only` passes native packet checks for
login/logout, repeated entry, travel, nonfriend exclusion, mute independence,
notification checkbox persistence across restart, silent feedback and simultaneous
disconnects with a surviving friend. The full unit suite passes 950 tests. The
asset audit finds all 31 referenced sounds; no GUI or audio playback was used.
The complete native regression at `2a392a7` passes 123 groups, including all
friendship integration groups described here. Personal world navigation was added
after that full-run baseline and is tracked separately.


## Offline elapsed times

Offline friend rows now include `(12s)`, `(3m)`, `(2h)` or `(4d)` elapsed labels,
following [the reference list](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L7331).
Both directions start at friendship acceptance time. A friend's logout updates
only connected, entered observers, independently of notification and mute options.
The timestamp is an observation by that friend, not global account activity.
Travel and duplicate disconnects do not update it. Clock rollback clamps display
to zero elapsed seconds rather than producing a negative duration.

Friendship schema 2 stores two nullable Unix-second timestamps alongside the two
directional settings in the same atomic ledger. Legacy schema 1 migrates to
unknown timestamps; those rows retain the plain offline label until an observation
exists. No login history is invented. Removing the friendship removes its times;
accepting it again initializes fresh times. All observing friends are updated in
one write before logout feedback. A write failure stops the server without
publishing successful logout feedback or replacing the previous ledger.

Four new unit tests verify migration, strict timestamp validation, display-unit
boundaries, directional isolation, fresh acceptance, removal, reload and failed
writes. The expanded headless notification test verifies elapsed menu packets,
observation persistence across restart, notification-disabled observations and a
forced logout-save failure preserving the previous ledger. No GUI or audio was
used. Exact rendered layout and official live-server equivalence remain unverified.


## Selected-friend batch editing

Friends → Edit Friends lists online and offline relationships with checkboxes and
current mute/trade-block labels. Select friends, then choose **Mute / Unmute**,
**Block / Unblock Trade**, or **Remove** and confirm the displayed selection.
Mute and trade blocking toggle each selected friend's current value independently,
including mixed selections; they do not overwrite the other user's preferences.
Removal deletes both directions. Unselected relationships retain their settings
and observation timestamps.

The [reference editor](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L7642)
and [selection handlers](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L14299)
establish these controls and toggle semantics. Locally, checkboxes bind stable
user IDs from the issued menu, rather than mutable list indices. Confirmation
rechecks selected relationships and settings; empty, malformed, canceled, stale,
forged, replayed or travel-expired requests cannot change the graph. Each batch
uses one atomic write before refreshed menus or online removal alerts. Failed
writes terminate the server and preserve the previous complete ledger.

Three new unit tests cover mixed toggles, selection validation, unaffected users,
atomic writes, restart and menu confirmation guards. `--friend-batch-only` passes
native packet checks for online/offline selections, both toggles, cancel/forgery/
replay/travel, failed saves, bilateral removal and restart. Original-client
rendering and sound playback remain unverified; testing stayed headless.
