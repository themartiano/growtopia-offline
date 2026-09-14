# Display Block inventory transfers

Display Block (2946, the only type-61 item in the pinned catalogue) stores one
owned inventory item. Normal use no longer creates a visual copy. Explicit
creative fixture helpers remain separate from normal gameplay.

- Depositing requires a lock covering the block and ownership of that lock.
  Listed access and public building permission do not grant display access.
- An occupied display rejects another item, including an identical item. Wrench
  it and choose **Pick it up** before depositing something else. **Leave it**
  preserves its contents. Visitors get a read-only dialog.
- Deposits debit exactly one copy. Depositing the last copy of worn clothing
  unequips it. Consumables use this storage interaction before their ordinary
  tile effects, so putting a Water Bucket on display does not water the block.
- Locks, Display Blocks, fish, untradeable items, World Keys, Guild Keys, Fist
  and Wrench cannot be deposited. The last two retain their normal tool actions.
- Picking up a displayed item returns it to inventory. Breaking a filled display
  also returns its item while producing the block's ordinary destruction loot.
  Both operations preserve the entire block and its contents if the returned
  item would exceed its stack limit or need an unavailable backpack slot.
- New deposits need a lock; contents of an existing unlocked display can still
  be retrieved. The shared local permission resolver gives an area lock
  precedence over a World Lock. Older public references differ on some mixed
  ownership paths, so those exact online interactions remain unverified.

The world, inventory and last-copy clothing changes use one durable transaction.
Journal/world/player write failures recover together. Retrieval replies bind to
world, coordinates and displayed contents; cancelling, forged coordinates and
repeated replies cannot remove or duplicate the item. Saved displays from the
previous visual-copy implementation are treated as containing their displayed
item; migration does not delete their contents.

Successful deposits emit `audio/blorb.wav` when feedback sounds are enabled and
a subtype-19 mode-4 item effect. Wrench retrieval and filled-block destruction
emit the mode-5 recovery effect for the stored item. This pass verified protocol
frames and saved state without opening the game or playing audio. Actual visual
motion, current official UI wording and audible playback have not been verified.

## Evidence and checks

The pinned [GTPS3 World.h reference](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h)
contains deposit ownership/eligibility/debit handling around lines 21343–21450,
retrieval and capacity handling around 13803–13877, the wrench dialog around
21015, and filled-display destruction handling around 19081 and 20019. It is
interoperability evidence from a public server implementation, not proof of
complete current official behavior.

`test/display-block-inventory.test.mjs` covers catalogue eligibility, last-copy
unequip, missing supply, ownership and area overrides, capacity failures,
replacement rejection, cancellation, block destruction, and transaction recovery.
`npm run test:integration -- --display-only` exercises the real native ENet
packet path, dialogs, feedback, last-copy clothing, capacity-safe destruction,
visitor restrictions and restart persistence. The full integration suite includes
this scenario. GUI/audio playback remain separate checks.
