# Local private messages

`/msg <local handle> <message>` sends to one connected local player across worlds.
Handles are case-insensitive and independent of cosmetic display names. Exact
matches win; a prefix of at least five characters works only when unique.
`/msg <handle>` checks presence without delivering a message. `/r <message>`
replies to the last incoming sender by stable local user ID. Outgoing messages
do not change that target. Reply state lasts for the receiver's current session;
the sender can disconnect and reconnect without breaking an existing reply target.

Wrench another player and choose **Send Message** to open a native composer.
Its single-use token is bound to the player connection and world. Cancel, forged
or replayed submissions, and travel or disconnect do not send a message.
Messages preserve UTF-8 and pipes, remove control characters, and are bounded to
256 Unicode code points. They do not alter saved inventories or profiles.
Command and composer bodies are redacted from ordinary diagnostic logging.

The Friends menu also offers a bound **Send message** composer for connected
friends across worlds, using the reference's 80-code-point limit. It shares these
delivery, muting and sound rules; see [friendships](friendships.md).

An active Signal Jammer (226) masks the sender's world as `JAMMED!`. Its Fist
activation now uses the existing permission-checked mechanical damage/toggle
path, and active flags survive save/load sanitization. This is partial Jammer
support: the shared saved-world browser now excludes actively jammed worlds; exact
Jammer Wrench settings and richer discovery categories need further evidence.

Recipients receive the native console message and `audio/pay_time.wav` cue;
local Feedback sounds disabled suppresses the sound packet. Spectators receive
neither message nor sound. No audio was played during verification.

## Evidence and limits

The pinned [GTPS3 messaging handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L10067)
provides `/msg`, `/r`, the message console format, Signal Jammer location masking
and the `play_sfx` cue. This is interoperability evidence, not proof of exact
current official behavior. Its fallback can send to multiple prefix matches;
local routing deliberately requires a unique recipient. Stable local user IDs
also replace its name-based reply routing.

The pinned [Gurotopia Wrench menu](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/action/wrench.cpp)
provides the `sendpm` button. The composer uses established native dialog
primitives; exact official layout and original-client rendering are unverified.
Per-friend muting now suppresses private delivery and sounds, preserves reply
targets, and blocks sending to muted friends; see [friendships](friendships.md).
Non-friend ignore lists, Duct Tape restrictions, moderator invisibility and offline
message storage remain unimplemented. This feature addresses connected local
profiles only.

### Ignore evidence still incomplete

The same pinned [GTPS3 `/ignore` handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L8937)
only prints usage; it does not modify an ignore list. Its messaging code checks
muted friends and suppresses incoming delivery, but this does not establish the
complete non-friend ignore lifecycle, world-chat filtering or persistence rules.
The advertised Wrench button alone is insufficient evidence for those behaviors.

## Verification

- `node --test test/private-messages.test.mjs`: recipient resolution, Unicode,
  reply identity, presence queries, sound suppression, Jammer masking and log redaction.
- `npm run test:integration -- --private-messages-only`: real server and native
  ENet clients verify cross-world delivery, no spectator delivery, reply after
  reconnect, Jammer toggle/save/load, sound packets, composer cancellation,
  forged/replayed/expired dialogs and unchanged player saves.
- Existing `--world-chat-only`, `--local-identities-only` and
  `--mechanical-interactions-only` native regressions also pass; the latter
  punches all 132 supported toggles through destruction and verifies restart.
- `npm test`: 918 passing tests, including mechanical permissions and damage
  coverage for the newly supported Signal Jammer toggle.

All verification is headless. GUI rendering and audio playback remain unverified.


## Shared world discovery

The shared Offline Worlds selector now excludes saved worlds containing an active
Signal Jammer, including the default LAB entry. Filtering happens before the
100-entry bound. Each fresh menu uses current tile state, including saved worlds
that have no connected occupants. Turning off the last active jammer makes the
world discoverable again. Direct travel by an entered world name remains allowed.
Private-message masking and discovery use the same active-jammer predicate.

This implements the behavior described in the pinned
[Signal Jammer store description](https://github.com/zKaan/GTOSLatest/blob/d2108f6e6c60f69f6e02cf1ae4cff98b375352bf/Main.cpp#L6690):
activation hides the world and its population from discovery while entry by known
name remains possible. Applying that rule to the shared local saved-world list is
an interoperability interpretation; it does not establish official ranking rules.
The inspected GTPS3 active-world accumulator itself does not filter jammers, so it
is not evidence for this behavior. Personal owned/recent-world sections remain
separate unfinished navigation work; they should not inherit this shared-list
filter without evidence. Existing friend location sharing is unchanged.

Two new unit tests cover active versus inactive jammers, other jammer types,
multiple signal jammers, clearing the final jammer, default-world exclusion and
filter-before-limit behavior. `--world-discovery-only` verifies real native menu
packets, direct entry into a hidden world, live punch toggles and restart. The full
unit suite passes 952 tests. No original-client GUI or audio playback was used.
