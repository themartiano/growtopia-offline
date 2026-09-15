# Tracked player activity

Player Info now shows tracked playtime in hours, truncated to two decimals, and
the UTC date tracking began. Each authenticated local profile has its own
`player-activity.json` alongside its other saves. Tracking begins after profile
validation and counts connected time, including the lobby and world travel.
Offline time is excluded. Existing profiles have no earlier playtime data, so
this is explicitly labeled tracked playtime; it is not account age or a claim
about historical official-server activity.

The pinned [GTPS3 player save](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L2651)
adds connected-session seconds to the previously saved total. Its
[self-Wrench formatter](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L7691)
divides that total by 3600 and truncates to two decimal places. The local version
uses monotonic milliseconds to avoid wall-clock adjustments changing elapsed
playtime. The display is sampled whenever Player Info opens or refreshes.

The server saves an initial baseline, checkpoints connected profiles every sixty
seconds, and saves final elapsed time on native disconnect. Repeated checkpoints
always derive from the session baseline and do not accumulate previously saved
time again. Atomic writes use private file permissions and preserve the prior
complete record on failure. Failed profile loads reject login; checkpoint or
disconnect write failures stop the server. Abrupt process termination can lose
time since the last completed checkpoint; it does not add the intervening offline
time on restart. Normal scheduling can delay the sixty-second checkpoint interval.

Three unit tests cover repeated checkpoints, disconnect idempotence, reconnect,
formatting, tracking date, malformed state and failed writes. The native
`--player-activity-only` check verifies two independent profile totals in Player
Info, disconnect persistence, reconnect baseline, failed saves and corrupt-profile
login rejection. `--activity-checkpoint-only` additionally waits for the real
sixty-second server timer with both an in-world and lobby player. It verifies
that both profiles are saved, subsequent disconnect does not double-count the
checkpoint, and restart retains the total and tracking date. That check is also
included in the complete regression runner. The complete unit suite passes 972
tests. No original-client GUI or audio playback was used.

Local identity registry schema 2 now records creation time for newly allocated
profiles. Player Info shows local account age as UTC calendar-day boundaries
since that timestamp. Schema 1 records migrate with an unknown creation time;
the first identity binding an existing legacy player save also remains unknown.
The creation timestamp persists across reconnects and restarts. It does not
represent an official online account's age. Unit tests cover migration, invalid
timestamps, legacy binding, persistence and UTC boundaries; the headless activity
check verifies the age displayed for both profiles and after restart.

Age sharing is available through [Wrench personalization](profile-sharing.md).
Historical playtime migration from external accounts,
achievements and other progression statistics remain unfinished.
