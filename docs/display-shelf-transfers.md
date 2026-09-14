# Display Shelf inventory transfers

All four type-83 Display Shelves (3794, 10190, 10552 and 14962) now hold owned
items. Wrench opens four backpack pickers instead of editable numeric item IDs.
Choosing a slot deposits exactly one owned copy and returns its previous item.
Depositing the last copy of worn clothing unequips it. Ordinary items, including
WL/DL/BGL, are eligible; untradeable items, live fish, Fist, Wrench and the World
and Guild Keys are excluded.

The old item must fit before the replacement is debited. Selecting the same
item leaves both sides unchanged, but still requires room for that intermediate
return. **Take All Items** returns wire slots 1 through 4 in order and stops at
the first item that cannot fit. Earlier returns complete; that slot and all later
slots remain on the shelf. The displayed picker order is 2, 1, 3, 4, matching
the reference's UI-to-wire mapping.

Owners, listed players, public areas and unlocked areas can edit. The shared
permission resolver gives an area lock precedence over a World Lock. Private
visitors receive a read-only view. Replies bind to the current world, tile and
contents; cancellation, replay and changed contexts cannot transfer items.
Filled shelves resist ordinary breaking and creative replacement until emptied.
Empty shelves use ordinary destruction handling. Building undo refuses stale
snapshots after contents change, preventing withdrawn items from being restored
or later deposits from being erased. The same check protects Display Blocks,
mannequin outfits, and Vending/DigiVend stock and earnings. Background undo
remains available when the stored contents match.

Every completed transfer, including a partial Take All, saves the world,
inventory and clothing through one durable journal transaction. Write failures
recover those states together; gems are unchanged. Existing saves from the old
visual-copy editor retain their contents and are treated as holding those items.
No original assets or player saves are included in Git.

## Evidence and limits

The pinned [GTPS3 World.h reference](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h)
provides the shelf handler at lines 11097–11265, filled-shelf break protection
near 19769 and picker order near 20779. This is community interoperability
evidence, not proof of exact current official behavior. Its sequential capacity
rules are preserved, while ownership is checked before any mutation and changes
are committed atomically. Mixed World Lock/area-lock behavior uses the consistent
local resolver; exact official edge cases still need comparison.

The existing discriminator-43 extra remains exactly 17 bytes: a tag and four
u32 item IDs. Successful edits emit inventory, tile and any changed clothing
updates. The reference has no additional shelf-transfer sound or particle call;
this change does not invent one. Current official dialog wording, rendered slot
positions, talk-bubble presentation and actual audio playback remain unverified.

`test/display-shelf-inventory.test.mjs` covers all catalogue items against all
four variants, swapping, capacity order, partial returns, permissions, malformed
requests, breaking and journal/world/player write recovery.
`npm run test:integration -- --display-shelf-only` exercises native ENet dialogs,
all four variants, wire slots, owned debits, unequipping, capacity failures,
partial retrieval, replay/cancel/forged replies, visitor access, stale undo
after deposits/withdrawals, and restarts. `test/world-edit.test.mjs` also checks
whole-rectangle rejection and unchanged-content undo across display inventories.
The full native suite includes this scenario. These checks do not require a GUI.
