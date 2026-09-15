# Backpack capacity and native version 1

The previous runtime advertised 500 backpack slots in both inventory send paths
(`sendInventory` and world entry in `src/server.mjs`). Actual admission was limited
to 250 distinct item entries by `MAX_LEGACY_INVENTORY_ENTRIES` in
`src/sandbox-protocol.mjs`. A player could therefore reach the server limit while
the client still advertises additional slots.

The previous `makeInventoryData` emitted version 0: one version byte, four capacity
bytes, then a one-byte entry count. That count cannot encode 500 occupied slots.
The admission limit is deliberate protection against that serialization limit;
raising it alone would overflow the field and is not a valid fix. The default
capacity and both explicit server call sites currently pass 500.

Before implementing native backpack expansion or the `/status` backpack-slots
field, establish the installed client's larger-count inventory format. Implement
and test that format if supported; otherwise expose the actual supported capacity
consistently and retain larger backpacks as an explicit interoperability gap.
Tests must include entry counts crossing 255, equipped flags, final-slot grants,
drops/collection/trade/recovery when full, and save/reload without truncation.
Do not silently discard saved items when changing the advertised capacity.

The pinned GTPS3 `/status` reports `inv.size() - 1` as backpack slots
([World.h line 8915](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L8915)).
Its inventory includes empty entries: the initialization loop at line 17370 fills
unused slots with `{0,0}`. Copying that formula onto this project's sparse Map
would incorrectly report occupied item types as backpack capacity. The local
status implementation must use capacity, not Map size minus one.

This is a confirmed code-level gap. No GUI was launched or save modified during
the investigation. Runtime correction is pending completion of the full native
regression running against checkpoint `3f81d4b`.

## Larger-count format established

Pinned GTopia
[PlayerInventory.cpp](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/Player/PlayerInventory.cpp#L34)
serializes a uint16 count for nonzero versions, retaining four bytes per item
(ID, amount, flags). Its SetVersion currently forces zero, so that source alone
was insufficient to establish compatibility with the installed client.

Read-only LLDB disassembly of the installed universal client (SHA-256
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`)
settles that question for its ARM64 slice:

- Tank subtype 9's jump-table entry resolves to `0x1007f8c34`; it obtains
  extended data and calls inventory serialization at `0x100a7e1c4` in read mode.
- The decoder reads the version byte, then four-byte capacity. At
  `0x100a7e270`–`0x100a7e284` it requires both a feature flag and nonzero version
  for the wider count. `0x100a7e2cc` loads a uint16 count; the alternative at
  `0x100a7e2b8` loads a uint8 count. Entries then retain the established layout.
- Settings parsing compares `bigBackpack` at `0x100411864` and sets that feature
  flag at `0x1004118f0` only when its value is the string `1`.
- Current local login already supplies `bigBackpack=1`.

`src/inventory-codec.mjs` now implements both formats with strict overflow,
capacity, ID, amount and duplicate validation. Three focused tests pass, covering
0/1/250/255/256/499/500 entries, flags above 255, exact legacy bytes and rejection
without truncation. It is not yet wired into the running server: that runtime is
being held at `3f81d4b` until its full regression completes. Next integrate v1,
raise admission consistently, update headless decoding, and verify full-backpack
transactions and restart. No GUI or audio playback was involved.


## Integrated implementation

The integrated implementation now sends version 1 from both
inventory paths, retains `bigBackpack=1`, and uses a shared 500-entry limit for
normalization, grants, collection, rewards, crafting, conversions, storage and
trading. The one-byte legacy codec remains separately tested; it is no longer the
server's normal inventory format. Existing player saves need no schema change.

982 unit tests pass, including actual 500-entry trade/currency/provider capacity
boundaries. Native `--wide-inventory-only` verifies all 500 entries, equipped flags
past entry 255, full grant rejection, drop/refill/blocked collection without loss,
slot release and collection, and complete inventory/clothing after restart.
Existing `--player-trading-only`, `--recovery-only` and `--provider-punch-only`
groups also pass with version 1 packets. The headless decoder now checks the
16-bit count and exact payload length for every inventory packet it inspects.

The 500-slot implementation is now merged into main. The original full runtime
regression at `3f81d4b` completed 117 groups before a navigation fixture failed
because earlier cases had populated its visit history. The fixture now explicitly
initializes its own history. This was a test-isolation failure, not lost history. A full regression of the 500-slot integration and
original-client rendering remain unverified. Purchased backpack expansion and
per-profile earned capacity remain separate gameplay work; this creative sandbox
provides a fixed 500 slots.


A final default-capacity audit found Phone Booth direct returns still defaulted
to 255 entries. They now share the 500 limit, including the filled-booth break
path. A unit test checks both Take All and breaking at 499/500 occupied entries,
with complete rollback when full. The focused native Phone Booth group passes.
The corrected navigation and home fixtures also pass their focused native checks.
The isolated full run at `aa0a132` completed 117 groups, then failed at the same
visit-history fixture already corrected on main. It predates these follow-up
fixes and does not validate them. Both full runs are terminal; neither is a
complete passing regression.

Oversized saved inventories now fail login before any player data is rewritten,
rather than silently discarding entries after slot 500. Login also rejects a
full save missing mandatory Fist/Wrench tools when restoring them would exceed
capacity. The focused native inventory test verifies both failures preserve the
exact saved bytes, send no partial inventory, and allow login after the save is
repaired. The complete unit suite passes 989 tests. These checks are headless;
original-client rendering and audio playback remain unverified.

The full regression at `9b46e63` is now terminal: 120 groups completed before
the wide-inventory fixture timed out after Drop confirmation. This is a new
failure beyond the corrected navigation case. A four-group reproduction with
`--navigation-inventory-only` exposed the server's rejection: drop scatter from
spawn can land on the Main Door. Open and confirmation draw separate offsets,
so either stage can reject. The fixture now moves the avatar into clear air
before testing capacity. The navigation/home/emote/inventory sequence passes
with the fix, including exact saved-byte preservation for invalid inventories.
No runtime drop rule was changed. A complete full-suite rerun remains required.

Failed native runs now retain their temporary fixture path for diagnosis, and
inventory wait failures include recent console/bubble feedback. Successful runs
still clean up their generated state. These files contain test profiles only;
none are added to Git.

The subsequent full run at `4639671` stopped after 114 groups with a server
crash in simultaneous friend disconnects: avatar removal was sent to another
peer whose native connection had already closed. This predates XP integration
and is separate from the corrected Main Door fixture. The full run is terminal
and does not establish complete regression success.
