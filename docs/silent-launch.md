# Optional silent client launch

GUI testing is paused at the user's request. Use headless tests until explicitly
re-enabled. The following option is available for the user to launch manually:

```sh
GROWTOPIA_OFFLINE_SILENT=1 npm run play
```

The normal launcher still checks the exact inspected executable, uses the
loopback-only network sandbox, and requires its one-use patch proof. When the
environment variable is `1`, it also builds and injects `offline_audio.c`.
Unset or `0` retains the original audio path. Other values are rejected.

The installed client imports FMOD 2.02's `System::setOutput` and `System::init`.
The optional library interposes both entry points and selects the documented
`FMOD_OUTPUTTYPE_NOSOUND` value (2). It also selects no-sound immediately before
initialization, so implicit/default initialization cannot open an audio device.
If selecting that output fails, initialization returns the error instead of
falling back to audible output. Calls from the replacement image resolve to the
original functions, preserving FMOD's own return values and mixer lifecycle.

This is FMOD output suppression, not a replacement for effects or sound events.
The engine still loads sounds and advances its mixer. No system volume, saved
client volume, server setting, or file in the installed app bundle is edited.
The dylib is a private local build under ignored `runtime/native/`.

FMOD documents this mode for keeping audio processing active without speaker
output: [FMOD staff explanation](https://qa.fmod.com/t/muting-a-sound-playing-while-playing-but-without-losing-the-data-flow/17516/2)
and [output selection](https://qa.fmod.com/t/disable-fmod-in-unity-server-build/17197/7).
The imported entry points and the bundled library's 2.02 version check were
inspected read-only before implementation.

## Verification on 2026-09-15

- All 874 unit tests pass. The new native test compiles the shim and a small
  executable against the installed private FMOD library, without opening a GUI.
- Without injection, explicit output selection is preserved. With injection,
  both pre-init and later attempts to select another output resolve to no-sound.
  Real initialization, mixer updates and release succeed. The baseline also
  switches to no-sound before initialization, so neither test opens speakers.
- A manually authorized original-client session used isolated temporary saves.
  Its log confirmed the loopback patch proof and silent FMOD initialization.
  Moving the gray startup window to the other display made the start screen
  render. That client exited before login/gameplay verification completed.
- GUI testing was then paused by the user. The test server was stopped and no
  gameplay, inventory dialogs, or audible-fidelity result is claimed from that
  short session. The previous 110-group native server regression remains the
  gameplay evidence; this change does not modify server behavior.

Always use the offline launcher for an authorized game test. Selecting a stopped
app through the desktop-control API can launch it directly, bypassing the local
launcher configuration; inventory discovery should be used before binding it.
