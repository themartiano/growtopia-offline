# Shared creative world reset

`/resetworld` remains an explicit local creative command. It opens a confirmation
bound to the current world. Cancel, travel, disconnect or a successful reset
invalidates that context, preventing a delayed or repeated response from
resetting another world or erasing a later build.

The store writes the existing `.pre-reset.json` backup, commits the fresh world,
and then updates the shared world object in place. Previously it replaced the
cache entry while connected players retained an older object. A later save from
one of those players could overwrite the reset with old terrain.

After success, the server clears shared damage and published tile snapshots,
invalidates old player interaction contexts, and reloads every occupant into
the fresh world. Player inventories, gems, profile data and clothing remain
separate. After committing the reset, the shared checkpoint cleanup clears
matching selections for connected and offline profiles, even if a player is
currently visiting another world. Selections belonging to other worlds remain
unchanged. A new checkpoint placed at the old coordinates does not restore an
offline player's previous selection.

The initiator's checkpoint change uses the existing world/player transaction;
other profiles use subsequent saves. Startup now recovers incomplete cleanup
before admitting players, as described in [checkpoint coverage](checkpoint-interactions.md).
These writes are still sequential rather than one atomic transaction.

## Verification

- The store test verifies a reset preserves the object held by connected peers.
- An injected world-file write failure preserves the live object, saved world
  and recoverable backup.
- Native `--shared-reset-only` checks two occupants, unissued/stale/replayed
  confirmation rejection, complete world reloads, preserved inventory/gems/profile
  state, checkpoint cleanup and backup contents. The second player then places
  a block; the save retains fresh terrain instead of resurrecting the old world.
- The extended native fixture starts with verified valid checkpoint selections,
  resets while one profile is offline, places a replacement checkpoint and
  restarts. The offline profile keeps a cleared selection, its assets remain
  intact, and another profile's selection in a different world is untouched.

The reset extension passed both `--shared-reset-only` and
`--shared-checkpoints-only`. With startup recovery added, all 889 unit tests,
`--checkpoint-recovery-only` and the reset regression pass.

This is a sandbox command, not a claim about an official gameplay command.
Tests run headlessly; original-client rendering and audio remain unverified.
