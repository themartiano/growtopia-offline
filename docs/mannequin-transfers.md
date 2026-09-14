# Owned mannequin clothing transfers

Using clothing on a mannequin now opens a Yes/No confirmation for transferring
one owned copy. The selected item, world, tile and current outfit are bound to
the opened dialog. Submission rechecks inventory, permissions, slot support and
return capacity. Forged item IDs, changed outfits, expired contexts and replayed
replies cannot perform a second transfer. Selecting **No** leaves both unchanged.

A successful deposit removes one copy from the backpack. Replacing a slot returns
its previous item, and supplying the player's last equipped copy unequips it in
the same transaction. Swaps check space for the returned item before debiting
the incoming one, following the historical reference's ordering. A full return
stack or backpack rejects the whole swap. Using an owned copy identical to the
stored item leaves everything unchanged and gives the identical-item response.
Missing copies and untradeable clothing cannot be deposited.

The wrench dialog returns selected slots or the entire outfit to the backpack.
All returned items and the optional label update are staged together. If even
one return cannot fit, every return and the label change are rejected. Punching
a dressed mannequin opens this dialog instead of damaging the block; generic
Fist removal independently rejects a mannequin containing clothes. Once empty,
it can be broken normally. Explicit creative world edits retain their separate
behavior. Previously saved visual outfits are treated as stored clothing.

Owner, listed access and public access permit editing, with area-lock precedence.
Other players can inspect the outfit but receive no editing controls. Specialized
Builder's Lock restrictions and additional per-item access exceptions still need
verification. The ten supported mannequin variants share the transfer path;
Snowtopian and Sandtopian retain their catalogue-pinned pants/shoes exclusions.

World, inventory and last-copy unequipping are journaled before network updates.
Successful transfers emit inventory/tile updates and `change_clothes.wav` through
the existing feedback-sound setting. This verifies the sound request, not actual
playback. Exact confirmation wording, rendered outfits, animations, additional
special clothing effects and current online UI remain to verify.

The historical GTPS3 [selection path](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L21248)
shows owned clothing, identical-item feedback and confirmation. Its
[submission handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L11657)
rejects untradeable clothing, credits the old slot before debiting the new item,
and emits the clothing sound. Local journaling makes that sequence atomic.
The pinned GTopia [punch handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileChangeRequest.cpp#L711)
opens mannequin item removal before ordinary breaking. The
[mannequin category reference](https://growtopia.fandom.com/wiki/Mannequin_%28block_category%29)
corroborates clothing access and identical-item behavior.

`test/mannequin-inventory.test.mjs` covers every supported variant/slot, copies,
capacity, swaps, last-copy unequipping, private/public/listed access, full-outfit
rollback and recovery after failed journal/world/player writes. Existing extra
serialization tests remain separate from inventory semantics.
`npm run test:integration -- --mannequin-only` exercises native confirmation,
cancellation, forged/replayed replies, swaps, full-stack rejection, item returns,
last-copy appearance, protected punching, private inspection, sound requests and
restart. It is also included in the full native suite. No GUI or audio engine is
launched by these tests.
