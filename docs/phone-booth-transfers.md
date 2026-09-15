# Phone Booth inventory transfers

Phone Booth (2208) now stores real clothing, using its existing exact
19-byte extra record: discriminator 19 followed by nine u16 item IDs.
The old visual-copy implementation has been replaced.

Stand inside and punch, then confirm Yes to exchange the stored outfit with
what you are wearing. Each changed slot returns one stored item to the backpack,
deposits one worn copy, and equips the returned item. Equal slots exchange
nothing, even when that stack is full. Slots freed by the outgoing outfit can
hold incoming items. Invalid, unowned or untradeable swap outfits reject as a
whole. No partial outfit is published if an incoming item cannot fit.

Wrench **Take All Items** returns the entire stored outfit without changing
what is currently worn. It requires space for every item; failure preserves the
whole outfit. Previously stored untradeables remain recoverable by this path.
Breaking a filled booth while standing outside it similarly returns all stored
items before ordinary destruction loot. Full backpacks preserve the booth.
Empty booths retain ordinary build/break permissions.

Swapping and accessing stored contents require World Lock ownership. Public
building and listed access are insufficient. A foreign area lock also denies
access. Private visitors receive a view without a retrieval button. Confirmation
is bound to the world, tile and stored outfit; stale, replayed and cancelled
replies cannot transfer items. Swap confirmation rechecks standing position.
Creative replacement and old building undo cannot erase or recreate contents.

World, inventory and clothing are saved together with the existing recoverable
journal before packets are published. Successful swaps send clothing updates,
smoke particle 1 at player position + (16,16) with its first optional float
set to 1.0, and `change_clothes.wav` when
feedback sounds are enabled. Retrieval does not equip or play the swap sound.
Existing saves retain their stored outfit as real items; this migration does
not remove old visual copies.

## Evidence and limits

- Pinned [GTopia DressupDialog.cpp](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/Dialog/DressupDialog.cpp)
  supplies confirmation, per-slot ownership/eligibility, capacity accounting,
  actual inventory exchange and swap feedback. The local implementation fixes
  its unsigned capacity arithmetic and commits all changes atomically.
- Pinned [GamePlayer.cpp](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp#L891)
  supplies all-or-nothing retrieval without equipping. The
  [break handler](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileChangeRequest.cpp#L916)
  invokes this before destroying the booth. These are public compatibility
  implementations, not proof of current official behavior.
- The published [May 2022 update history](https://growtopiawiki.com/w/Quality_of_Life_Changes_(May_2022_update))
  records the later world-owner-only restriction and links the official
  developer diary. The official forum page was unavailable during this audit.
  Older source access checks differ; exact mixed area/world ownership cases
  still need an official-client comparison.
- `test/phone-booth-inventory.test.mjs` covers all nine slots, net capacity,
  equal slots, untradeables, ownership, filled breaks, undo and each durable
  write-failure boundary. `npm run test:integration -- --phone-booth-only`
  exercises native confirmations, exact tile records, outfit/inventory changes,
  feedback packets, capacity rejection, visitor restrictions and restart.

The latest original-client rendering, audible playback, exact UI wording, and
special clothing transformations on indirect unequip remain unverified.
Transmutabooth (9170) is separate; this change does not turn it into an outfit
storage device or complete its pending gem/consumption behavior.
