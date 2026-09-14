# Storage transfers

The pinned item catalogue descriptions require World Lock ownership for
Untrade-a-Box (4516), Storage Box Xtreme levels 1–3 (6286/6288/6290), and Dynasty
Vase (10584). Xtreme boxes and Dynasty Vase explicitly exclude untradeable
items; Untrade-a-Box explicitly supports them. The server checks ownership both
when opening storage and when submitting a transfer. Only deposits apply the
untradeable restriction, so previously saved contents remain recoverable.
The ordinary Fist/Wrench and equipped-item protections remain in place.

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
and restart persistence. Neither test path launches the game GUI or audio.

This does not establish complete storage parity. Contents still use the local
sidecar and the proven empty native tile record. Actual level-dependent
capacities, upgrades, nonempty native records, fish weight rules, equipped
storage removal, and the Untrade-a-Box restriction on World Lock destruction
or trading remain unresolved. The current shared 20-stack/200-per-stack limits
are local limits, not verified native capacities. Rendered UI and audio
playback remain unverified.
