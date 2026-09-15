# Backpack capacity mismatch

The current runtime advertises 500 backpack slots in both inventory send paths
(`sendInventory` and world entry in `src/server.mjs`). Actual admission is limited
to 250 distinct item entries by `MAX_LEGACY_INVENTORY_ENTRIES` in
`src/sandbox-protocol.mjs`. A player can therefore reach the server limit while
the client still advertises additional slots.

`makeInventoryData` currently emits version 0: one version byte, four capacity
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
