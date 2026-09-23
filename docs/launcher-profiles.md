# Choosing a local player

Running `./tools/run-offline-lab.sh` or `./tools/launch-original-client.sh` opens
a native macOS picker before the original client starts. Choose an existing
local handle, or **Create New Profile…** and enter 1–32 letters, digits,
underscores or hyphens. Invalid names can be corrected in the dialog. Cancel
exits without launching the client or allocating a profile. The one-command
runner also stops the server it just started when selection is cancelled.

Choose a known handle without the picker:

```sh
./tools/run-offline-lab.sh --profile BuilderTwo
# Or, with a separately started server:
./tools/launch-original-client.sh --profile BuilderTwo
```

For an isolated server state directory, use matching paths:

```sh
node src/server.mjs --state-dir /tmp/growtopia-session
./tools/launch-original-client.sh --state-dir /tmp/growtopia-session --profile BuilderTwo
```

Listing is read-only and does not open a window:

```sh
node tools/select-local-profile.mjs --list
node tools/select-local-profile.mjs --state-dir /tmp/growtopia-session --list
```

The **Growtopia Offline** app also has **New Player…** and **Delete Player…**
buttons. Deletion asks for confirmation, archives that player's saves under
ignored `data/deleted-players/`, and leaves shared worlds intact. Reusing the
name allocates a new user ID, so old lock ownership cannot silently transfer.
Account management is disabled during the app's own game session. The command
line equivalent is `node tools/manage-local-profile.mjs --create NAME` or
`--delete NAME`; `--state-dir DIR` targets an isolated directory.

The picker lists stable local handles, preserving their saved spelling.
Case-insensitive selection resolves to the same player. An empty registry offers
`OfflineScientist`, which binds the legacy player files as user ID 1 on its first
login. New handles allocate a separate player only when login succeeds. A handle
already connected is rejected; changing the stale name in the client's login
cannot switch a profile selected by the launcher.

The launcher exports the selected handle to the private native override. Its
patch-ready request validates the ASCII name and sends it alongside the existing
private proof. The server binds that name to the one-use launch ticket and
copies it into the admitted connection before rotating the proof. Invalid or
replayed proofs cannot change a pending selection; expired selections cannot be
consumed or leak into a later unselected ticket. Profile selection does not
extend the ticket's lifetime: the picker runs before the native patch proof is
issued. Launches without the profile header retain native `tankIDName` selection
for headless tools and older local launchers.

The original executable remains read-only, under the existing loopback network
sandbox and exact-build check. Selection does not patch the client's save file.
The server uses the selected identity even if the client's synthetic refresh
record still names the previous player, and sends its canonical handle through
`SetHasGrowID`. Server inventories, gems, clothes and other player state remain
isolated. The original client's own global preferences still use their normal
location, so this feature does not provide isolated client preference files.

The picker uses StandardAdditions' `gtqp/chlt` and `syso/dlog` AppleEvent commands
and their dictionary parameter codes, with names passed as separate arguments.
Compilation is tested on macOS without showing a window. Unit tests cover
argument validation, stable casing, cancellation without file creation, literal
arguments, and proof binding/expiry/replay. `npm run test:integration --
--launch-profile-only` drives the real HTTP proof and native ENet connection
through stale-name overrides, simultaneous profiles, duplicate rejection, new
profiles, malformed headers, inventory separation and restart.

Rendered picker dialogs and a complete original-client launch with a selected
profile remain unverified: the Mac was locked during implementation. No GUI was
launched or sound played during this checkpoint.

Checkpoint validation: all 870 unit tests pass, including native picker
compilation, and the native launch-profile, local-identity and probe-logging
groups pass. The override builds with warnings treated as errors. The full
regression suite now contains 110 native groups; a complete 110-group run was
not repeated for this checkpoint.
