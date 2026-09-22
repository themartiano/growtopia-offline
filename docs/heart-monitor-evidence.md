# Heart Monitor evidence and remaining gaps

Checked 2026-09-22. The [wiki](https://growtopiawiki.com/index.php?title=Heart_Monitor&oldid=40905)
describes a monitor linked to the player who places it, online status and beeping,
a maximum of 32 per world, permanent/seedless pickup and directional placement.
Hardness is 8 Fist / 6 Pickaxe hits, with damage healing after three seconds.
The wiki says updates take time but gives no exact interval.

## Native format and presentation

Private v5.55 universal executable SHA-256:
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
ARM64 slice SHA-256:
`8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.
The client was read without running it. No executable or assets are committed.

- Item type 46 constructor selects extra discriminator 11 at `0x100aa3f6c`.
- Extra-11 codec dispatches to `0x100aa1158`, transfers the u32 owner at internal
  offset 0x0c, advances four bytes at `0x100aa1e34`, then serializes the string
  at internal offset 0x28 via `0x100b64314`. On the network this is a u16 UTF-8
  byte count followed by the display-name bytes. The independent
  [public world parser](https://github.com/badewen/Growtopia-Things/blob/94574a38171de86125f831159bb761e9afc9f50c/parsers/world_parser.ksy)
  agrees: `user_id: u4`, `grow_id: gt_str`.
- Native status text at `0x1009b6344` uses that display name. The branch at
  `0x1009b639c` tests tile flag 0x40: set selects Online, clear selects Offline.
- The type-46 renderer table entry resolves to `0x100b3c3f4`. It chooses two
  animated frames per state using ON bit 6 and the native timer. Supplying the
  real item/flag allows the stock client to render those frames.
- The flipped tile for owner 17 / Alice is
  `d8040000000021000b110000000500416c696365` when offline. Its online flags are
  `6100` instead of `2100`. Optional parent bytes precede discriminator 11.

## Server behavior

Placement binds the authenticated local user ID and current display name. It
uses the existing owned-placement transaction, lock permissions, reach checking
and native material feedback. A 33rd monitor is rejected before inventory debit;
creative rectangle edits respect the same world cap, counting other owners too.
Normal breaking returns the item through the existing permanent-item path.
Re-placement binds the new placer rather than retaining the old link.

Saved data contains identity and name, never authoritative online state. Full
maps and tile updates project live account presence into flag 0x40 without
mutating the world. A one-second occupied-world refresh broadcasts only changed
monitor bytes. The account remains online in another world or the lobby. Login,
logout and display-name edits update the projected state; restart cannot retain
an old online flag. Known account names are cached from profiles and refreshed
from active sessions. External offline profile-file edits while the server is
running are not watched; restarting reloads them.

The one-second refresh is a local approximation, not a verified online delay.
The exact heartbeat sound trigger/cadence is still unresolved. The inspected
renderer branch does not itself issue sound; the presence of a `beep.wav` asset
alone does not prove its use here. No guessed heartbeat loop was added. Status
labels, animation and audible results have not been verified through the GUI.
This is core placement/presence support, not complete audiovisual parity.

## Restoration and verification

The original 18 placements are restored in PARKOUR (4), BRETZRAEI (12) and
MONEYCHANGER (2). Original owners are absent from planner data, so monitors link
to the selected import owner, as the imported locks do. Only unchanged recorded
Television placeholders qualify. Exact backups are retained under ignored
`data/planner-restoration-backups/`; repeat runs preserve later monitor edits.
The backup diff verifies only those IDs and extra records changed, with START
and every unrelated world byte-identical.

1,107 unit tests pass. New checks cover literal network framing, Unicode byte
length, optional parent alignment, facing, persistence, offline restart flags,
nonmutating presence projection, 8/6 hits, multi-owner/bulk placement limits,
all 18 source placements, restoration safeguards and native executable evidence.
`--heart-monitor-only` passes silent native ENet checks for placement, shared
presence, names, lobby/cross-world state, disconnect/reconnect/restart, private
visitor protection, permanent pickup with Fist/Pickaxe, world cap without debit,
failed-save publication ordering and atomic journal recovery. All 16 imported
world entry/restart/menu checks pass. No GUI or audio engine was launched.
