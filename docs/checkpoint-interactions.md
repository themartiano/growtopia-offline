# Checkpoint contact, breaking and respawn

All 27 pinned type-27 checkpoints now use ordinary Fist breaking instead of
setting respawn and returning before damage. Most have 42 durability units:
seven normal hits or six with a Pickaxe. Fairy Bread Block (13040) has 30:
five normal hits or four with a Pickaxe. All use a four-second Restore interval.
The shared break path enforces world/area lock access and Builder restrictions,
respects Fire Hose and instant-break settings, and stages ordinary loot without
creating extra inventory copies. Existing ordinary loot probabilities remain
local approximations; this change does not establish their online rates.

The client's type-7 activation request selects the checkpoint. Activation is
public, including in privately locked worlds, while breaking remains subject to
building access. Coordinates and the player's last known position must be valid.
A truncated tile-origin distance above five tiles is rejected, matching the
pinned reference's generic tile-activation bound. This is a coarse admission
check, not a replacement for movement validation or proof of physical contact.

Activation builds a world copy and journals it with the new player respawn
before publishing either. It preserves inventory and gem balances. Selecting
another checkpoint clears the prior ON flag; repeated activation acknowledges
the same position. The server sends `SetRespawnPos` with the world-width-based
tile index. The original client owns the item-specific activation sound, so the redundant
server `switch.wav` cue has been removed.

Destroying the player's saved checkpoint clears that respawn in the same
world/player transaction as the tile and reward objects. The client receives
`SetRespawnPos(-1)` only after the save, clearing its checkpoint selection;
subsequent respawn resolves the Main Door/default position on the server. Destroying another
checkpoint preserves the selected one. Rejected damage or failed reward
admission preserves both the checkpoint and its respawn. Existing lazy stale
respawn resolution remains available for edits made through creative commands.

## Evidence and limits

The private catalogue supplies checkpoint types, durability, Restore and item
flags. Its ordinary Checkpoint description specifies activation by touching.
The pinned [GTPS3 type-7 handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/Source.cpp#L5215)
selects checkpoint coordinates and sends `SetRespawnPos`, without a lock-access
requirement or a server switch sound. The pinned
[GTopia activation handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileActivateRequest.cpp#L15)
limits general tile activation to five tiles. That handler does not itself
implement checkpoints; the two sources support separate parts of this behavior.

Read-only inspection of the installed 5.55 arm64 executable (SHA-256
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`)
identifies the `SetRespawnPos` registration at `0x1009aa1f8` and its callback
at `0x1009ada1c`. The callback compares the previous index, clears the old
checkpoint's 0x40 flag, sets that flag on the new tile, and calls the positioned
sound path with the selected item's string at offset 0x120. The sound path at
`0x1007fac94` applies distance attenuation and `sfx_vol`. Repeating the same
index exits before that sound. Index -1 bypasses the new-tile path and remains
the no-checkpoint sentinel; sending a Main Door index would incorrectly mark
that tile ON. This establishes the protocol path, not audible playback.
The pinned catalogue's extra-file field names `audio/teleport.wav` for 25 of
27 checkpoints, and the installed file exists. Lightning Umbrella (12722) has
an empty field; Fairy Bread (13040) instead names `game/bg_cir_layer5.rttex`.
Those exceptions and exact catalogue-version matching still require client
comparison; no universal server sound is substituted.

Each local profile stores its own checkpoint. Removing or replacing a checkpoint
now clears matching selections for connected, traveling and disconnected
profiles. Players currently in that world receive `SetRespawnPos(-1)`; a player
visiting another world gets no unrelated checkpoint packet. Unrelated selections
and player assets remain unchanged. Creative clearing uses the same removal
path, and Undo or replacement does not silently select the restored checkpoint.

The breaker retains the existing atomic world/player removal transaction.
Other profiles are updated after the durable world change, using sequential
player saves. Those additional writes are not a single atomic multi-profile
transaction. Re-entry reconciles a missing checkpoint after interruption;
startup now also reconciles every registered profile before admitting players,
after recovering any pending world/player journal. It clears selections whose
committed world or checkpoint is absent. A failed profile write keeps the server
unready; retry resumes the remaining cleanup. This prevents rebuilding after a
restart from reviving selections left by interrupted removal/reset cleanup.
The writes remain sequential rather than one atomic multi-profile transaction.

World ON flags remain shared. Multiple-player checkpoint presentation,
original-client touch timing and exact animation/audio remain unverified.
Special checkpoint variants may have further
effects beyond the shared respawn behavior. No GUI or audio engine was launched
for these tests.

## Verification

`npm test` exercises all 27 activation plans, Fist/Pickaxe durability, exact
Restore boundaries, reach validation, selection and removal decisions. Fault
injection at journal, world and player writes verifies activation/removal and
respawn recover together without changing inventory or gems.

`npm run test:integration -- --checkpoints-only` drives all 27 checkpoints through
actual type-7 selection and normal/Pickaxe destruction. It checks lock, area and
Builder roles, public contact, manual and hazard respawn, inactive removal,
restart, Restore, Fire Hose, instant break, distant activation and exhausted
object-ID rejection. The full headless suite includes these checks.

`--shared-checkpoints-only` covers removal by another player, a connected player
visiting another world, an offline profile, unrelated-checkpoint removal,
replacement, creative clear/Undo and restart. It checks preserved player assets,
cleared selections and fallback to the Main Door without manually re-equipping
or reconnecting the affected in-world player.

`--checkpoint-recovery-only` verifies the startup gate with an injected profile
write failure, successful retry, rebuilding and offline login. Three unit tests
cover partial recovery, journal ordering, valid selections, missing worlds and
idempotence. All 889 unit tests pass. Recovery does not create missing worlds
or profiles and leaves valid checkpoint selections unchanged.
