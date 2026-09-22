# Security cameras

Security Camera (1436), Starship Security Camera (8246), and Pigeon (10258)
share the catalogue's type 50. All three now support placement, facing, a
shared eight-camera world limit, native framing, protected activity logs and
wrench settings. Twelve fist hits or nine Pickaxe hits recover the camera into
the backpack, with four-second damage recovery; a full stack retains the tile.

## Evidence

The [Security Camera wiki, revision 45031](https://growtopiawiki.com/index.php?title=Security_Camera&oldid=45031)
describes entry/exit, dropped/taken items, quantities, player names and dates,
plus owner/admin/visitor exclusions, restricted reading, the eight-camera limit,
facing and automatic recovery. The [Pigeon page](https://growtopiawiki.com/w/Pigeon)
explicitly gives it the same behavior. All three private catalogue records have
type 50, flags 523, collision 0, hardness 12 and recovery time 4; the first two
catalogue descriptions state the limit of eight. Applying that limit across
the shared family is an inference, not a captured online mixed-camera test.

The [2022 update record](https://growtopiawiki.com/w/Update%3APlayer_Appreciation_Week/2022)
records vending purchase tracking, and the
[2023 update record](https://growtopiawiki.com/w/Update%3APlayer_Appreciation_Week/2023)
records the log icons. The local catalogue contains Enter/Exit/Pickup/Dropped/
Vending Machine icons at IDs 13804/13806/13808/13810/13812. Vending records use
actual purchased quantity and World Lock charge from the committed transaction.

Read-only inspection of the installed client verifies the wire format:

- Universal SHA-256:
  `f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`.
- ARM64 SHA-256:
  `8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21`.
- The type 50 constructor table targets `0x100aa3ea4`, which stores `0x0807`
  at the extra discriminator/flags bytes via `0x100aa3edc`.
- Extra 7's codec starts at `0x100aa0244`: three strings at object offsets
  `0x10`, `0x28`, `0x40`, then the byte at `+9`. The string codec
  `0x100b64314` reads/writes an unsigned 16-bit byte length followed by bytes.
- The camera therefore sends `07 0000 0000 0000 08`: three empty strings and
  the constructor's flags byte. The detailed meaning of that byte is unverified.
  Logs/settings are server-side and sent only in the authorized wrench dialog;
  they are not broadcast to every visitor in the world map.

Native instruction tests pin these findings without launching the client.
No client executable, original artwork or runtime save data is committed.

## Behavior and durable state

Each camera has independent recording filters and history. Direct access to
its covering lock permits reading and configuration; public building alone
does not. Covering area locks take precedence. Unlocked cameras follow the
ordinary unlocked-world editing policy. Owner/admin/visitor recording filters
use the world owner's and explicit administrators' identities at event time;
public building does not turn a visitor into an administrator.

World entry, travel, menu exit and observed disconnect are recorded. Duplicate
avatar removal cannot record a second exit. Native inventory drops, creative
`/drop`, successful ground pickups (including partial quantities), and vending
purchases record actual committed activity. Rejected actions record nothing.
Automatic block recovery and other non-ground inventory credits are not
represented as ground pickups.

Item/currency changes and camera entries use the existing single journaled
world/player transaction. A crash rolls both forward once without replaying
feedback. Settings use a staged atomic world save. Camera destruction removes
its history; newly placed cameras start empty. An instance ID protects a stale
editor from a removed/replaced camera, while ordinary incoming activity does
not invalidate settings or get lost on Save. Every reply rechecks reach,
world/tile, current access and the settings snapshot.

The wrench dialog supports all five activity filters, three role exclusions,
clear, refresh and paging. Cancellation changes nothing. Display text is
escaped, entries are newest first, dates are UTC, and native log icons identify
event categories. Page actions do not alter recording settings.

## Verification and remaining fidelity limits

`test/security-camera.test.mjs` covers all three native codecs/facing/hardness,
private wire data, limit and recovery conservation, access/area precedence,
filters, independent logs, settings/cancel/snapshots, bounded valid data,
paging, persistence, source restoration and pinned client instructions.

`npm run test:integration -- --security-cameras-only` exercises real ENet
placement, eight-camera rejection, protected reading, joins/menu exits/direct
disconnect, inventory drop/partial pickup/rejected pickup, a vending purchase,
role changes, filters, concurrent activity while editing, clear/cancel/replay/
reach checks, creative drops/paging/refresh, settings-write failure, journal
recovery twice without duplicate activity, and twelve-hit item recovery.
Existing pickup/vending regressions and all 16 imported-world entry/restart
checks also pass. No GUI or audio playback is involved.

Live retention, default filters, exact online dialog layout and date format
have not been verified. Offline defaults record all five event categories,
exclude no roles, retain the latest 1,000 entries per camera, and display 20
per page. They are explicit local policies. Log clearing is provided locally;
its exact online confirmation flow is not captured. The limits and layout
must not be presented as proven parity. Original rendering/audio and live
server recording behavior remain unverified. Abrupt server termination cannot
record unseen disconnects; previously committed activity remains durable.
