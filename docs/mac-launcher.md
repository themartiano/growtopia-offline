# Mac launcher

`native/offline_launcher.swift` is the AppKit app players double-click. It
prepares the first run, starts the server and the official client together,
and stops both when the game closes.

## What Play does

1. Checks where the app runs from. A copy still inside the Downloads
   quarantine (App Translocation) is refused with instructions to move it to
   Applications. The app removes its own quarantine attribute after the first
   approved launch.
2. Finds Growtopia (`tools/find-growtopia-client.sh`: `GROWTOPIA_CLIENT_APP`,
   `/Applications`, `~/Applications`, `~/Downloads`, then Spotlight). If it's
   missing, it offers a link to growtopiagame.com.
3. Runs `tools/setup.mjs`, which downloads and verifies the item database once.
4. Starts `tools/run-offline-lab.sh` (or `--lan` when hosting, or
   `tools/join-lan.sh` when joining). The runner owns the server and client
   processes and tears both down if either exits.

Exit code 48 means another session holds the ports, 77 means macOS blocked
`Growtopia.app` from launching (Gatekeeper/quarantine), and 78 means the
installed client isn't a supported build. All three are shown as plain messages
(and 77 offers buttons to reveal `Growtopia.app` or open Privacy & Security).
Closing the game normally (exit 0) quits the launcher too. Any other exit leaves
the window open with a pointer to the logs.

## Window and menu

- **Play / Stop**, a status line and a spinner.
- **Let friends on my network join** (remembered) hosts a LAN session. Once
  it's running, **Copy Invite** copies `growtopia-lan://<ip>/<capability>`.
- **Join a Friend…** takes an invite (pre-filled from the clipboard when it
  holds one).
- The app menu adds **Show Logs**, **Show Saved Data** and **Reset a GrowID
  Password…** (runs `tools/growid.mjs reset-password`, shows the new password
  and copies it).

## Packaged and development builds

| | Packaged (`tools/build-release.sh`) | Development (`npm run build:app`) |
| --- | --- | --- |
| Code | `Contents/Resources/app` | this checkout (`OfflineProjectRoot` in Info.plist) |
| Node.js | bundled `Contents/Resources/node` | the `node` that built it (`OfflineNodePath`) |
| Data | `~/Library/Application Support/Growtopia Offline` | the checkout (`data/`, `runtime/`) |
| Logs | `~/Library/Logs/Growtopia Offline` | `runtime/` |

`GROWTOPIA_OFFLINE_HOME` overrides the data folder for either build, and logs
then go to its `logs/` folder.

## Checks without a window

- `--self-test` runs a harmless shell fixture through the process code:
  invite parsing, paths with spaces, the home environment, duplicate-start
  rejection, graceful shutdown, restart and exit codes.
- `--check-installation` verifies the bundled files and Node, and reports the
  client it finds.
- `--make-icon PATH` renders the original icon (no game artwork).

The release build runs all of these and verifies the code signature.
