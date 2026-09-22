# Sungate evidence and limits

Checked 2026-09-22 against the [Sungate wiki](https://growtopiawiki.com/index.php?title=Sungate&oldid=41717)
and [Obelisk wiki](https://growtopiawiki.com/w/Obelisk) (public wikitext API).
A Sungate is a non-solid portal requiring seven simultaneously active Obelisks.
Punching an Obelisk activates its light/sound for 15 seconds. The pinned
catalogue agrees: Obelisk animation 15,000 ms, `audio/obelisk.wav`; Sungate
`audio/sungate.wav`, 20 Fist / 15 Pickaxe hits and two-second damage healing.
Obelisks take 10 Fist hits.

## Native evidence

The private v5.55 executable was read without launching it. SHA-256:
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
No original assets are committed.

- The constructor table at ARM64 `0x1012be3e2` maps type 43 to
  `0x100aa3ac0`, which assigns Door discriminator 1. Type 11 has no extra.
  Sungates therefore use the established label-string/flags Door codec;
  destinations and IDs remain server-side fields.
- Type-8 handler `0x100aaae94..0x100aaaeb4` invokes the ordinary hit routine.
  At `0x100a8f1f0..0x100a8f25c`, type 11 checks its existing animation
  deadline, starts only when idle, flips ON and adds catalogue animationMs.
  `0x100a8f374` treats equality as busy. Hits during the timer do not refresh it.
- `0x100b3b38c..0x100b3b400` counts item 974 with positive animation time
  remaining. `0x100b3c59c` selects Sungate frames at count >=7, and opening
  uses its catalogue audio. `0x1009b54b0..0x1009b54c4` allows native portal
  contact at count >6. More than seven also works.
- Full tile reads invoke initialization at `0x100a8e3a0..0x100a8e3bc`;
  `0x100a8cc14` resets the animation clock. Type-8 packets with netID -1
  still invoke the hit handler, without the avatar-specific branch
  (`0x1007f8c14`, `0x1007f9a0c..0x1007f9a5c`). This supports zero-damage
  replay on late join followed by a tile update at the original expiry.

## Local behavior and verification

Timers are shared by players in an occupied world. They are never saved and
reset on server restart, world reset or vacancy. Replacing a tile invalidates
its timer. Gate entry validates actual avatar overlap, active count and source
lock access before EXIT, fallback or cross-world loading. Locked-world visitors
may activate Obelisks without damage; only players with build access damage
or destroy them. That public-use policy is a local reconstruction of the puzzle,
not an online permission transcript.

Late join replays active effects without damage; expiration updates end them at
the original deadline. Full tile updates re-arm effects if necessary, without
extending the authoritative countdown. This can restart the local sound/visual
phase on join or a tile update; exact online phase synchronization is not claimed.
Native animation/audio dispatch was inspected and packets were tested, but no GUI
or audio playback verification was performed. No duplicate guessed sound is sent.

Seven focused unit tests cover framing, hardness, deadlines, count, contact,
permissions, editing, saved data, replay packets, source restoration and pinned
native instructions. The native multiplayer regression covers actual timed expiry,
late joins, duplicate/remote hits, six/seven thresholds, private/public gates,
restart, ten-hit Obelisks and twenty-hit Sungates. All 16 imported-world native
entry/restart tests pass.
