# Working preferences

- Commit meaningful, tested checkpoints. Keep unrelated changes out of commits.
- Keep development silent and in the background. GUI testing is currently paused
  at the user's request; previous GUI permission is no longer active. Do not launch,
  focus, or play audio from Growtopia until the user explicitly re-enables it. Use headless
  protocol, serialization, persistence, and gameplay tests by default.
- Keep original game assets, runtime credentials, and player/world saves out of
  Git. The installed client is a private read-only reference for interoperability.
