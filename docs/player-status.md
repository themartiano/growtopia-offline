# Private player status

`/status` sends a console response only to the requesting player. It reports the
current formatted name, world, tile coordinates, active world population, actual
500-slot backpack capacity with occupied item-type count, and newest-first saved
visit history. In the lobby it reports World selector and zero world occupants.
The command reads state without saving or broadcasting to other players.

Tracked timed effects include remaining time and current world suppression.
Mapped equipment/world powers are listed separately. Expired timed effects are
excluded even if the scheduled character-state cleanup has not yet run. Labels
reuse Player Info where available; other mapped power keys become readable words.
This is not a complete original playmod list: unmapped equipment modifiers,
progression/moderation effects, and exact official names remain unfinished.

Pinned [GTPS3 World.h](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L8905)
provides the requester-only status command, coordinates divided by 32, world
population, backpack slots, reversed history and active-mod descriptions.
The local sparse inventory Map requires using capacity rather than the
reference's padded-vector size formula; see [backpack capacity](backpack-capacity.md).

Two unit tests verify coordinates/counts, history order, true capacity, lobby,
unauthenticated requests, effect expiry/suppression, deduplication and immutable
inputs. All 984 unit tests pass; the expiry follow-up also passes focused tests.
The extended `--world-chat-only` native group verifies private delivery among
three clients, world population, current titles/rename/access names, capacity,
history and lobby status alongside existing chat and inspection checks.
No GUI or audio playback was used.
