# Builder's Lock controls

The owner dialog for item 4994 now exposes **Only allow building** and **Admins
are limited** alongside public access and Ignore empty air. The settings use
bits `0x40` and `0x80` respectively. Save and Re-apply validate all submitted
checkboxes before changing anything. Other settings bits, access entries and
saved coverage are preserved unless Re-apply was explicitly selected. These
controls are absent from other lock dialogs, and forged Builder fields cannot
change another lock's settings. Cancel closes silently.

Ordinary placement, breaking and mature-tree harvesting follow this matrix:

| Player | Build-only enabled | Build-only disabled |
| --- | --- | --- |
| Owner | Build and break | Build and break |
| Listed admin, limits disabled | Build and break | Build and break |
| Listed admin, limits enabled | Build only | Break only |
| Other player, public access enabled | Build only | Break only |
| Other player, public access disabled | Neither | Neither |

This fixes the earlier implementation which blocked both actions for a limited
admin. Lock placement, lock removal and editing the lock remain owner-only.
Public catalogue blocks keep the separate existing public-block break rules;
the table describes ordinary blocks. Per-item consumables and special punch
interactions still require individual audits rather than this blanket matrix.

The pinned GTopia [extra definitions](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/Source/World/TileExtra.h)
pin the bit values. The historical GTPS3 [Builder's Lock dialog](https://github.com/LyNnz01/GTPS3/blob/ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e/SERVER/World.h#L21036)
describes unrestricted listed access unless the admin-limiting checkbox is
selected, and always-unrestricted owners. The local limited-admin action rule
interprets that dialog wording; the older GTopia handler explicitly marks its
own interpretation as uncertain and is not treated as proof of denying both
actions. Exact current online behavior and dialog rendering still need direct
verification.

`test/builder-lock-settings.test.mjs` covers every ordinary permission combination,
checkbox persistence, bit preservation, reapplication, malformed fields,
cancellation, nonowners and foreign-lock fields. `npm run test:integration --
--builder-only` saves the settings through the native dialog, checks silent
Cancel, then uses isolated imported ownership/access fixtures to exercise public,
private, admin and limited-admin placement/breaking in both modes. It checks saved
settings and gameplay across restarts and is included in the full native suite.
