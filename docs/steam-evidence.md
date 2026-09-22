# Core steam evidence and remaining gaps

Checked 2026-09-22. The [Steam Gear wiki](https://growtopiawiki.com/index.php?title=Steam_Gear&oldid=88115)
describes ordinary steam conduction, directional placement, seven Fist/six
Pickaxe hits and eight-second damage restoration. The
[Steam Tubes entry](https://growtopiawiki.com/index.php?title=Steam_Tubes&oldid=87261)
specifies straight, then right, then left routing and a 99-conductor limit.
[Steam Stompers](https://growtopiawiki.com/w/Steam_Stomper) emit below on contact;
[Steam Doors](https://growtopiawiki.com/w/Steam_Door) can be opened by steam
without build access and kill a player caught when closing.

## Native evidence

Read-only private v5.55 executable, never launched for this work. Universal
SHA-256 `f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`;
ARM64 slice `8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.
No game assets or executable are committed.

- The constructor jump table at `0x1012be3e2` routes item types 69 and 70 to
  `0x100aa42c0`, the no-extra epilogue. A flipped Gear is the ordinary eight-byte
  tile `ba0c000000002000`. Organ/Engine constructors require separate extras.
- Steam network type 32 dispatches through `0x1007f865c` to `0x1007fdefc`.
  Its handler reads action at inner offset 3 and tile coordinates at 44/48
  (full packet bytes 7 and 48/52). Action 0 emits down; action 16 emits up.
  Door action 4 sets ON/passable; action 5 clears it. The latter mapping follows
  native collision/state code, despite inconsistent ON/OFF wording on the wiki.
- Stomper contact at `0x1009b6c24` and Revolver contact at `0x1009b6cfc`
  test animation availability and send subtype 7 through `0x100803124`.
  Animation duration comes from ItemInfo offset 0x13c and sound from its string
  at 0x120. The private catalogue supplies 2,000 ms and `audio/hiss2.wav` for
  both sources; Steam Door supplies `audio/hiss3.wav`. Native steam packets
  invoke this feedback without a duplicate generic server sound.
- Pulse creation at `0x100a88728` uses fifty slots, replacing the least-lived
  pulse when full. Current protocol lifetime is 100 steps, including the first
  source step. Update at `0x100a879ac` caps catch-up at one second, steps every
  100 ms and creates native travelling particles. Direction bytes at
  `0x1012bdad0` represent right/down/left/up.
- Ordinary routing at `0x100a88500` chooses straight, right, then left without
  splitting or reversing. Special branches from `0x100a881d0` route both
  Crossover facings, horizontal/up/down Funnels and Crank axes. Crank OFF allows
  vertical flow; ON allows horizontal. Punch at `0x100a8f170` XORs flag 0x40
  and continues normal block damage.

## Implemented behavior

Audited type-69 support covers Gear, Tubes, Piston, Lifter Piston, Bellows,
Riser Bellows, Funnel, Funnel Up, Funnel Down, Crossover and Crank. Steam Pipe
and Door join the routing graph. Valve, Collector and Scrambler remain rejected
by placement until their stateful routing is implemented.

Server source requests require avatar overlap and respect the catalogue cooldown.
Sources are public mechanisms even in owned areas. Cranks reuse normal lock,
public-use, editing, break-damage and recovery rules. A pulse follows current
tiles, stops at removed conductors and terminates after toggling a Steam Door.
Door changes are saved before native packets are broadcast. Closing checks all
overlapping avatars, including stationary ones, through normal death cooldowns.
Multiple players share one runtime per occupied world. Door and Crank flags
persist and appear in late-join maps. In-flight steam is transient and clears
when the world empties, resets or the server restarts. Newly emitted pulses
cannot advance through catch-up ticks preceding their creation.

## Explicit limits

This is core routing, not the entire steam family. Valve, Collector, Scrambler,
Organ, Vent heat, Engine fuel, Launcher charge/bounce, Lamp, Spikes and random
Sprocket production remain unfinished. The native routing graph includes more
devices than the current server graph. No speculative drop rate was added.

Contact validation checks overlap but does not independently reconstruct the
Stomper's downward jump. Travelling particles are initiated by native source
packets; an arriving player gets durable device state, not an in-flight pulse
snapshot. Client/server tick phases are not synchronized. Rendering, exact
timing and audible output remain unverified while GUI testing is paused.

## Restoration and tests

All 15 recorded Steam Gear placeholders were restored (UGLYCOMP 2, BRETZRAEI 13)
from checksum-pinned source layouts, preserving any source facing. Comparison
with exact ignored backups proves only those foreground IDs changed. All other
tiles, save fields and worlds, including START, stayed unchanged. A repeated
restoration changes zero tiles; edited placeholders are protected.

1,116 unit tests pass, including literal tile/packet bytes, routing priorities,
directional devices, cooldowns, lifetime/slot/catch-up limits, removal during
travel, persistence, restore safeguards and pinned native instruction bytes.
The silent native `--steam-only` suite verifies two-client source activation,
private-door use/crushing, remote/replay rejection, late join and restart,
Crank permissions/editor, Gear facing/seven-hit break, interrupted paths and
failed-save publication ordering. The 127-item mechanical regression and all
16 imported-world entry/restart/menu checks also pass. No GUI/audio was launched.
