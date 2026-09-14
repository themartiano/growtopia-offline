# Paint, varnish and Block Glue

Normal application now uses the shared owned-item transaction. A changed tile
consumes one of the seven paint colors or Varnish; the equipped Paintbrush is
retained. Glue application consumes one bottle. Removing existing glue requires
an owned bottle but consumes none. An exhausted stack cannot apply or remove
a finish. Guardian protection, missing Paintbrush and rejected targets preserve
inventory and tile state. Saving the world and player together precedes network
inventory and tile updates, including free glue removal.

Glue can be applied to empty tiles and background-only tiles as well as blocks.
Its `0x0800` flag survives sanitizer, native serialization and restart there.
Existing paint channel accumulation and Varnish clearing remain unchanged;
tile contents, background and ownership are preserved by the finish operation.

The [Block Glue item reference](https://growtopiawiki.com/w/Block_Glue)
documents empty-space use and free removal since Player Appreciation Week 2020
Day 4. The pinned [Gurotopia handler](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/state/tile_change.cpp)
corroborates paint channels, brush requirements and consumption on application.
Its unconditional glue-removal debit is superseded by the newer documented
behavior. Private-client byte assertions pin the glue/paint flag constants and
glue adjacency branch; private assets are not included in the repository.

The existing local no-op rule retains identical-color paint and Varnish used
on an unpainted tile. Exact current online consumption for those attempts is
still unverified. Paintball Power Popper, rendered color mixing/edge refresh,
empty-glue movement behavior and application animation/audio remain to verify.
Console wording is local, not an exact online UI capture. No guessed particles
or sounds were added.

Unit checks cover every bucket, last-copy debit, brush preservation, empty and
background glue, free removal, exhausted inventory, no-op/invalid targets,
Guardian, unchanged inputs and a failed journal write followed by retry.
`npm run test:integration -- --finishes-only` exercises these inventory and tile
messages through an isolated real ENet server, plus restart persistence. The
scenario is also part of the complete native suite. These checks do not render
the GUI or play audio.
