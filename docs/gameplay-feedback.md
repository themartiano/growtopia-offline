# September 21 gameplay corrections

The user's playtest reported silent wearable activation, zero recycling returns,
unlimited reach, and absent block cracks. These are addressed in the current
checkpoint without running a GUI or playing audio:

- Normal inventory equip/unequip sends `audio/change_clothes.wav` after saving.
  Dropping the final equipped copy also sends that cue. Trash retains its
  `trash.wav` cue. All explicit cues honor the player's feedback-sound setting.
- The approved approximate recycling policy gives eligible low-rarity items a
  minimum one gem per item. Dirt Seed and Daisy were the reported cases; a full
  stack of either now previews and pays 200 gems for supporters. Regular accounts
  still trash with no payout; special/high-rarity exceptions remain zero.
- Tile requests use the current resolved build/punch range, measured from the
  avatar's 20x30 collision-box centre. The base square radius is two tiles; each
  increment above the native biased byte 128 adds a tile. The request's claimed
  position cannot bypass the check. The Ring of Range's existing owned/unowned
  modifiers and Xenonite force/block rules now govern actual admission, not just
  character-state packets. Merely carrying the ring doesn't activate it.
- All player spawns clear native developer flags, including old saves that
  enabled them. The former developer-state checkbox is retired. Explicit
  creative range settings and editing commands remain available.
- Ordinary block/background and provider damage is sent to the actor as well
  as observers. Raw damage and catalog durability let the original renderer
  select stages; the server does not substitute one crack stage per click.

`npm run test:integration -- --gameplay-feedback-only` verifies native actor and
observer damage (3-hit Dirt/background, 10-hit Rock), exact range boundaries,
forged hit positions, unequipped/equipped/owned ring behavior, live Xenonite
changes, equipment/drop/trash sounds, suppression, both recycling examples and
restart. The shared-damage suite additionally tests mixed tool strength,
healing, providers, chests, permissions and conservation. Unit tests cover range
resolution and recycling boundaries. Packet evidence does not prove the final
rendered crack frames or audible playback; GUI testing remains paused.

The installed catalog and existing effect resolver are the implementation
reference for item/world modifiers. Many specialized item powers are still
unmapped; this checkpoint does not claim universal item parity.
