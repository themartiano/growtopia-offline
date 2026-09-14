# Working preferences

- Commit meaningful, tested checkpoints. Keep unrelated changes out of commits.
- Keep development silent and in the background. Do not launch, focus, or play
  audio from the Growtopia GUI unless the user explicitly asks. Use headless
  protocol, serialization, persistence, and gameplay tests by default.
- Keep original game assets, runtime credentials, and player/world saves out of
  Git. The installed client is a private read-only reference for interoperability.
