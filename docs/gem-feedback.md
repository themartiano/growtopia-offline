# Gem pickup sound and counter evidence

Checked September 21, 2026 without opening the game or playing audio. The installed
5.55 client remains a private read-only reference; no original assets or binary
extracts are committed.

## Implemented feedback

A successful ground-gem collection now emits one `audio/gem_pickup.wav` cue to the
collector after the journaled world removal and gem credit. Separate objects each
produce a cue, including rapid pickups; denomination affects the credited amount,
not the number of overlapping cues. Positive recycling rewards also emit this
cue after the atomic inventory/gem save, alongside the removal sound. Zero rewards,
regular Trash, ordinary item pickups, replay, rejection and failed saves produce
no gem cue. `feedbackSounds` suppresses it. The bundled cue is checked as RIFF/WAVE
without playing it.

## Counter investigation

For the pinned executable SHA-256
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`:

- The subtype-14 local-collector path calls the existing gem/item flight effect
  at `0x1007f982c`, then adds the object's count to the actual client balance.
- It emits `OnGemsCountChange` at `0x1007f98cc`. The modern HUD callback at
  `0x10040fe0c` forwards the signed amount to `0x100740d0c`.
- That function loads the displayed count at `0x100740d20`, adds the full amount
  at `0x100740d24`, stores it at `0x100740d28` and invalidates `PlayerInfo` for
  rendering. No sound or gradual-count timer appears in that callback. The
  installed `WorldUI.rml` binds its gem text to `PlayerInfo.gemsCount`.
- `OnSetBux` still contains a legacy `RenderBux` flag/reset path. That alone does
  not establish a modern HUD animation switch, so its second argument is not
  repurposed based on guesswork.

Counter behavior is therefore unchanged: native credit per collected object,
followed by the authoritative total. Several pickups can create successive
visible increments. This does **not** implement or establish a smooth tween for
one large reward. Actual visual timing and audible playback remain unverified
while GUI testing is paused.

## Validation

`--gem-feedback-only` uses the real local server and native ENet transport with
throwaway saves: 1/5/10/50/100 denominations, burst pickups, exactly one collector
cue, no observer cue, ordinary items, replay, mute, overflow, login silence and
restart persistence. An injected journal-write failure follows the existing
fail-stop path; restart verifies no credit, object removal or cue was published.
The recycling and gameplay-feedback suites cover zero and positive recycling
rewards respectively. Unit tests pin the private-client callback instructions
and the sound-file container signature.
