# Working preferences

- Commit meaningful, tested checkpoints. Keep unrelated changes out of commits.
- Prefer headless protocol, serialization, persistence and gameplay tests.
  GUI tests against the real client (with audio) are allowed again as of
  December 2026. Drive the client in-process with an injected helper
  (`GROWTOPIA_OFFLINE_EXTRA_DYLIB`) rather than asking for the screen to be
  unlocked.
- Keep original game assets, item databases, runtime credentials and
  player/world saves out of Git. The installed client is a private read-only
  reference for interoperability.
- The project targets a public GitHub release: player-facing text should be
  plain and friendly, and docs must not contain personal paths or names.
