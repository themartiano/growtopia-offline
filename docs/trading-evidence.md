# Trading implementation evidence

Ordinary item trading uses Wrench → Trade or `/trade <local profile handle>`,
followed by the native offer window, quantity dialog and final confirmation.
Both players must request each other, using either entry point. Inventory activation then offers an item instead of wearing,
consuming or converting it. Either player can cancel. World/Guild Key ownership
transfers remain unimplemented. Native transfer effects and sound cues now publish
after durable success; exact rendered presentation and audible fidelity remain
unverified.

## Trade command

The pinned [GTPS3 command handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L9122)
resolves same-world players, rejects self-trading and busy targets, and starts
the same native negotiation UI. It accepts case-insensitive names and a
three-character prefix fallback. Local commands address profile handles,
independent of editable display names. Exact matches take priority; prefixes
must uniquely identify a connected player in the same world. The reference can
select the first matching prefix, so unique resolution is an explicit local
choice to prevent connection order from choosing the wrong partner.

The command delegates to the existing controller: no separate exchange logic,
automatic reciprocal acceptance or bypass of final confirmation is introduced.
Missing, ambiguous, other-world and lobby targets do not create trade sessions.
Per-friend trade blocking now rejects incoming requests through the shared
controller, covering Wrench and `/trade`; see [friendships](friendships.md).

## Installed client protocol

Read-only ARM64 inspection of the installed macOS v5.55 executable establishes
the following contract. No client was launched and no audio was played.
Executable SHA-256:
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.

| Callback | Arguments after the callback name | Handler address |
| --- | --- | --- |
| `OnStartTrade` | Partner name string, partner net ID integer | `0x1007f5a20` |
| `OnForceTradeEnd` | No arguments read | `0x1007f5aec` |
| `OnTradeStatus` | Offer owner's net ID integer, local heading string, partner heading string, status string | `0x1007f5afc` |

These callbacks are registered at `0x1007eedac`, `0x1007eee3c` and
`0x1007eeecc`. Status dispatch calls `0x10096eec4`, which compares the supplied
net ID with the local avatar and current trade partner. The first heading is
used for the local offer, the second for the partner's offer. An absent trade
window ignores status data. An unrelated avatar ID takes the error path.

The status parser at `0x10096f120` first clears four offer slots, then processes
newline-separated fields. Its compiled comparisons recognize:

- `add_slot|itemID|count`: fills the next slot, with no explicit slot index.
- `locked|0` or `locked|1`.
- `accepted|0` or `accepted|1`.
- `reset_locks`: presence triggers the reset flag; the parser does not inspect
  its value. Omit the field when no reset is intended.

The four-slot clearing loop ends at `0x10096f180`; the `add_slot` comparison is
at `0x10096f244` through `0x10096f254`, followed by the two numeric conversions.
Never send more than four slot entries. The reset comparison and flag write
are at `0x10096f344` through `0x10096f390`.

The outbound action string references are:

| Address | Text prefix |
| --- | --- |
| `0x10096cba0` | `action\|trade_cancel\n` |
| `0x10096ccc8` | `action\|trade_accept\nstatus\|` |
| `0x10096cfa0` | `action\|trade_lock\nstatus\|` |
| `0x10096ebfc` | `action\|trade_started\nnetid\|` |
| `0x10096f4ac` | `action\|rem_trade\nitemID\|` |
| `0x10096f538` | `action\|mod_trade\nitemID\|` |

In particular, the start acknowledgement uses lowercase `netid`. These static
checks establish packet structure, not the complete official acceptance timing,
all item restrictions, visible layout or audible feedback.

## Public implementation limits

The pinned [GTopia trade manager](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/PlayerTrade.cpp)
is incomplete: successful bilateral acceptance has no inventory transfer, and
its offer serializer uses `slot|index|itemID|count`, unlike the installed
client's `add_slot` parser. Its
[message handlers](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GameMessage/GameMessage_Trade.cpp)
invoke several actions on failed numeric conversion and leave trade start
unfinished. Do not copy these as verified behavior.

The pinned [GTPS3 offer builder](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L7652)
uses `add_slot`, agreeing with the native parser. Its
[confirmation handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L13866)
requires both participants' final acceptance and rechecks capacity, but its
sequential inventory operations are not evidence of crash-safe persistence.
World/Guild Keys also transfer ownership and cannot be handled as ordinary
stack transfers.

## Transfer feedback contract

The installed client's subtype-19 decoder at `0x1007fba30` reads mode from raw
byte 3, item fields from raw offsets 44/48, avatar IDs from raw offsets 4/8 and
delay from raw offset 20. These raw offsets exclude the four-byte message type.
For mode 3, `0x1007ff5a4` converts the first avatar ID through a float;
`0x1007f585c` routes both IDs to `0x10088ef40`. That routine resolves both avatars
and skips the effect if either has left. This is the avatar-to-avatar route,
separate from mode 5's world-position-to-avatar recovery effect.

The pinned [GTPS3 transfer sequence](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L13946)
uses recipient at packet+8, giver at +12, delay at +24 and the offered item ID
in both +48/+52 fields. It schedules one effect per stack in 450ms increments,
finishing the first participant's offers before the second's. It sends
`audio/change_clothes.wav` to each participant per effect, positioned on their
own avatar, and a separate `audio/keypad_hit.wav` at 1250ms on the second avatar.
Both files exist in the installed client. The fixed completion-click timing is
reference behavior, not proof of current official timing.

`src/trade-feedback.mjs` now encodes this sequence with bounds checks and per-player
feedback-sound suppression. Three unit tests check byte layout, direction,
stack sequencing, sound suppression and malformed inputs. Completed trades now
publish transfer effects to both participants and other same-world avatars.
Only participants receive the reference sound cues, each honoring their own
feedback setting. These packets follow durable inventory publication, and do not
repeat after replay, cancellation, failed saves or recovery. Native tests check
the actual byte fields, delay, recipient scope and sound suppression with four
headless clients. Rendered motion and audible playback remain unverified.

## Exchange and persistence

`src/player-trading.mjs` binds each negotiation to both current connections and
one world. Offers contain at most four item types. Quantity dialogs have their
own single-use tokens; offer changes reset both acceptances and rotate the
final confirmation token. The final dialog requires both players to confirm
and explicitly identifies a gift when nothing will be received. A two-second
review delay follows changes, based on the reference trade manager; exact
current official timing remains unverified.

`src/trade-exchange.mjs` stages conserved ordinary-item swaps and gifts,
including whole PETFISH weight transfers. It subtracts both offers before
capacity checks, returns no partial result on failure, and updates equipment
from the final inventories. Protected, untradeable, unknown and ownership-key
items are rejected. Received clothes are not automatically equipped.

Inventory changes reset offer acceptance. During final confirmation they cancel
the negotiation; final submission also independently compares both current
inventories with the negotiated versions. Travel and disconnect cancel both
sides. Forged, replayed and stale quantity/confirmation tokens cannot transfer
items. Pending recipients retain ordinary inventory activation until they join.

`LocalSandboxStore.saveWorldAndPlayersState` writes both participant after-images
and the world through schema 4 of the shared journal. Other saved profile fields
remain intact. The server publishes both inventories only after durable success.
A commit failure terminates the server immediately, preventing stale session
saves from overwriting a partial transfer. Startup validates both payloads before
any recovery write and completes them before admitting players. Both transaction
methods refuse another journal while recovery is pending; legacy schemas 1-3
remain supported. Restart the local server after resolving a write failure.

## Verification and remaining work

- The full unit suite passes 922 tests. Eight exchange tests include 500 generated
  conservation checks; eight controller tests cover bilateral consent, stale
  tokens, inventory changes, capacity, four slots and fatal persistence errors.
- Five persistence tests inject failures at journal, world, first-player and
  second-player writes and reject malformed journals before any recovery write.
- Two command resolver tests cover exact/prefix selection, ambiguous and short
  prefixes, self-trading, malformed names, lobby and unlogged sessions.
- `--player-trading-only` exercises actual native Wrench/activation/quantity/
  status/confirmation packets, a completed swap, last-copy unequipping, gift
  confirmation, forged/replayed replies, removal, cancellation, inventory changes,
  travel, disconnect/reconnect, restart and a failed final save with recovery.
  The completed swap now begins through `/trade` in both directions, covering
  mixed-case exact handles and unique prefixes. Invalid, self, ambiguous,
  other-world and busy-target commands cannot open a new trade.
  It also keeps a third player connected while both traders disconnect after
  only one final confirmation. Both inventories remain unchanged, old tokens
  fail after reconnection, and a fresh trade can start on the same server.
- `--trade-recovery-only` separately checks startup readiness failure, both native
  inventories and preserved profile/gems/settings through two restarts.
- Existing `--local-identities-only` still passes its avatar, movement, shared
  building, inventory, Wrench, equipment and persistence checks.
- The full native baseline passed all 118 groups at `fa4364f`, including trading
  and two-player recovery, transfer-feedback scope/suppression, `/trade` command
  initiation, private messaging and `/who`.

World/Guild Keys require ownership transfer, not ordinary stack exchange, and
remain rejected. Trade history and broader request preferences still need
implementation; per-friend blocking is available. Exact original wording and acceptance/transfer timing need
verification. Native animation and sound instructions follow the pinned
reference. Packet and persistence checks do not certify original-client rendering
or audible playback. GUI and sound testing remain paused by user request.

## Earned XP preservation

The native trading fixtures now start both players with distinct nonzero XP:
levels 20/21 with balances 499/500 for the interactive flow, and levels 30/31
with balances 17/18 for startup recovery. A successful item exchange preserves
both profiles and XP balances. Forged confirmations, cancellation and disconnect
continue to compare the complete saved states.

After an actual second-player write failure, native login and `/status` show the
same respective XP balances. The separate interrupted-journal case verifies the
complete player after-images and native XP display through two restarts. No XP
is transferred, cleared or awarded by trading.

The four-group `--xp-fixture-transitions-only` sequence passes with these stronger
fixtures, as do all three XP persistence unit tests. The full regression frozen
at `4c56ff7` predates this coverage extension. Production trade behavior did not
need a change for these cases.
