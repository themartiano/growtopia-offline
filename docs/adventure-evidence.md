# Adventure pickups and Angry Adventure Gorilla

## Sources and limits

Checked 2026-09-22. The [Gorilla wiki page](https://growtopiawiki.com/w/Angry_Adventure_Gorilla)
(revision 119178) specifies contact death, feeding a carried Adventure Banana by
punching, ten seconds to pass, and 5 Fist / 4 Pickaxe hits. The
[Banana page](https://growtopiawiki.com/w/Adventure_Item_-_Banana) (revision 53349)
specifies punch collection and loss on leaving the world. The pinned catalog
identifies all seven adventure collectibles and the Crystal Goblet's loss on
death. No permanent backpack banana is accepted as a quest banana.

The native protocol and item identities below are verified from the read-only
private v5.55 ARM64 client. The five-slot capacity comes from its controller.
One carried instance per item kind, the full-slot rejection policy, and Gorilla
feeding being private to the feeding player are local adventure compatibility
policies; an online multiplayer observation has not independently confirmed
those edge cases. Other players' sources/progress must not be overwritten by a
quest interaction. GUI appearance and audible playback remain untested at the
user's request. No new speculative sound file is sent: native adventure pickup
packets invoke the client's own effect path.

## Native evidence

Universal executable SHA-256:
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
ARM64 slice:
`8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.
The optional native-byte unit test skips only when that private reference is
absent; none of its assets or binary contents are committed.

- Constructor table `0x1012be3e2` sends type 45 to no-extra return
  `0x100aa42c0`. Gorilla 4712 is an ordinary eight-byte tile. Its placement
  special case at `0x100acf548` sets ON (`0x40`).
- The punch handler excludes Gorilla at `0x100a8f1b0`; at `0x100a8f1bc` it
  excludes adventure collectibles from type-31 generic toggle behavior. They
  can receive native punch damage without toggling shared quest state.
- Membership function `0x1009fb5b4` recognizes 1694, 1696, 1698, 1700, 1702,
  4716 and 4738. The controller keeps five source-tile pointers.
- Packet dispatch table `0x1012b8f8c`, indexed by subtype 35, resolves to
  `0x1007f84b8`, which calls `0x1007ff10c`. For mode zero, wire byte 7 is mode,
  offset 8 is slot, offsets 48/52 are source coordinates. Slot -1 resets all;
  an out-of-world source clears one slot.
- Slot setter `0x1009fb708` clears the previous source's ON bit, sets the new
  source's ON bit, invokes effect 44 and the native pickup visual path. It does
  not remove a source from the shared world or alter backpack inventory.
- Gorilla punch at `0x100816910` checks ON and carried item 1700, then invokes
  `0x100803124`, which sends subtype 7 with coordinates. The ordinary fist
  request can follow, so the feeding handler is on subtype 7 rather than
  guessing a second inventory activation or consuming twice.

## Implemented behavior

Adventure state lives only on the connected session. All seven collectible
sources can be punched by visitors, including in privately locked worlds;
build permission is still required to damage the source. Carried items use
native slots and survive ordinary death, except the Crystal Goblet. World exit,
world changes and reconnect reset this state. Removing a source invalidates the
slot; unrelated edits preserve its private ON projection.

A carried banana is consumed once to put the selected Gorilla into its eating
state for ten seconds. This changes its projected tile, collision-aware ground
pickup, and contact hazard only for the feeder. The saved Gorilla remains ON.
A server timer publishes the rearmed tile and checks a stationary overlapping
player at expiry. Other players remain subject to the active hazard. Destroying
the Gorilla invalidates its timer. Normal 5/4-hit block destruction uses the
existing permission, damage, loot and persistence paths.

This does not claim full adventure gameplay: Gateway To Adventure requirements,
Brazier/Barrier, Pedestal/Idol Gate, Tomb Robber/Tomb Gate, adventure timing and
reset objects still need their own behavior. Existing generic placement of some
of these items is not evidence of gameplay parity.

## Verification

- 1,093 unit tests pass, including all-seven pickup membership, five-slot bounds,
  no shared mutation, exact deadline, separate-player hazards, source
  invalidation, goblet death, native bytes, sanitizer and planner restoration.
- `--adventure-only`: two silent native ENet clients verify owned placement,
  private visitor collection, native slot packets, backpack separation, goblet
  death, rejected distant feeding, independent hazards, actual ten-second
  expiry, stationary expiry death, gems picked through the fed tile, background
  update projection, source removal, five-hit destruction, exit and restart.
- Existing mechanical interactions and all 16 imported world entry/restart
  regressions are run separately. No GUI/client launch or audio playback.
