# Cuddly Bunny targeting and feedback

The [Cuddly Bunny reference](https://growtopia.fandom.com/wiki/Cuddly_Bunny)
describes a player-targeted consumable that makes the recipient say `Awwww!`
and perform `/love`. The pinned catalogue identifies item 616 as type 8,
stack limit 200 and flags `0x814`, without the `NOSELF` bit `0x20`.
Self-use is therefore permitted in the single-avatar offline world.

The pinned [TileChangeRequest.cpp](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Event/UDP/GamePacket/TileChangeRequest.cpp#L224)
selects consumable targets by avatar overlap with the requested tile. The local
implementation uses the existing 20×30 avatar rectangle and excludes mere edge
contact. It requires one owned item and leaves the target tile unchanged.
An active Guardian Pineapple (3616, ON flag `0x40`) blocks the action, matching
the general consumable gate in the pinned world source and the catalogue's
description. Both inventory activation and tile-targeted use now check this
gate before their individual handlers, covering catalogue type-8 consumables
including temporary powerups, transformation potions, sprays and smithing inputs.
Other item types, inventory management and Guardian toggling remain available.
Guardian Pineapple's ON bit now survives world normalization and reload, and
punching it toggles that bit. The native test first loads it active, checks the
blocked use, then punches it off and restarts before the successful use.
Guardian now takes ordinary damage with a healthy-hit toggle exception and
returns to the backpack atomically; see [Guardian interactions](guardian-interactions.md).
Other dedicated jammer interactions remain incomplete.
Shared placement now rejects a second Guardian elsewhere in the same world,
before changing the target or inventory. Both the current Guardian item page
and the pinned `TileChangeRequest.cpp` uniqueness check (lines 577–590) establish
this restriction. Re-selecting the existing tile is not treated as a duplicate.
Unit tests verify rejection preserves an occupied target and that removing the
old Guardian permits another placement. Native tests verify the rejection message,
unchanged inventory/world and restart persistence. Undo also validates the full
restored world before applying any tile or weather changes: removing one Guardian,
placing another elsewhere, then undoing the removal cannot install a second one.
Legacy duplicate saves are preserved; unrelated undo operations may retain their
existing count but cannot increase it. No automatic destructive migration is
performed. Unit checks cover rejected partial restoration, unchanged neighboring
tiles, ordinary one-Guardian restoration and legacy duplicates. Native checks
exercise clear, replacement elsewhere, rejected undo and restart persistence.

On success, the inventory debit is saved before sending the inventory refresh,
`OnTalkBubble` for avatar 1 and the native `OnAction` `/love` instruction.
The [emote evidence](emote-evidence.md) establishes the exact client's love
handler. This item does not use the chat-emote cooldown: each successful use
consumes an owned item. Missing items, empty targets and an active Guardian
emit no love action and consume nothing.

Unit coverage checks avatar overlap boundaries, last-item consumption, source
immutability, unavailable items and Guardian on/off. Native coverage exercises
Guardian rejection, an empty target, successful self-use, unowned replay and
inventory persistence after restart. No GUI or audio was launched.

A catalogue-wide unit check verifies that the shared gate applies exactly to
type 8. Native tests separately attempt Blueberry inventory activation and Love
Potion on Rock while guarded, verifying unchanged player, temporary-effect and
world saves and no sound instruction. Punching the Guardian off restores both
actions: each consumes one item, the Rock becomes Heartstone, and Blueberry
sends its existing eating feedback.

Remaining fidelity work includes projectile/throw presentation, any associated
sound, interactions with other players, and visual verification of the bubble
and love expression. Psychotic Bunny remains unimplemented.
