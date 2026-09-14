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
description. This check currently covers Cuddly Bunny; applying that gate to
every other consumable remains outstanding.
Guardian Pineapple's ON bit now survives world normalization and reload, and
punching it toggles that bit. The native test first loads it active, checks the
blocked use, then punches it off and restarts before the successful use.
Guardian removal and complete jammer interactions still need a separate audit.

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

Remaining fidelity work includes projectile/throw presentation, any associated
sound, interactions with other players, and visual verification of the bubble
and love expression. Psychotic Bunny remains unimplemented.
