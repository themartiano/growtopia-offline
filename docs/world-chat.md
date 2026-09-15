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

## Current-world player list

`/who` lists the requesting player first, followed by the other connected players
in the current world. The requester alone receives name bubbles over those other
avatars and the console list. Names use the same live owner/admin colors and title
presentation as avatars; traveling players disappear from subsequent lists.
A solo world lists only the requester and creates no bubble. The lobby asks the
player to enter a world. No player or world save is changed.

The pinned [GTPS3 `/who` handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L9093)
specifies the requester-first list and requester-only `OnTalkBubble` arguments
`avatar ID, name, 1, 1`. This is a public server reference, not proof of exact
current official behavior. Its invisible-session exclusion is retained by the
planner; local sessions currently advertise `invis|0`, so broader invisibility
mechanics are still separate work. Payloads use complete UTF-8 byte lengths.

## Verification

All checks ran without opening the game or playing audio:

- `npm test`: 920 passing tests, including chat payload validation and two
  current-world presence cases.
- `npm run test:integration -- --world-chat-only`: passes using three native
  ENet clients across two worlds, then the world selector. Checks bidirectional
  delivery exactly once, avatar attribution, Unicode and length bounds,
  private commands, routing after travel, and unchanged player saves during
  ordinary chat. The extended checks exercise owner/admin colors, title Save,
  rename, Apple consumption and access removal, comparing chat and both Wrench
  pages and `/who` with expected avatar names. Title selections survive suppression.
  Presence checks also cover requester-only bubbles, other-world exclusion,
  solo worlds after departure and lobby rejection.
- `npm run test:integration -- --local-identities-only`: passes the existing
  multi-player login, movement, inventory/lock isolation and restart checks.

The subsequent complete native regression passed all 111 groups at `4675c57`,
including the chat group and the expanded presentation checks.

## Remaining work

GUI testing is paused. Bubble rendering, console styling and any original
client chat audio are unverified. Spam limits, muting, ignore lists, profanity
filtering, duct-tape transformations,
and broadcasts remain missing. Private messaging is now covered separately;
see [private messages](private-messages.md).
No new sound event or economic/player progression change is introduced.


## Role-play actions

`/me <action>` now sends a styled name/action in both a native talk bubble and
world console message. It uses the current title/access name and reaches only
players in the current world. The action is transient: it does not change saves
or emit a separate sound. `/me` alone explains usage to the requester. Lobby
submissions do not broadcast.

The pinned [GTPS3 handler](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L9776)
provides both payloads, including the bubble's final integer 0. Its text rule
accepts at most 120 characters in ASCII range 0x20 through 0x7A and rejects
blank actions. The local command follows that bounded reference behavior;
Unicode role-play support is not established. Ordinary chat retains its separate
Unicode support. The reference's duct-tape and world-silence restrictions remain
unimplemented with those broader moderation systems.

Two additional unit tests cover payloads, formatted names, exact length/character
boundaries and invalid actors. The extended native `--world-chat-only` check
passes same-world delivery to sender and peer, other-world/lobby exclusion,
usage, exact 120-character acceptance and invalid-action rejection. Existing
ordinary chat, current title/rename/access presentation and save checks also pass.
The complete unit suite passes 977 tests. GUI and audible behavior remain unverified.
