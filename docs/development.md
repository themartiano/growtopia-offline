# Development

How to run Growtopia Offline from source, test it and make a release. For
playing, see the [README](../README.md).

## Requirements

- Apple Silicon Mac, macOS 13+, Xcode Command Line Tools (`xcode-select --install`).
- Node.js 22 or newer.
- Rust (via [rustup](https://rustup.rs)) for the patched ENet transport.
- Growtopia 5.62 in Applications, for playing and GUI checks.

## First setup

```sh
npm ci                                  # also builds the native transport (Rust)
npm run setup -- --with-test-fixtures   # item databases: 5.62 to play, 5.33 for tests
```

If lifecycle scripts are disabled, run `npm ci --ignore-scripts` and then
`npm run build:native`. Once Cargo's dependencies are cached,
`npm run build:native -- --offline --force` rebuilds without network access.

## Run from source

```sh
npm run play            # server + official client, saves in ./data
npm run play -- --lan   # also accept LAN players; prints the invite
npm run build:app       # a development launcher app that runs this checkout
```

`npm start` runs only the server (ENet on 127.0.0.1:16999, login web server on
:17000). `tools/launch-original-client.sh` starts the client against it.

## How it fits together

- **`native/offline_override.c`** is injected into the official client with
  `DYLD_INSERT_LIBRARIES`. It checks the client's code signatures and exits with
  status 78 on any build it wasn't verified against. It points the client's
  server address and login web view at the local server, proves the launch to
  the server with a one-time capability, and leaves the files on disk
  untouched. The client also runs in a macOS sandbox profile
  (`tools/client-loopback.sb`) that allows network access only to the chosen
  server.
- **`src/server.mjs`** is the game server: ENet game protocol, the login web
  server, worlds, inventory and every gameplay system in `src/`.
- **Login** mirrors the real game. The client's login web view shows
  `src/login-page.mjs`. Registering or logging in returns a JSON result that the
  client turns into a token. The token's first ENet login is handed off with
  `OnSendToServer`, like a sub-server redirect, which makes the client save it,
  so later launches log in automatically through `/player/growid/checktoken`.
  Accounts are in `data/growid-accounts.json`: scrypt password hashes and
  SHA-256 token digests, with mode 0600 (`src/growid-accounts.mjs`).
- **`tools/prepare-client-home.mjs`** seeds the client's private `save.dat`, so
  it skips the age prompt and rules screen. The client runs with its own home
  folder (`CFFIXED_USER_HOME`), so the player's real Growtopia settings are
  never touched.
- **Gameplay notes** for each system are in the other files in `docs/`, and
  [implementation notes](implementation-notes.md) has the long-form history.

## Tests

```sh
npm test                                   # unit tests (node --test)
npm run test:integration                   # every headless protocol group (under an hour)
npm run test:integration -- --list-checks  # the filters for running one group
npm run test:integration -- --growid-only
npm run test:lan                           # LAN admission through a real interface
```

Integration tests start real servers on ephemeral ports with temporary data
folders, connect headless ENet clients, and never open the game. Some tests
compare against downloaded third-party files and skip when they're missing:
the planner presets (`npm run worlds:import -- --download`) and a private copy
of the reference client (`GROWTOPIA_REFERENCE_APP`, default
`~/Downloads/Growtopia.app`).

## Environment variables

| Variable | Effect |
| --- | --- |
| `GROWTOPIA_OFFLINE_HOME` | Data folder (`data/`, `runtime/`). Default: the checkout, or `~/Library/Application Support/Growtopia Offline` for the app |
| `GROWTOPIA_OFFLINE_LOG_DIR` | Where the runner writes `server.log` |
| `GROWTOPIA_CLIENT_APP` | Path to `Growtopia.app` when it isn't found automatically |
| `GROWTOPIA_OFFLINE_ITEMS` | Force an item database version (`5.62`, `5.33-osx`) |
| `GROWTOPIA_OFFLINE_SILENT=1` | Start the client with FMOD's no-sound output |
| `GROWTOPIA_OFFLINE_DEBUG=1` | Log the login page's form field names and requested name |
| `GROWTOPIA_OFFLINE_EXTRA_DYLIB` | Inject an extra diagnostic library into the client |

## Supporting a new client version

The override pins function signatures, not addresses, so small client updates
often still work. When the client is rejected (exit 78), find the changed
functions in the new binary, update the signatures in
`native/offline_override.c`, and check the protocol version and the
`OnSetBux`/variant layouts the server sends (`src/gems.mjs` is an example of a
5.62 change). Then add the new item database to `src/item-database.mjs`.

## Release

```sh
./tools/build-release.sh [VERSION]
```

This builds the native pieces, downloads the official Node.js runtime (checked
against nodejs.org's SHA-256 list), installs the production dependencies as
locked, builds the launcher and its icon, ad-hoc signs the bundle, runs the
launcher's self-test and installation check, and writes
`dist/Growtopia-Offline-<version>-macOS-arm64.zip`. Pushing a `v<version>` tag
also runs `.github/workflows/release.yml` to build and publish the release zip
and its SHA-256 checksum automatically. The app contains no game files: players
need their own Growtopia, and the item database is downloaded on first launch.

## Rules for contributions

- Never commit game assets, item databases, client binaries, credentials or
  player/world saves. `data/`, `runtime/` and `dist/` are ignored.
- Keep checks headless where possible. GUI checks run against the real client
  with an injected helper (see `GROWTOPIA_OFFLINE_EXTRA_DYLIB`).
