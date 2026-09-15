# Native emote actions

The local chat handler now forwards 23 recognized emote commands through an
`OnAction` variant addressed to the speaking avatar. Actions include
the leading slash. They are transient and do not change player saves.

The pinned [Emotes.cpp](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Command/Emotes.cpp)
uses a greater-than-200-ms action interval and world broadcast.
[VariantPacket.cpp](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Packet/VariantPacket.cpp#L151)
defines the payload as two strings: `OnAction`, action.
The local cooldown applies to emote commands; interactions sharing the reference
server's wider action clock have not all been implemented.

The read-only private v5.55 ARM64 client has SHA-256
`8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.
It registers `OnAction` at `0x1009a9c30` with handler `0x1009ad284`.
That handler directly compares slash-prefixed commands, including `/dance`
at `0x1009ad2f0`, `/dance2` at `0x1009ad398`, `/wave` at `0x1009ad65c`
and `/love` at `0x1009ad698`. The love branch selects expression 14 and
the shared expression path sets a three-second timer. The handler also accepts
the remaining commands listed in `src/emotes.mjs`; the client owns their
animation, equipment conditions and expression behavior.

Unit tests cover every allowed command, unknown commands, world presence,
invalid time and the exact cooldown boundary. Native tests send `/love`,
`/dance2` and `/wave` through chat, inspect their `OnAction` payload and avatar
target, and confirm unchanged player saves. These tests do not render animations
or prove physical input and visual fidelity.

Remaining work includes additional command aliases, Ouija Board command reactions, and
visual verification. Cuddly Bunny targeting and consumption now use this action
path; see [player consumable evidence](player-consumable-evidence.md) for its
coverage and remaining presentation gaps.


`/fa` and `/foldarms` now map to the canonical `/fold` action. `/cry` uses the
reference's `OnTalkBubble` payload with the speaking avatar ID and `:'(` rather
than an invented OnAction animation. The pinned
[GTPS3 command handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L9541)
contains these mappings and the cry bubble. All three use the local emote action
cooldown and same-world recipient filter, including recipient-side friend mute.
They neither save player state nor add sound cues.

The additional unit test checks canonical mapping, bubble payload selection,
lobby rejection and the exact shared cooldown boundary. The native
`--emote-aliases-only` group verifies sender/peer delivery, speaking avatar,
other-world exclusion, muted-recipient suppression, lobby rejection and unchanged
player saves. The complete unit suite passes 985 tests. Original-client rendered
poses and the bubble's presentation remain unverified.

## Common long-form commands

Six more command aliases now select the already supported native actions:
`facepalm -> fp`, `shrug -> idk`, `eyeroll -> rolleyes`, `stubborn -> fold`,
`kiss -> love`, and `laugh -> lol`. The pinned GTopia `Emotes::GetInfo` registers
the first five long names; the pinned GTPS3 handler also registers `laugh`.
Their equivalence is documented in the community
[chat command table](https://growtopia.fandom.com/wiki/Chat). The local mapping
uses the canonical actions confirmed in the installed client, rather than
forwarding long names its audited OnAction handler does not recognize. This is
community behavior evidence, not an original-service packet capture.

The unit suite passes 990 tests, including exact action selection, shared
cooldown boundaries, lobby rejection, invalid clocks and unknown commands.
The native alias fixture now checks every alias for same-world delivery,
speaker attribution, friend-mute suppression and lobby suppression while
preserving player saves. No new audio cues are introduced. Rendered animations,
remaining expression commands and command-prefix matching still need evidence
and verification.
