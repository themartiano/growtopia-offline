# Trading implementation evidence

Playable player-to-player trading is not implemented. It remains a common gameplay
priority. The native window, exchange state machine and durable two-player
transfer must be completed together before exposing Trade in the Wrench menu.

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

## Required implementation and checks

`src/trade-exchange.mjs` now stages conserved ordinary-item swaps and gifts,
including whole PETFISH weight transfers, from both current inventories. It
subtracts both offers before capacity checks, returns no partial result on
failure, and updates equipment from the final inventories. Protected,
untradeable, unknown and ownership-transfer items are rejected; World/Guild
Keys still require their separate ownership transaction. This planner is not
yet connected to server messages or persistence and does not establish native
trade playability or official timing.

Eight unit tests cover these cases, malformed inputs, full backpacks, stack
overflow and 500 generated conservation checks. No native negotiation flow has
been exercised yet.

`LocalSandboxStore.saveWorldAndPlayersState` now writes both participant
after-images and the world through schema 4 of the existing shared journal.
It preserves each participant's saved fields unless explicitly replaced.
The existing startup recovery validates both payloads before any write and
finishes them before admitting players. Both old and new transaction methods
refuse another journal while recovery is pending; legacy schemas 1-3 remain
supported. Runtime trade integration must stop processing the affected sessions
after a commit error until recovery; it must not overwrite a partially committed
player with an old in-memory inventory.

Five persistence tests inject failures at journal, world, first-player and
second-player writes, check idempotent retry and reject malformed journals
before any recovery write. `--trade-recovery-only` verifies actual server startup
refuses readiness when the second profile is unwritable, then checks both
native inventories and unchanged profile/gems/settings through two restarts.
The full unit suite passes 902 tests. The preceding full native baseline passed
115 groups at `00bff02`; the new recovery group has focused native verification.

1. Bind invitations, offers and confirmations to both current connections and
   the same world. Cancel on travel, disconnect or superseding trade. Reject
   self-trade, unrelated partners and stale replies.
2. Recheck owned quantities, tradeability and supported special-item rules.
   Any offer change invalidates both acceptances and final confirmations.
3. Plan both inventories without mutating either; check stack and backpack
   capacity after the complete exchange. Revalidate before committing.
4. Use the new two-player journal for the final exchange. Two independent player
   saves can lose or duplicate items after interruption. The implemented schema
   4 recovery completes before admission and rejects malformed journals; connect
   this to the final bilateral confirmation and runtime failure handling.
5. Publish inventory and trade completion only after durable success. Preserve
   unrelated profile, gems, controls and effects; update equipment if a final
   owned copy leaves the backpack under the established equipment rules.
6. Add real two-client ENet tests for invitations, offer edits, both acceptance
   stages, gifts, cancellation, capacity failures, forged/replayed replies,
   inventory changes during negotiation, disconnect, restart and failed writes.

Original-client GUI and sound verification remain paused by user request.
