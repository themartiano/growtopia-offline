# September 21 gameplay corrections

The user's playtest reported silent wearable activation, zero recycling returns,
unlimited reach, and absent block cracks. These are addressed in the current
checkpoint without running a GUI or playing audio:

- Normal inventory equip/unequip sends `audio/change_clothes.wav` after saving.
  Dropping the final equipped copy also sends that cue. Trash retains its
  `trash.wav` cue. Successful gem pickups and positive recycling rewards now
  send `gem_pickup.wav`; all explicit cues honor the player's feedback-sound
  setting. [Gem feedback evidence](gem-feedback.md) describes per-object sounds
  and the checked native counter behavior.
- Recycling now rolls independently for each item, including zero, with a larger
  possible reward at higher normal rarity. The preview shows an estimated range,
  not a guaranteed minimum or stack payout. This replaces the earlier incorrect
  minimum-one rule; see [recycling evidence](recycling-evidence.md) for the wiki
  sources, generic bound and remaining uncertainty about probability weights.
- Tile requests use the current resolved build/punch range, measured from the
  avatar's 20x30 collision-box centre. Native placement highlighting uses a
  three-tile base square while punches use two; each increment above the native
  biased byte 128 adds a tile. The request's claimed
  position cannot bypass the check. The Ring of Range's existing owned/unowned
  modifiers and Xenonite force/block rules now govern actual admission, not just
  character-state packets. Merely carrying the ring doesn't activate it.
  [The wiki's Punching page](https://growtopiawiki.com/index.php?title=Punching&oldid=98567)
  confirms base two-tile reach and +1 punch-only range each for Cyclopean Visor,
  Battle Trout and Fire Hose; their missing range modifiers are now mapped and
  stack to four with a face/hand pair. Unequipping restores the shorter range,
  and Xenonite still overrides the effects. Fire Hose remains non-damaging.
  [Ring of Range](https://growtopiawiki.com/w/Ring_of_Range) confirms its existing
  +1/+3 unowned/owned behavior. The exact sub-tile anchor still needs client
  boundary observations; the collision-box centre is the local model.
- All player spawns clear native developer flags, including old saves that
  enabled them. The former developer-state checkbox is retired. Explicit
  creative range settings and editing commands remain available. The separate
  persistent Admin mode uses maximum client range, instant breaking and a
  server-side edit-permission override. Normal mode protects every Bedrock,
  other strong block and Main Door from removal or foreground replacement.
- Ordinary block/background and provider damage is sent to the actor as well
  as observers. Raw damage and catalog durability let the original renderer
  select stages; the server does not substitute one crack stage per click.

`npm run test:integration -- --gameplay-feedback-only` verifies native actor and
observer damage (3-hit Dirt/background, 10-hit Rock), exact range boundaries,
forged hit positions, common wearable stacking, unequipped/equipped/owned ring behavior, live Xenonite
changes, equipment/drop/trash sounds, suppression, mixed zero/one recycling draws and
restart. The shared-damage suite additionally tests mixed tool strength,
healing, providers, chests, permissions and conservation. Unit tests cover range
resolution and recycling boundaries. Packet evidence does not prove the final
rendered crack frames or audible playback; GUI testing remains paused.

The installed catalog and existing effect resolver are the implementation
reference for item/world modifiers. Many specialized item powers are still
unmapped; this checkpoint does not claim universal item parity.

The later [hardness and destruction audit](hardness-audit.md) confirms the
three-hit Dirt/Cave rule and fixes missing final-break audio by publishing the
native destruction action before the serialized tile replacement.
