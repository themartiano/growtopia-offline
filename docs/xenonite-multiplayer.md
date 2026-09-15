# Xenonite multiplayer behavior

The original multiplayer path sent crystal tile changes to nearby players but
recomputed powers only for the editor. A three-client native test reproduced
the failure: avatar 1 received forced double jump, while avatar 2 never did.
The visitor test then exposed a separate missing permission check: a visitor
could submit new settings for a locked crystal.

The fix recomputes every same-world avatar after publishing a changed Xenonite
tile. That shared path covers dialog edits, owned placement, destruction,
creative clearing and Undo. Each player keeps their own equipment, controls and
temporary effects; only the world policy changes. Players in other worlds are
excluded. Redundant editor-only recomputation is removed.

The dialog checks the governing lock at open and again at submission. Owner and
listed access can edit; public building alone cannot. Area locks take precedence
over World Locks. Visitors see read-only power settings. Only explicit Update
submits a change; Cancel, Close and malformed submissions preserve settings.
Successful changes announce “The Xenonite Crystal has shifted...” to the world.

## Evidence

The pinned GTopia
[dialog handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/Dialog/XenoniteDialog.cpp)
uses `PlayerHasAccessOnTile` at open and submission, shows visitors power status,
and calls `ToggleXenoniteCrystal(true)` after announcing a change. The
[world routine](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/World/World.cpp#L1666)
updates every player in that world. Its access helper resolves the covering lock
and requires owner/listed access, excluding the public tile flag.

The existing local force/block values and wearable resolver are retained.
This change addresses propagation and editing permissions; it does not prove
exact official physics, force/block conflict precedence, rendered dialogs or
audio fidelity. No GUI or audio playback was used.

## Regression coverage

`--world-powers-only` in the native integration runner checks two players in the
affected world and one elsewhere: force/clear double jump, speed and punch
knockback; equipped Fairy Wings under a block; read-only visitor views; rejected
visitor and cancelled owner edits; clear/Undo, normal destruction, replacement,
and restoration after restart. Equipment ownership is preserved. Three unit
cases additionally cover direct/public/area access, revoked access at submit,
invalid fields and unchanged state on cancellation.

Final project checks pass: `npm test` (885 tests), native
`--world-powers-only`, and the existing `--shared-damage-only` regression.

The preceding checkpoint `4675c57` passed all 111 native regression groups.
That full run predates this fix and did not contain the new Xenonite test.
The full runner now also includes `runWorldPowerChecks`; focused verification
and unit results for this fix are recorded in the playable checkpoint.
