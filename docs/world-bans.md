# Temporary local world bans

`/ban <local handle>` and the other-player Wrench **Ban** action eject a local
player and prevent entry into that world for one hour. `/uba` and `/uban` clear
that world's bans. These commands follow the duration and World Lock access
requirements described in the [community command guide](https://growtopiawiki.com/index.php?title=Chat&oldid=249445).

Only the current World Lock owner or listed users can manage bans. Area locks
and public building permission do not grant this authority. The owner and self
are protected; listed administrators can currently ban other listed users.
The latter protection/precedence details, changes of world ownership during a
ban, and special event-world restrictions remain unverified against the online
server. Bans remain world-scoped until cleared or expired if ownership changes.
These are local rules, not a claim of complete moderation parity.

Bans use stable local account IDs, not display names or connection NetIDs. The
ignored `data/world-bans.json` save retains absolute expiry timestamps across
restart. Offline time counts toward the hour; expiry is inclusive at the stored
deadline. Expired records do not block entry and are pruned on the next ban write.
Host wall-clock changes affect expiry. Unban only removes records for the actor's
current world.

A complete ban record is atomically saved before the target is ejected. Failed
writes preserve the prior file and do not announce or apply a successful ban.
Malformed persisted data fails startup validation. Departure uses the ordinary
world-leave path, canceling trading and invalidating interaction contexts.
Every normal world entry passes the ban gate before map delivery or history
updates, including commands, doors, home travel and menu selection. Rejected
travel returns to the world selector. No player inventory, gems, XP, profile or
checkpoint is altered. Bans do not affect other worlds or prevent local login.

Four unit tests cover exact expiry, restart, world/account isolation, replacement,
unban scope, authority, invalid data and failed-write/retry conservation. Native
`--world-bans-only` covers command and Wrench actions, stale dialog replies,
trade cancellation, ejection, entry rejection without a map, other-world access,
restart persistence, both unban aliases and unchanged player assets. The full
unit suite passes 1,208 tests. GUI rendering, audible feedback and exact official
menu layout remain unverified; no game window or audio playback was used.


The entry gate is also tested through `/home` and an open cross-world Door.
Previously a rejected destination still emitted the door-opening sound instruction,
and the rejection path did not explicitly release the door activation freeze.
World entry now reports success to the door handler. A rejected entry releases
freeze/camera state without a success sound; the player returns to world selection
and receives no destination map. Existing native `--door-access-only` tests cover
successful travel and ordinary door permission denials after this change.
