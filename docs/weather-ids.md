# Weather IDs and legacy saves

The original 5.55 macOS client distinguishes `WEATHER_TYPE_DEFAULT` (0),
`WEATHER_TYPE_SUNNY` (4), and `WEATHER_TYPE_MASCOT` (41). The lab formerly used
41 as clear/default and 0 for its Sunny machine. The correction uses 0 for
new worlds, reset commands and active-source destruction, and 4 for Sunny
activation. This allows a Sunny machine to turn on and off in a default world
without conflating its active weather with the default.

## Evidence

Read-only static inspection of the installed universal executable's arm64 slice:

- Executable SHA-256: `f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
- Enum registration at `0x1000718e4` stores zero before the DEFAULT string
  reference at `0x1000718ec`.
- `0x10007195c` assigns 4 before the SUNNY reference at `0x100071964`.
- `0x100071db0` assigns 41 before the MASCOT reference at `0x100071db8`.

These are client enum values, not a recording of environmental rendering or
sound playback. The pinned [GTopia weather enum](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/WorldInfo.h#L15) independently defines
DEFAULT=0 and SUNNY=4. Gurotopia's command mapping falls back to 0 for unlisted
items, including Sunny; that fallback was not evidence of a distinct Sunny
machine mapping. No original executable or disassembly is committed.

## Compatibility

Existing save weather 41 migrates to default 0. Weather 0 with a source index
pointing to a Sunny machine migrates to 4, preserving the source and ON flag.
Other valid stored weather IDs remain unchanged. When loading an existing
world file directly, the store preserves its original JSON in `.pre-weather-ids.json`.
The backup is not replaced on subsequent loads. Older schema migrations retain
their existing backups as well.

Pending world/player journals apply the same two narrow conversions before
canonical validation. Recovery still rejects other malformed state and preserves
inventory, gems and transaction idempotency. The old `/weather 41` shortcut is
retained as a clear alias; Mascot is not exposed as a separate weather yet.

## Checks

Unit tests cover enum choices, Sunny toggling in default weather, schema-3/4
backups, journal recovery at each crash phase, unchanged balances and malformed
journal rejection. `npm run test:integration -- --weather-default-only` checks
actual login weather, both legacy encodings in normal files and pending journals,
command aliases and reconnect persistence. The all-machine punching group also
covers the corrected Sunny activation and default reset IDs.

World-lock default weather, blast/seasonal default overrides, configurable
controllers and original-client rendered/audio behavior remain separate work.
