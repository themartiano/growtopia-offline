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
separate. Checkpoints removed by the reset are cleared on re-entry. The
initiator's checkpoint change uses the existing world/player transaction;
other players reconcile their saved checkpoint against the committed world.

## Verification

- The store test verifies a reset preserves the object held by connected peers.
- An injected world-file write failure preserves the live object, saved world
  and recoverable backup.
- Native `--shared-reset-only` checks two occupants, unissued/stale/replayed
  confirmation rejection, complete world reloads, preserved inventory/gems/profile
  state, checkpoint cleanup and backup contents. The second player then places
  a block; the save retains fresh terrain instead of resurrecting the old world.

This is a sandbox command, not a claim about an official gameplay command.
Tests run headlessly; original-client rendering and audio remain unverified.
