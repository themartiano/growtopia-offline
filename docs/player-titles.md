# Player title interoperability

The offline selector exposes seven independently toggleable title/badge states.
They are available creatively, initially hidden, and saved atomically in the
private `title-preferences.json` sidecar. This does not emulate earning them.
The player profile's raw name, skin, level, inventory and currency are separate.

| Selection | Native presentation input |
| --- | --- |
| Legendary | Name ends with the exact twelve bytes ` of Legend` followed by two backticks |
| Level 125 | Country token `maxLevel` |
| Dr. | Red `Dr. ` name prefix and country token `doctor` |
| Mentor | Country token `master` |
| Grow4Good | Country token `donor` |
| Content Creator Badge | Country token `ccBadge` |
| TikTok Creator Badge | Country token `ttBadge` |

The server preserves the original two-letter country and appends enabled tokens
with pipes. On Save, `OnNameChanged` precedes `OnCountryState`, both addressed to
the local avatar's NetID 1. World entry embeds the same name and country strings
in `OnSpawn`. Renaming republishes both while `SetHasGrowID` keeps the raw name.
Cancel, close and profile navigation do not save checkbox or profile edits.

The private, read-only Mac v5.55 executable has SHA-256
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
Its arm64 code provides the following evidence, asserted by the unit tests:

- `0x1009a9dec` registers `OnCountryState` with callback `0x1009ad868`.
  That callback reads one string and calls `0x1009c0568`.
- The parser splits on pipes and clears its previous title flags at
  `0x1009c05ec` before setting recognized flags. Sending just the base country
  therefore removes title state rather than accumulating it.
- Constant comparisons and stores at `0x1009c0608`–`0x1009c08d8` recognize the
  tokens above. Grow4Good specifically uses `donor`; `g4g` is its resulting icon
  texture name, not the input token used by this version.
- `0x1009c09cc` checks the final twelve name bytes for the Legendary suffix and
  selects `lg`. Later Mentor and Grow4Good branches can replace that icon. The
  server sends all selected states and leaves native precedence to the client.

The name conventions are also present in the pinned
[GTopia player implementation](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp).
Its older Grow4Good input differs, so the exact client takes precedence.
The [community title overview](https://growtopiawiki.com/w/Player_Titles)
corroborates the visible title names and identifies additional title families.

Headless ENet integration tests exercise every selection, combined flags,
clear/cancel/invalid responses, rename and restart. They verify server output,
not rendered icons, animation, name sizing or colors. No game window or audio
engine is launched. Quest/surgery/mentorship/event title earning and newer title
families remain part of the full offline goal.

Apple and Golden Apple now share a persistent 24-hour Doctor Repulsion effect.
The [Apple reference](https://growtopia.fandom.com/wiki/Apple) describes suppression
of Legendary and Dr. titles; the [Golden Apple reference](https://growtopiawiki.com/w/Golden_Apple)
identifies the same mod and duration. These gameplay rules are community-derived;
the native title encoding above is separately verified against the exact client.
Selected title preferences remain unchanged while their effective presentation
omits the Dr. prefix, Legendary suffix and `doctor` country flag. All other
selected flags remain. Consumption, remaining inventory and the original effect
deadline are journaled together. Restart, rename and title Save cannot bypass an
active effect; the existing expiry timer republishes the current choices when
it ends. A short-lived saved integration fixture exercises that real timer
without changing the production duration. Surgery itself and Golden Apple's
use on other players remain unfinished.

## World ownership and access colors

Name presentation now consults the current World Lock: owners use the native
backtick-2 color, listed admins use backtick-caret, and other players retain
white. Public access and area-lock ownership do not grant a world role color.
The raw profile name and account identity remain unchanged. Legendary retains
its suffix, and the existing Dr. prefix retains its red formatting. Doctor
Repulsion hides those titles while preserving the applicable world-role color.

The color tokens and title ordering follow the pinned GTopia
[display-name implementation](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp)
and its World Lock owner/admin lookup. The
[World Lock reference](https://growtopiawiki.com/w/World_Lock) corroborates the
dark-green owner and light-green access-list distinction. Current online
precedence with additional title families remains unverified.

World entry computes the spawn name from the destination world. Placing or
removing the World Lock and removing access through the lock dialog or
`/unaccess` publish updated name presentation after the world save succeeds.
The existing title/appearance path handles rename and temporary-effect expiry.

Unit tests cover owner/admin/public/area distinctions, invalid identity entries,
Legendary, Dr., and suppression/expiry. `--name-colors-only` exercises spawn,
lock recovery/replacement, both access-removal paths, travel and restart through
ENet. The full suite also verifies Doctor Repulsion returns the owner's name to
green and restores Dr. after expiry. These assertions cover protocol strings;
rendered colors, icons and size still require GUI verification.
