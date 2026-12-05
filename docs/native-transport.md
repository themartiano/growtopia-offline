# Native transport repairs

## Simultaneous disconnects

The full native run at `4639671` completed 114 groups before simultaneous friend
disconnects crashed the server. ENet had closed two peers, but JavaScript had
only processed the first disconnect callback. Removing that avatar broadcast to
the second peer still present in the session map; the native send correctly
rejected its closed connection.

Server connections now use `ConnectedPeer`, which checks the live native
`connected` state before each outbound send. This covers avatar broadcasts,
trade cancellation and other cleanup messages using the same peer, rather than
depending on callback ordering. Connected-peer errors still propagate.

Two unit cases exercise multiple closed peers before session retirement,
continued delivery to an observer, a newly connected native peer and transport
error propagation. All 1,000 unit tests pass. Native
`--friend-notifications-only` passes, including simultaneous disconnects,
remaining-observer notifications and failed-save suppression. This focused
success does not replace the required full regression.

The unmodified growtopia.js 2.2.0 native client aborts when connecting to UDP port
65535. This was reproduced with a single client and an exclusive loopback
listener: overlapping tests are not required. A random test listener can receive
that valid port, so simply retrying the suite or excluding the port hides the bug.

The SDK pins rusty_enet revision
`b67cf73c9b00fb59b097938fa938dca2b2d9d521`. Its
[`src/c/protocol.rs`](https://github.com/StileDevs/rusty_enet/blob/b67cf73c9b00fb59b097938fa938dca2b2d9d521/src/c/protocol.rs#L2172)
uses `(enet_host_random(host) as u16) % (port + 1)` in the new-header handshake.
At 65535 the release build wraps the u16 divisor to zero and panics on remainder
by zero. This is a native process abort, outside JavaScript error handling.

The local helper computes `(u32::from(random) % (u32::from(port) + 1)) as u16`.
It preserves the original low-16-bit random input and every result for ports
below 65535. The largest divisor is now representable: 65536.

## Host cleanup

The headless harness previously stopped servicing clients but retained native
hosts until garbage collection. Their referenced callbacks could retain the
client closures, leaving sockets bound across hundreds of isolated server
restarts. A full run subsequently failed to bind its final maximum-port server.

The local native Host now owns an optional transport and exposes `close()`.
Closing drops the transport immediately, releases the callback reference and
is safe to repeat. Every host operation and peer operation that uses the host
returns a JavaScript error after close. Replacing a callback releases the old
reference. Constructor bind/address/settings errors and invalid connect
addresses also return JavaScript errors instead of aborting the process.
The harness clears its service timer and closes the active client on every
stop, including cleanup after a failed check. Callers must explicitly close
hosts; this is not a replacement for a general native finalizer.

## Non-blocking service loop

Upstream `Host.service()` slept 10 ms on the Node.js main thread after every
call, even when it had just handled an event. On macOS that sleep often
stretched to ~50 ms, so the server handled at most one packet per sleep and
stalled HTTP and timers in the meantime. A Re-apply on a large area lock
(about 200 tile updates) took over ten seconds to reach the client.

The vendored `service()` now never sleeps and returns `true` when it dispatched
an event. The server drains up to 256 events per turn, yields with
`setImmediate`, and polls every 1 ms only while idle (about 2% CPU on an idle
M-series Mac). A packet handler that throws still stops the server with
status 1, as before, so a failed save never leaves players on unsaved state.

## Build and load

`npm ci` runs `npm run build:native` after installing the locked JavaScript SDK.
With lifecycle scripts disabled, run the build explicitly. Rust/Cargo and the
platform's native linker are required; the Rust host must match Node's platform
and architecture. macOS arm64 with Rust 1.95.0 has been exercised. Other targets
are not yet verified.

The [vendored sources](../vendor/README.md) retain their MIT licenses. Cargo
builds with `--release --locked`; its registry dependencies, target artifacts,
and the resulting `.node` binding live under ignored `runtime/native-build/`.
The first build needs registry access. After populating that cache:

```sh
npm run build:native -- --offline --force
```

rebuilds with Cargo network access disabled. Without `--force`, an unchanged
source/toolchain fingerprint reuses the existing binding. Installing from a
fresh checkout still needs the locked npm and Cargo packages; this does not
claim that a fresh machine can bootstrap without those dependencies available.

`src/native-transport.mjs` loads the local binding and replaces the SDK's native
Host/NativePeer exports before Client construction. The server and headless
client both import this facade. JavaScript packet serializers are unchanged;
the installed npm native files and original game client remain unchanged.
A missing local binding produces an explicit build instruction instead of
falling back to the faulty binary. Future SDK upgrades require updating and
verifying the vendored source: the builder currently requires exactly 2.2.0.

## Checks

```sh
npm test
npm run test:integration -- --native-ports-only
npm run test:integration
```

The Node suite compiles and runs the actual Rust helper's tests. They exercise
all 65,536 random samples at port 65535 and representative samples at every
lower port against the original arithmetic. The focused native test uses ports
65534 and 65535 for authenticated login, fragmented world transfer, inventory
mutation and reliable request/reply. It also keeps closed wrappers reachable
while rebinding the same port 200 times, checks idempotent close, exercises
all host operations and peer methods after close, and verifies occupied-port,
invalid-address and invalid-settings errors are catchable. Those two explicit
edge ports must be free of other processes for the protocol check.
The full suite includes it after the gameplay regressions.

These are headless transport and gameplay checks. They do not verify client
rendering or audible playback, and they do not establish general transport
correctness outside the tested cases.

## Full regression follow-up after world-control commands

The full runner was restarted at `6e68ddf`. Its older combined scenario retained
avatar positions from distant pickup and Door Mover checks while attempting
unrelated tile interactions. The server correctly rejected those actions under
normal reach limits. The runner now explicitly moves the avatar into range for
paint, distant Water Bucket use, World Lock/entrance relocation and the following
seasonal tree scenario. Dirt placement is checked for the actual foreground ID,
so a denial resynchronization cannot masquerade as successful setup.

The latest rerun passed 21 native groups, including those corrected scenarios,
then stopped at the older spray fixture's distant tile interaction (item 3400,
tile 12,2). This is an incomplete full regression, not a green-suite claim.
The failed isolated fixture and log remain available for continued diagnosis:
`/tmp/growtopia-full-controls-regression-4.log` and
`/var/folders/9s/7psmwt5j7w7c0j7nkrql8gfw0000gn/T/growtopia-protocol-DWhDhs`.
No production reach limits were relaxed. Dedicated reach tests remain separate.

A subsequent fixture-position pass reached **43 completed groups**. Targeted
consumables now approach their targets; fire checks stand above burning tiles;
Fire Hose, combustion, seasonal decorations after reconnect, and both gem-loot
and Gemmin' Juice restart cases explicitly restore normal interaction range.
This preserves all existing effect, consumption, reward, expiry and persistence
assertions without relaxing production range checks.

The latest full run stopped at the storage-owner rejection scenario's distant
Wrench request (tile 38,3 after login at the relocated Main Door). It has not
passed the complete suite. Continue from the failure recorded in
`/tmp/growtopia-full-controls-regression-8.log`; the preserved isolated fixture is
`/var/folders/9s/7psmwt5j7w7c0j7nkrql8gfw0000gn/T/growtopia-protocol-cSd6Z7`.
All servers launched for these runs have exited. No GUI or audio playback was used.

The next complete attempt reached **70 completed groups**. Storage access and
recovery protection, forging recipes and seasonal rejection, merged loot, Bunny
Egg growth/rewards, Guardian restrictions, owned locks, ordinary placement and
seed splicing now position the avatar within normal reach. Their original
inventory, packet, effect and restart assertions remain intact.

This attempt stopped in `runItemRecoveryChecks` on a distant punch after login.
Its log is `/tmp/growtopia-full-controls-regression-11.log`; the preserved fixture
is `/var/folders/9s/7psmwt5j7w7c0j7nkrql8gfw0000gn/T/growtopia-protocol-nEuoTd`.
The recovery fixture now approaches each lock/storage target, including the
full-backpack rejection after reconnect. The focused `--recovery-only` native
run passes, covering exact backpack credit, return effects, no ground loot,
repeat/full-stack rejection and persistence. All seven interaction-reach unit
tests pass as well. The full suite has not yet been rerun beyond that correction;
70 groups plus the focused recovery result is not a complete-suite pass.
Both test servers have exited. No production reach rule changed and no GUI or
audio playback was used.

A further fixture pass explicitly approaches targets in thirteen focused native
groups: placement protection, growth sprays, paints/glue, Door Mover, water/fire,
seed support, lock permissions, access removal, name colors, Ignore empty air,
Builder's Lock, mannequins and Display Blocks. All thirteen focused commands pass.
These checks retain their existing authorization, item conservation, failure
feedback, stale/replayed dialog and persistence assertions. Only test-avatar
movement changed; production reach and gameplay rules remain unchanged.

The combined rerun started with the first eleven of these corrections and logs
to `/tmp/growtopia-full-controls-regression-12.log`. Mannequin and Display Block
position fixes were added and independently verified after that run started.
The combined run completed **82 groups** before stopping at the old mannequin
fixture's distant clothing deposit. Its preserved fixture is
`/var/folders/9s/7psmwt5j7w7c0j7nkrql8gfw0000gn/T/growtopia-protocol-IVTJ6D`.
The subsequent focused mannequin and Display Block runs pass with the position
corrections now included here. A complete-suite pass remains unverified; the
next combined run must include those last two fixes. No GUI or audio playback
was used, and all test servers from this checkpoint have exited.

The following eight focused native groups also pass: text-tile access, ordinary
door access, password/Haunted Doors, vending ownership, vending purchases,
DigiVend upgrades, Display Shelves and Phone Booths. Shelf editors now explicitly
approach their target, including private/public/listed visitors. Password-door
configuration approaches the door again after cross-world travel. The vending
owner fixture expects the general out-of-reach rejection on the initial distant
Wrench request and verifies that no dialog opens and world/player saves remain
unchanged; the later distant-confirmation check still exercises the vending
handler's own distance rejection.

These runs verify stock/currency conservation, confirmations and replay
rejection, stored-item transfers, access rules, persistence and emitted feedback
packets. They do not verify rendered UI or audible playback. All eight native
processes exited successfully. No production gameplay rule changed in this
checkpoint. The latest completed full-suite attempt remains at 82 groups;
these focused passes must not be counted as a new complete-suite result.

Eleven additional focused native groups pass: provider punches, growth undo,
immature trees, chests, pickup access, mechanical interactions, weather punches,
default-weather migration, checkpoints, random blocks and Guardians. This
includes the catalogue sweeps for 132 toggle blocks, 44 fixed weather machines,
27 checkpoints and eight chest types. Provider, tree, chest, weather, random-block
and Guardian fixtures now approach their actual targets. Random-block request
barriers use reachable empty tiles so unrelated reach warnings cannot pollute
the assertion that native rolls emit no invented console text.

The Guardian full-backpack test previously assumed thirty rejected punches
would keep the initial damage alive. Capacity rejection deliberately does not
refresh shared damage, so the four-second Restore boundary could be crossed
inside that loop. The fixture now checks repeated capacity rejection within the
window, explicitly requires the capacity message, and retains the separate
Restore scenarios. Its restart editor and replacement placement also approach
their targets. Three focused auto-pickup transaction unit tests pass, including
the exact Restore deadline and unchanged damage clock/inventory.

All eleven native processes exited successfully; GUI/audio playback remain
unverified. Production rules were unchanged. These are focused results, not a
new complete-suite pass: the last combined run still completed 82 groups before
its recorded failure.

Playable handoff (September 23): six focused groups pass for local identities,
world chat, world powers, shared reset, shared checkpoints and player trading.
Four friend groups also pass (requests, menus, notifications and batch actions).
The shared-world fixtures explicitly move avatars near lock/crystal/checkpoint
interactions and restore their intended positions for item transfers. The
private-message focused run remains failing at a distant punch in its fixture
(`/tmp/growtopia-private-messages-audit.log`); it was not changed or claimed green.

At the user's request to round up a playable build, the combined run was
intentionally interrupted by terminating only its identified temporary server.
It had completed 84 groups and was entering the text-access fixture; its terminal
startup timeout is a consequence of that interruption, not an observed startup
regression. Log: `/tmp/growtopia-full-controls-regression-13.log`; preserved state:
`/var/folders/9s/7psmwt5j7w7c0j7nkrql8gfw0000gn/T/growtopia-protocol-LRxkIZ`.
The harness exited. The app/runtime overrides were rebuilt, signature and silent
launcher self-tests passed, and the existing user Applications copy was updated.
The focused `--launch-profile-only` native login test passes. The app and game
were not opened. This handoff does not establish complete offline parity.
