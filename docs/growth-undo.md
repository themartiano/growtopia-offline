# Growth state and construction undo

Construction undo previously restored an old provider timestamp after harvest,
allowing another reward immediately. The same whole-tile snapshot could revive
a harvested tree or discard growth bought with a consumed spray.

Undo now keeps the complete live growth record when the same seed or provider
still occupies the tile. Background changes can therefore be reversed without
rewinding provider cooldowns, spray advances, fruit counts, seed-drop decisions
or splicing flags. Dropped rewards and backpack contents remain unchanged.

If the foreground changes, undo checks the growth state recorded immediately
after the creative edit. A subsequent harvest, break, replacement or growth
transaction that makes the restore incompatible rejects the entire operation.
No earlier tile in a mixed rectangle, weather, inventory or dropped object is
partially restored. The user receives a specific explanation, and the one-level
undo is consumed as with other rejected stale snapshots.

An explicit `/clear` does not award normal breaking/harvest loot. Its recorded
post-edit state is empty, so `/undo` can restore the original unharvested seed
or provider and its original timestamp. Untouched creative plantings can also
be undone. This distinguishes undoing a construction edit from replaying a
later gameplay transaction.

The sparse post-edit growth records belong only to the session's undo snapshot.
They are not new world-save fields or client packet fields. Older callers that
provide only a before-image still preserve a surviving tile's live growth and
reject incompatible growth restoration.

## Verification

`test/growth-undo.test.mjs` reproduces the original double-harvest sequence for
all eight implemented item providers, checks harvested-tree resurrection and
all-or-nothing mixed-rectangle rejection, preserves an owned Fertilizer debit
and spliced-tree metadata, and checks explicit creative clear/plant undo.

`npm run test:integration -- --growth-undo-only` runs `/fill`, `/clear`, `/undo`,
provider/tree punches and an owned growth spray through native ENet. It checks
one-use undo behavior and persists/reloads the resulting world and player.
These checks also run in the full integration suite. No GUI or audio engine is
started.

This guard covers ordinary seed and provider growth records. Forge fuel and
stored inventory retain their separate guards. Other seasonal and specialist
state machines still require their own gameplay/undo audit.
