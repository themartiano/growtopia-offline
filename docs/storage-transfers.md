# Storage transfers

The pinned item catalogue descriptions require World Lock ownership for
Untrade-a-Box (4516), Storage Box Xtreme levels 1–3 (6286/6288/6290), and Dynasty
Vase (10584). Xtreme boxes and Dynasty Vase explicitly exclude untradeable
items; Untrade-a-Box explicitly supports them. The server checks ownership both
when opening storage and when submitting a transfer. Only deposits apply the
untradeable restriction, so previously saved contents remain recoverable.
The ordinary Fist/Wrench and equipped-item protections remain in place.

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

The storage dialog states these rules and refreshes its counts after a
successful transfer. Closing does not transfer anything. Quantity submission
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
the final box is gone. Neither test path launches the game GUI or audio.

This does not establish complete storage parity. Contents still use the local
sidecar and the proven empty native tile record. Actual level-dependent
capacities, upgrades, nonempty native records, fish weight rules, equipped
storage removal, and world trading remain unresolved. Unsupported Guild Lock
records are outside the current world-lock implementation. The current shared
20-stack/200-per-stack limits are local limits, not verified native capacities. Rendered UI and audio
playback remain unverified.
