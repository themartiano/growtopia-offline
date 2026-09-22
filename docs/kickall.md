# Kickall

`/kickall` announces a five-second delay, then respawns visitors at the Main Door
without replacing their saved checkpoints. Current World Lock owners and listed
administrators are excluded. The delay, exclusions and ten-minute cooldown follow
the [community command guide](https://growtopiawiki.com/index.php?title=Chat&oldid=249445).
World Lock owner/listed access is required to invoke the local command; public
building and area-lock access do not grant it.

The controller resolves current occupants and roles when the delay ends. Players
who leave are unaffected, new visitors are included, and users granted World Lock
access during the countdown are protected. It rechecks the requester's connection,
world, authority and original lock owner before execution. Departure, reconnect,
world reload or authority loss cancels the pending action. Movement uses the
shared Kick path, including trade cancellation, death feedback, context cleanup,
camera/unfreeze handling and checkpoint bypass.

The local cooldown is world-scoped and shared between its administrators. It
starts when the request is accepted and remains consumed if the action is canceled.
It uses a monotonic clock and survives profile reconnects within the same server
process. Pending actions and cooldowns reset on server restart. Cooldown scope,
restart behavior, cancellation semantics, lock/area precedence and exact official
announcement/visual/audio presentation remain unverified against the online game.
These are explicit local decisions, not claims of complete parity.

Four unit tests cover delay, exact cooldown boundary, live role/occupant changes,
owner/admin protection, cancellation, duplicate execution, access restrictions and
world isolation. `--kickall-only` runs the actual native timer, checks no early
movement, shared cooldown refusal, owner/admin protection, visitor arrival,
requester-travel cancellation and unchanged player saves. `--player-kick-only`
checks the shared movement path's checkpoint, trade and stale-menu behavior.
The full unit suite passes 1,212 tests. No GUI or audio playback was used.
