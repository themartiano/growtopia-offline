# Portrait evidence and limits

Checked 2026-09-22. [Portrait](https://growtopiawiki.com/index.php?title=Portrait&oldid=96104)
and [Posh Portrait](https://growtopiawiki.com/index.php?title=Posh_Portrait&oldid=249109)
copy another player's head appearance, permit expression/title editing, cost two
buckets of each paint color and use four Varnish to erase. A Paintbrush is not
required. Both are flippable, seedless, non-solid blocks with six Fist/five
Pickaxe hits and four-second damage restoration. Painting uses the seven color
buckets; Varnish is the separate eraser. The wiki does not provide a complete
server dialog transcript or a verified sound sequence.

## Native data and rendering

Private v5.55 executable SHA-256:
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
ARM64 slice SHA-256:
`8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.
Read without running the game. No original assets are committed.

- Item type 88 selects TileExtra 48 at `0x100aa41f4`. Its clothing object
  constructor `0x1009feac8` initializes skin to 0xffffffff, clothing to zero and
  head type to 6. Extra words 0x64, 0x5c and 0x58 are initially zero.
- Extra dispatch table `0x1012be340` routes 48 to `0x100aa1428`. It transfers
  u16-length UTF-8 label, then u32 fields 0x64, 0x5c and 0x58. The clothing
  section at `0x100aa2cf8` transfers skin RGBA followed by face, hat and hair as
  u16 IDs. The read path at `0x100aa2848` assigns clothing slots 4, 0 and 7.
- IDs 5712 and 10044 trigger two additional u32 state words before the head
  type (world versions >=4). Head type is present at versions >=9. Hat 12958
  adds a u16-length Infinity Crown string at versions >=23. The server's v27
  framing includes all applicable tails. Clothing slots are catalogue checked;
  tests use a synthetic slot-compatible 10044 catalogue entry to independently
  exercise its native framing branch (the pinned item is normally footwear).
- Renderer `0x100b43578` recognizes type 88 and skips the head when extra 0x64
  is zero. At `0x100b43630` it subtracts one to obtain the expression index.
  `0x100070a08..0x100070d8c` registers 31 expression names/indices. The renderer
  copies the clothing object, skin, character state from 0x5c and hair tint from
  0x58. It loads head type through `0x1009feb50` and Infinity Crown data through
  the conditional branch at `0x100b43664`.

A blank, flipped Portrait has bytes:
`ea0e000000002100300000000000000000000000000000ffffffff00000000000006000000`.
The extra-present flag is essential. Optional area-lock parent bytes precede
discriminator 48, not the label. Literal Unicode and special-tail byte fixtures
check boundaries independently of the server writer.

## Server interactions

Both catalogue type-88 variants use the same codec and gameplay. New placement
is blank. Wrenching a blank frame offers the native player picker and an
explicit self-portrait action, with the paint cost shown. Painting snapshots
the selected connected player's hat, face, hair, skin and character state;
clothes are copied visually and are not transferred or consumed. Seven color
stacks are debited by two each. Changing the subject's clothes, leaving or
disconnecting afterward does not change an existing portrait.

Wrenching a painted frame offers a caption, expression selection and a clearly
priced erase action. Caption/expression changes are free; erasing consumes four
Varnish and resets the complete snapshot. Pending caption edits carry into the
expression picker. No repaint is charged until the current picture is erased.
Visitors without editing permission get a read-only caption dialog.

Opening a dialog binds world, coordinate, portrait state and subject connection
identities. Submit rechecks reach, unchanged state, lock/public access, subject
presence and inventory. Client-supplied clothing/color fields are ignored.
Cancellation, replay, moved/disappeared targets and insufficient paint do not
debit inventory. World and paint changes share the existing durable transaction;
publication follows saving. Late join and restart serialize the saved snapshot.

## Limits and validation

Dialog layout is locally reconstructed, not a screenshot-verified reproduction
of the online UI. The picker shows native visible players; the server verifies
current same-world presence, not the client's viewport. The expression menu
exposes the pinned native enum; the exact online menu subset remains unverified.
Default head type 6 and white hair tint are used for new snapshots because the
local avatar/profile system does not yet expose those customization fields.
Infinity Crown text and special transformation tails are preserved when present
in stored portrait data; complete live avatar customization/transformation parity
still needs work. No painting/erasing sound was guessed. Native rendering,
captions on contact and audible output are not GUI verified.

The planner sources contain no captured faces, captions or clothing. Restored
frames therefore start blank. The restoration tool changes only unchanged
recorded empty Painting Easels; it protects edited easels and later Portrait
artwork. Original facing is restored from the pinned source. Backups remain
under ignored `data/planner-restoration-backups/`.

The unit suite covers both variants, framing, appearance snapshots, seven-color
accounting, Varnish, free edits, cancellation, permissions, malformed inputs,
optional tails, safe restoration and pinned executable bytes. Silent native
`--portrait-only` checks paid self/other-player capture, subject departure,
caption/expression UI submissions, reach and visitor/replay protections,
insufficient paint, shared/late-join state, restart, failed-save publication and
atomic recovery, and six-hit breaking. Imported-world checks cover all 16 layouts.
