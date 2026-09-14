# Removing equipped clothing

Native inventory Drop and Trash can remove equipped clothing. If copies remain
in the backpack, the slot stays equipped. Removing the final copy clears only
the slots referencing that item. Fist and Wrench remain protected, untradeable
items cannot be dropped, and trashing untradeable items still requires the
second confirmation. The quantity dialogs explain the last-copy consequence.

The primary reference is
[GTopia GamePlayer::ModifyInventoryItem](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp#L1042):
after removal, it checks whether the count reached zero and whether the item
is worn before toggling it off. Both native Drop and Trash call this helper.
This replaces the offline server's earlier blanket equipped-item protection.

Staging copies the inventory and clothing without touching live state. Failed
quantity, item, placement, object-capacity or UID checks leave both intact.
A full merge can remove the last equipped copy without allocating a new object
ID. Drop commits the inventory, clothing, world objects and UID counter through
the existing journal; Trash atomically replaces the player file. The server
publishes the new inventory and, when a slot changed, appearance and character
powers only after the save succeeds. Remaining clothing and timed effects are
resolved normally. Collecting the object later restores inventory without
automatically equipping it.

An untradeable warning does not mutate equipment. Final confirmation rechecks
the current inventory and current clothing; cancellation and replay do not
remove an item or clear a slot. Saved wardrobe presets are not rewritten.

Tests cover retained/cleared equipment and powers, rejected drops, merged
objects, all journal write boundaries, failed Trash writes, native packet
updates, restart and later collection. The original game GUI and audio are
not launched by these tests, so rendered clothing transitions and sound
playback remain unverified.

Storage deposits now reuse the same last-copy clothing helper. Their journal
commits clothing, inventory and box contents together; partial deposits retain
powers, and final deposits remove them after the save. The transfer dialog
explains this consequence. Withdrawals do not automatically equip the returned
item. See [storage transfers](storage-transfers.md) for storage-specific rules
and evidence.
