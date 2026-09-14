# Storage transfers

The pinned item catalogue descriptions require World Lock ownership for
Untrade-a-Box (4516), Storage Box Xtreme levels 1–3 (6286/6288/6290), and Dynasty
Vase (10584). Xtreme boxes and Dynasty Vase explicitly exclude untradeable
items; Untrade-a-Box explicitly supports them. The server checks ownership both
when opening storage and when submitting a transfer. Only deposits apply the
untradeable restriction, so previously saved contents remain recoverable.
Fist and Wrench remain protected. Worn items can be deposited: partial-stack
deposits retain the outfit, and depositing the final copy clears only slots
referencing that item. Withdrawals restore backpack items without equipping
them. The storage dialog explains this before submission.

Storage deposits use the same last-copy equipment rule as native Drop/Trash.
The historical GTPS3 reference at commit
`ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e` has its storage `do_add` handler in
`Source.cpp` call `modify_inventory`; that helper in `World.h` unequips clothing
when the count reaches zero. This agrees with the general removal rule in
[GTopia GamePlayer::ModifyInventoryItem](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp#L1042).
These are public server references, not a rendered official-client test.
Inventory, clothing and storage contents commit together before appearance and
character-power packets are sent. Rejected, cancelled or interrupted transfers
do not change live equipment. Storage feedback identifies the deposit rather
than reporting a Phone Booth swap; no new storage sound is inferred.

The Untrade-a-Box description also prohibits destroying the World Lock while
any Untrade-a-Box is in the world. Every supported world-lock variant now
honors this rule, even for an empty box. It applies to Fist breaking, direct
foreground replacement, rectangle fills/clears, and undo. Area locks are not
subject to this rule. Background edits remain allowed. Removing the final
empty Untrade-a-Box releases the World Lock; a nonempty box must first be
emptied. A denied break leaves both the tile and reward objects unchanged.

Creative replacement cannot erase nonempty or malformed storage, including
replacing a box with another copy of the same item. Undo validates all target
tiles before changing any. It cannot overwrite later deposits or restore
contents already withdrawn into the backpack. Undoing an unrelated background
edit remains allowed when the contents match. An undo that removes an empty
box and its lock together is allowed if no Untrade-a-Box remains afterward.

The storage menu states these rules, offers the native backpack item picker,
and shows a clickable icon/count for every stored stack. Item selection opens
a separate quantity dialog and does not transfer anything. Cancel is a no-op.
The server binds confirmation to the selected item; withdrawal also binds the
exact stack index and the displayed contents snapshot. Changed contents,
changed boxes, and repeated quantity confirmations require a fresh selection.
Forged item/index fields cannot redirect a confirmed transfer. The menu
refreshes its counts after a successful transfer. Quantity submission
revalidates the current backpack, stored amount, legal inventory stack size,
and available distinct-item slots. Rejected submissions consume the dialog
context; they cannot be replayed as a later transfer without reopening it.

All generic interactive dialog edits now run against copied world, inventory,
and clothing state. World-and-player edits use the existing recoverable journal;
world-only and player-only edits use their atomic file saves. Live state is
published after saving succeeds. The world store preserves the shared world
identity used by other local sessions. This also prevents a failed Phone Booth
save from changing the live outfit or booth contents early.

Tests inject failures at journal, world, and player writes for both deposit and
withdrawal. They assert unchanged live state, conservation after recovery,
preservation of gems and firefighting progress, and idempotent recovery. The
native ENet test exercises ownership rejection, untradeable rejection and
Untrade-a-Box acceptance, dialog refresh, stale quantities, expired contexts,
and restart persistence. Further tests cover all supported world-lock variants,
multiple boxes, area locks, replacement/clear/fill bypasses, and stale undo
contents. Native ENet checks exercise lock protection before and after restart,
rejected storage replacement and stale undo, and successful lock removal after
the final box is gone. Equipped deposits are tested for partial/final removal,
untradeable rejection and Untrade-a-Box acceptance, power changes, every journal
write boundary, restart, and unequipped withdrawal. Neither test path launches
the game GUI or audio.

This does not establish complete storage parity. Contents still use the local
sidecar and the proven empty native tile record. Chemical Combiner upgrades,
nonempty native tile records, storage transfer animations/sounds, and world
trading remain unresolved. The item picker and stack dialogs are protocol-tested
but still await rendered official-client verification. Unsupported Guild Lock
records are outside the current world-lock implementation. Rendered UI and
audio playback remain unverified.

## Capacities and eligibility

Xtreme levels 1/2/3 hold 20/40/90 stacks; Untrade-a-Box and Dynasty Vase hold
20. Each stored stack holds up to 200, and multiple stacks may have the same
item ID. A deposit joins the first matching stack that fits the complete
amount; otherwise it starts a new stack if a slot is available. Thus even a
full box can accept items into a partial stack. Clicking a stored stack chooses
that exact entry, including repeated item IDs and distinct legacy fish weights.
The old direct item-ID packet path remains compatible for headless/legacy
callers and selects the first matching stack large enough for the request;
it is no longer presented as the player-facing UI.

Normalization preserves stack order, repeated IDs and partial counts. Its
90-stack persistence ceiling is distinct from each box's deposit capacity:
older oversized saves remain withdrawable instead of being truncated to the
smaller box's current limit. Expanded contents survive the world/player journal
and reload without collapsing repeated item IDs into one stack.

The capacity values are corroborated by the historical GTPS3 `Base.h` assignments
for levels 1–3 and Untrade-a-Box and these item references (checked 2026-09-14):

- [Xtreme Level 1](https://growtopia.fandom.com/wiki/Storage_Box_Xtreme_-_Level_1): 20 stacks.
- [Xtreme Level 2](https://growtopiawiki.com/w/Storage_Box_Xtreme_-_Level_2): 40 stacks.
- [Xtreme Level 3](https://growtopiawiki.com/w/Storage_Box_Xtreme_-_Level_3): 90 stacks.
- [Untrade-a-Box](https://growtopiawiki.com/w/Untrade-a-Box): 20 stacks of untradeable items.
- [Dynasty Vase](https://growtopia.fandom.com/wiki/Dynasty_Vase): 20 stacks.

The historical `Source.cpp` storage deposit handler corroborates the restriction
on tradeable Untrade-a-Box deposits and rejects live fish. New deposits follow
these eligibility rules; existing contents are preserved. Legacy fish can only
be withdrawn as one whole weight, and an existing fish of that species in the
backpack prevents withdrawal so weights cannot be merged. These fish rules use
the historical server and the already-audited PETFISH weight representation;
actual rendered official-client storage behavior is still unverified.

Tests exercise every capacity, a full box's partial-stack refill, overflow
rejection, repeated-stack normalization/restart, older oversized saves, legacy
tradeable withdrawals, fish rejection and whole-weight recovery. Native ENet
checks fill the final slot in all three Xtreme levels, reject overflow, refill
partial stacks, release slots through withdrawal and confirm exact saved
counts after restart.

The picker/icon/quantity sequence follows the historical GTPS3 `Source.cpp`
storage selection handlers and `World.h::load_storagebox`, using
`add_item_picker` and `add_button_with_icon`. Dedicated local quantity-dialog
context adds stale-selection and replay checks. Tests cover actual picker and
stack-selection responses, selected-stack mutation, cancellation, forged
fields, opening another box, and exact legacy-fish weight recovery. The shared
world/player journal remains the final transfer step.
