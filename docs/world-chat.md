# Shared-world chat

Ordinary input previously echoed only to its sender's console. It now sends one
`OnTalkBubble` and one world-channel `OnConsoleMessage` to each player currently
in the speaker's world, including the speaker. The bubble identifies the
server-assigned avatar, and the console uses the current server-formatted name,
including World Lock owner/admin colors and effective Dr./Legendary titles.
Renaming, access changes and Doctor Repulsion affect subsequent chat immediately.
World-selector players cannot send or receive world chat. Commands and their
responses remain private, including malformed slash commands.

The wire fields and same-world routing follow the pinned
[Gurotopia input handler](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/action/input.cpp):
`CP:0_PL:0_OID:_player_chat=` for bubbles and `CP:0_PL:0_OID:_CT:[W]_` for
console messages. This is interoperability evidence, not proof of exact
behavior in the current official client.

The existing sandbox limit remains 256 characters, now counted as Unicode code
points. Control characters become spaces, surrounding whitespace is removed,
and blank messages are discarded. Variant strings encode their UTF-8 byte
lengths explicitly because the installed SDK allocates JavaScript string
lengths. The headless test client's outgoing chat serializer also uses complete
UTF-8 bytes; the initial network test exposed its SDK text-packet truncation.

The formatted name now comes from the same presentation function used by
`OnSpawn` and `OnNameChanged`. The Gurotopia handler above establishes colored
chat names; the pinned [GTopia name formatter](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp#L700)
provides world owner/admin and Dr./Legendary composition. Applying the full
avatar presentation to chat combines that evidence with the existing local
title implementation; exact current official chat formatting remains unverified.

## Verification

All checks ran without opening the game or playing audio:

- `npm test`: 882 passing tests, including four chat payload/validation cases.
- `npm run test:integration -- --world-chat-only`: passes using three native
  ENet clients across two worlds, then the world selector. Checks bidirectional
  delivery exactly once, avatar attribution, Unicode and length bounds,
  private commands, routing after travel, and unchanged player saves during
  ordinary chat. The extended checks exercise owner/admin colors, title Save,
  rename, Apple consumption and access removal, comparing chat and both Wrench
  pages with expected avatar names. Title selections survive suppression.
- `npm run test:integration -- --local-identities-only`: passes the existing
  multi-player login, movement, inventory/lock isolation and restart checks.

The last complete native regression remains the 110-group run at `92d0aad`.
The new chat group is included in the full runner but only focused native
checks were run for this change.

## Remaining work

GUI testing is paused. Bubble rendering, console styling and any original
client chat audio are unverified. Spam limits, muting, ignore lists, profanity
filtering, duct-tape transformations,
private messages and broadcasts are not covered by this implementation.
No new sound event or economic/player progression change is introduced.
