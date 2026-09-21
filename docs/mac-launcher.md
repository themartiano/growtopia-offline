# Native Mac launcher

Open **Growtopia Offline.app**, choose a player or type a new local handle, and
click **Play**. A native AppKit window replaces the Terminal and AppleScript
picker for this path. No game starts merely by opening the launcher.

- The last selected player and optional mute setting are remembered.
- Existing player identities, inventories and world saves stay in this project.
- Play runs the existing `run-offline-lab.sh --profile NAME` in the background.
  It owns the exact server/client processes and retains existing loopback-only
  isolation, executable-hash checks and patch authentication.
- Closing the game ends its server session. Stop or Quit asks the runner to
  terminate both children through its existing shutdown traps. Closing only
  the launcher window does not stop play; clicking its Dock icon reopens it.
- A port conflict is shown in the window without killing the other session.
  Other failures are reported in the window; Show Logs reveals the launch and
  server logs in Finder. Completion does not activate the launcher or steal focus.
- Player handles are passed as separate process arguments, never shell source.
  The underlying profile selector still validates and canonicalizes the handle.

## Build and installation

`npm run build:app` compiles `native/offline_launcher.swift` with the installed
Command Line Tools, creates the app in the project root, generates an original
icon without using game assets, builds the existing runtime overrides, ad-hoc
signs the bundle and performs silent checks. The `.app` and compiler outputs
are ignored by Git. The source and build script are tracked.

The bundle records this workspace's absolute path and the Node executable in
Info.plist. Its environment supplies Node's directory and the Command Line
Tools explicitly, so Finder launches do not depend on Terminal shell setup.
This does not change the system's selected Xcode installation or accept its
license. Rebuild after moving the workspace or removing the configured Node
installation, then replace any installed copy. Routine server changes take
effect on the next Play without rebuilding the launcher.

This is a launcher for this prepared Apple Silicon Mac, not a distributable
standalone game. It requires macOS 13+, the existing installed game, local
catalog, Node dependencies and profile setup described in README. Copying it
to another Mac alone does not supply those dependencies.

## Silent validation

The built executable supports `--self-test` and `--check-installation` before
creating NSApplication. Self-tests run a temporary harmless shell fixture and
verify player validation, paths containing spaces, separate arguments, mute
environment, duplicate-start rejection, graceful termination, restart and
nonzero exit codes. Installation checks validate the configured paths and read
the real local-player list without creating profiles or starting a server.
The build also checks the Info.plist and code signature.

No game or launcher window was opened during development; visual layout and
real-client focus behavior have not been GUI-tested, per the user's request.
