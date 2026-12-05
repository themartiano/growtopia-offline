# Growtopia Offline Lab

This is an offline-first preservation and protocol experiment using the
user-provided macOS Growtopia 5.55 app. It keeps the original app unchanged on
disk and connects it only to the chosen private server.

For the playable checkpoint, start with [Play now and coverage](PLAYABLE.md).
Open **Growtopia Offline.app**, choose a local player, and click **Play**.
The native Mac launcher runs the server in the background without Terminal;
see [Mac launcher](docs/mac-launcher.md). `npm run play` remains available.

Native login now supports separate local profiles sharing the same worlds, with
isolated inventories and settings and distinct avatars. Owners can invite local
players to locks, recipients accept through self-Wrench, and owners can revoke
access. Punch damage is shared between players. The launcher offers a native
local-player picker or `--profile NAME`; see [launcher profiles](docs/launcher-profiles.md) and
[local identity coverage](docs/local-identities.md).

## Run the lab

The current workspace expects:

- `/Users/dudas/Downloads/Growtopia.app`, matching the inspected 5.55
  executable hash enforced by the client launcher;
- Node dependencies installed reproducibly with `npm ci`, which builds the
  pinned, patched native transport using Rust/Cargo. If lifecycle scripts are
  disabled, run `npm ci --ignore-scripts` followed by `npm run build:native`;
- an Apple Silicon Mac with Xcode Command Line Tools (`xcrun clang`) for the
  arm64 process-local override;
- `runtime/items-v5.33-osx.dat`, the pinned provisional item catalogue checked
  at startup by size and SHA-256; and
- the synthetic offline profile installed while Growtopia is closed. It must
  not contain credentials from a real account.

The native build needs a Rust toolchain matching Node's architecture. Its first
build downloads the locked Cargo dependencies; gameplay needs no registry
access. Once cached, `npm run build:native -- --offline --force` rebuilds without
network access. Native sources and licenses are tracked under `vendor/`; build
outputs and dependency caches stay in ignored `runtime/native-build/`. See
[native transport](docs/native-transport.md) for provenance and the port-65535
regression checks. This build has been verified on macOS arm64.

The native launcher is built with `npm run build:app`, which creates
`Growtopia Offline.app` in this workspace. It can also be copied to Applications
or kept in the Dock. The app references this workspace and the installed game;
it does not bundle game assets or saves. Its player dropdown also accepts new
handles, and it remembers the last player. Play starts the existing runner in
the background, Stop closes its session, and Show Logs reveals diagnostics.
For multiplayer on one network, select **Host for friends on this network**,
start the game, and copy the invitation. A friend with this project and the
same supported client can choose **Join Friend**, select a local player, and
paste the invitation. See [LAN play](docs/lan-play.md).

Alternatively, start everything with one command:

```sh
cd /Users/dudas/martiano/growtopia
./tools/run-offline-lab.sh
```

The runner starts the same server entry point as `npm start`, waits for the
local ENet listener, and then invokes `tools/launch-original-client.sh`. Choose
a local player in its picker, or use `./tools/run-offline-lab.sh --profile NAME`
to select one directly. Closing
the client or interrupting the runner stops only the exact server process it
started. Server output is written to `runtime/offline-lab-server.log`.

For a manually requested silent launch, use `GROWTOPIA_OFFLINE_SILENT=1 npm run play`.
This selects FMOD's no-sound output inside this client process and leaves system
volume and saved game volume settings unchanged. Normal launches retain audio.
See [silent launch verification](docs/silent-launch.md). GUI testing is currently
paused at the user's request; development checks stay headless.

For separate terminals, the equivalent manual flow is:

```sh
npm start
./tools/launch-original-client.sh
```

For GUI tests with separate server saves and a separate launch ticket, start
`node src/server.mjs --state-dir /tmp/growtopia-gui-test` and then
`./tools/launch-original-client.sh --state-dir /tmp/growtopia-gui-test`.
Both processes still use the normal loopback ports. This isolates server data;
the original client's own preferences remain in its normal location.

Use either the one-command runner or the two-terminal flow, not both at once;
both bind the same loopback ports (`16999` and `17000`). An `Address already in
use` error means an earlier local-server process still owns one of those ports.
The one-command runner now checks both listeners before starting ENet and
prints the exact owning process instead of letting the native host abort.

The client launcher fails closed unless the app has the exact inspected SHA-256.
It runs the original executable under a macOS sandbox that denies non-loopback
networking, installs process-private localhost/bootstrap and inventory-legality
overrides, and uses the genuine resources already present in the app bundle.
The overrides are copy-on-write memory edits: the app bundle is never modified.
Before admitting the ENet connection, the server also consumes a fresh,
short-lived proof written only after the injected library verifies its patches;
an unpatched or stale launch is disconnected before any inventory is sent.
The same exact-build preflight pins the client's separate `OnPinchMod` and
mouse-wheel camera callbacks. Those two camera-only listeners return without
changing zoom, while the general wheel event still reaches scrolling UI and
the distinct `OnZoomCamera` handler remains available to `/zoom` and the
persistent camera control.

If Gatekeeper says Apple cannot verify the app, check the executable hash first:

```sh
shasum -a 256 /Users/dudas/Downloads/Growtopia.app/Contents/MacOS/Growtopia
```

Only when it exactly matches
`f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4`,
clear quarantine from that specific bundle with:

```sh
xattr -cr /Users/dudas/Downloads/Growtopia.app
```

## Local sandbox

All 16 historical presets from Cernodile's planner can be installed with
`npm run worlds:import -- --download`. New users see these worlds as their
initial suggestions; after their first visit, normal world navigation resumes.
See [planner worlds](docs/planner-worlds.md) for the collection, safe re-imports
and replica limitations.

The world selector lists every saved local world. Choose `LAB`, enter any 1-24
character A-Z/0-9 name, or use `/world NAME` from chat to create/rejoin one. A
typed name receives the exact client validation response, saved-world floater
clicks enter that world, and the stock Home action opens `LAB` as the local
home world. A
fresh 40x24 world, including one regenerated by `/resetworld`, has air in its
top half, Dirt over Cave Background in its bottom half, and a permanent final
Bedrock row. It also has one canonical Main Door at the local spawn with one
Bedrock tile directly under it. Existing saved worlds are never silently
regenerated or retrofitted. Use `/repairdoor` to replace only the two canonical
entrance cells, with `/undo` available immediately afterward. `/resetworld`
regenerates the entire canonical layout instead; it opens a confirmation and
writes a recoverable `.pre-reset.json` copy first.

Only that generated final row is structural: Bedrock placed elsewhere in a
creative build can be replaced or removed normally.

Ordinary chat sends speech-bubble and console packets to players in the same
world, including the speaker. It preserves Unicode and excludes players in
other worlds or the world selector. Commands remain private to their caller.
See [world chat verification](docs/world-chat.md).

Wrench another local player's avatar to view their name, level and current worn
clothes. Inspection menus expire when either player leaves the world or the
target reconnects. See [player inspection](docs/player-inspection.md).

In chat, use either form below to put an item into the creative inventory
(maximum stack 200):

```text
/item Dirt 200
/give 2 200
```

The local creative commands are:

```text
/items [fuzzy search]            # alphabetical icon browser
/item <exact name or ID> [count]
/drop <exact name or ID> [count] # create a persistent native world object
/take <exact name or ID>         # remove one stack to free a backpack slot
/world <name>                    # create/rejoin another local world
/worlds                          # return to the saved-world selector
/respawn                         # checkpoint, Main Door, or local default spawn
/place <item ID> <tile X> <tile Y>
/fill <item ID> <x1> <y1> <x2> <y2>
/clear <x1> <y1> <x2> <y2> # both layers; maximum 200 tiles
/undo                           # one rectangle edit
/repairdoor                     # canonical Main Door + Bedrock; undoable
/zoom <100-10000|reset>
/weather <name|ID|reset|list>
/unaccess                        # remove your access from nonowned locks in this world
/events                          # local event timing status
/event <carnival|winterfest|lunarnewyear> <start [hours]|stop|items>
/event <carnival|winterfest> auto
/event <carnival|winterfest|lunarnewyear> schedule <YYYY-MM-DDTHH:MM:SSZ> [hours]
/profile                         # persistent local name, level, and skin color
/controls                        # persistent physics/camera/sound window
/help                            # in-client sandbox guide and shortcuts
/sandbox                         # alias for /help
/resetworld                      # confirmed, backed-up terrain reset
```

`/items`, the pause menu's `Items` button, the gem panel, and the inventory's
Store shortcut open the same ten-row creative browser. Its safe catalogue is
alphabetical without a query and fuzzy-ranked after a name search; an exact
item ID also opens its match. Clicking a row
sets that item's backpack stack to its safe maximum, refreshes the inventory,
and reopens the browser with a visible success or error message. Previous/Next
plus First/Last and a bounded page-number jump make the full catalogue browsable.
The menu shows the current page, total pages, and visible item range; the
browser links directly to Controls/Profile.
Inventory double-click activation handles wearable toggles, supported
consumables, lock/token conversions, and the audited crafting recipes. The
three Diamond Horn forms now transform their full held stack when explicitly
unequipped through activation, with capacity checks and atomic player saves.
See [inventory activation](docs/inventory-activation.md) for evidence and gaps.

Ordinary placement, generic breaking and mature-tree harvesting now enforce
world/area lock ownership, saved access lists and public flags. Separate area
locks take precedence. Removing/editing locks and placing additional locks
requires ownership. Nonowners see a read-only lock dialog. See
[permission coverage and remaining interaction gaps](docs/lock-permissions.md).

Ordinary foreground, background, seed, and lock placement requires a copy in
the backpack and consumes one only when placement succeeds. Foreground placement
requires an empty foreground; it cannot overwrite another block or reset an
existing Door. Backgrounds can be placed behind foreground blocks. The tile and
inventory debit save together and survive restart. Breaking a supported reusable
item with the catalogue auto-pickup flag returns one copy directly to the backpack;
full stacks or a full backpack preserve the block. Locks and empty storage use
this same rule, with ownership changes saved alongside the returned item. Explicit creative commands
such as `/place` remain available for building test worlds. Some specialized
item handlers still need the same inventory rules;
see [common gameplay coverage](docs/common-gameplay-audit.md).

The native pause menu keeps its useful local actions, relabels Store to Items,
and hides the online-only account-security action. Its stock `Respawn` action
uses the saved local checkpoint (or Main Door fallback), while `Exit World`
returns to the saved local-world selector. The stock inventory `Info`, `Drop`,
and `Trash` actions are also handled locally: Info shows pinned-catalogue
metadata, Drop moves a chosen amount into a persistent world object, and Trash
removes a chosen amount from the backpack. Untradeable catalogue items cannot
be dropped; trashing them requires a second confirmation bound to the selected
item and amount. Fish counts represent weight, so Drop and Trash require the
whole fish. These compatibility rules follow the pinned community references
[GTopia](https://github.com/keichira/GTopia/tree/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player)
and [GTOSLatest](https://github.com/zKaan/GTOSLatest/blob/d2108f6e6c60f69f6e02cf1ae4cff98b375352bf/Main.cpp);
they do not establish current online recycling payouts. `FAV`/`UNFAV` now maintains the
client's native 20-item favorites list in `data/favorite-items.json`, restores
it after a restart, and serves the stock favorites-list trigger locally.
Native Drop now follows the player's latest facing direction with bounded
scatter, checks collision and the white Main Door, and rejects a destination
already holding 20 stacks. Both opening and confirming the dialog check the
current destination. Rejections show a talk bubble and honor the feedback-sound
setting; inventory and world objects stay unchanged. The
[placement reference and remaining limits](docs/inventory-drop-placement.md)
document the sprite-coordinate conversion and community-derived behavior.
Native inventory drops, tree harvests and ordinary block-break rewards merge
ordinary same-item objects within the
destination tile, filling existing stacks up to the catalogue limit. Surviving
objects retain their IDs and positions; absorbed objects disappear and only
overflow creates a new centered object. The inventory debit and all object
changes share one recoverable save. Objects explicitly marked non-stacking
retain that flag across saves and native packets and are excluded from merging.
Fish remain separate: collecting another
of a species already in the backpack is rejected without adding its weight.
Other species can be carried independently. Dropping or trashing the held fish
allows the next catch to be collected, including after a restart. Fish Info
shows one fish and its weight in pounds. Creative `/drop` still creates
independent copies.
Magic Egg placement consumes one owned egg and creates a Bunny Egg with the
exact persistent counter record. Further placements grow it by 0.1% up to
200%, require solid support and debit inventory atomically. Successful growth
sends the native particle instruction whose client handler supplies its sound.
The 10–19% range selects five blocks from the seven pastel colors, the 40–49%
range selects one Easter Bonnet or Bowler Bunny Hat, and twelve
confirmed size ranges hatch into their fixed rewards, with atomic
world/drop saves. Unresolved reward ranges retain the egg; bulk absorption
remains unfinished. See [Magic Egg evidence](docs/magic-egg-evidence.md).
Native emote commands, including `/love`, `/wave`, `/dance` and `/dance2`, now
send the original client's `OnAction` instruction with a 200-ms cooldown.
Animation rendering remains client-owned and has not been visually verified.
See [emote evidence](docs/emote-evidence.md) for coverage and remaining gaps.
Cuddly Bunny can be used on the local avatar: it consumes one owned bunny,
shows “Awwww!” and sends `/love`. Empty targets and an active Guardian Pineapple
preserve the item. See [player consumable evidence](docs/player-consumable-evidence.md).
An active Guardian also blocks other type-8 consumables through inventory
activation and tile-targeted use, including Blueberry and Love Potion.
Shared placement rejects a second Guardian Pineapple in the same world.
Wrenching the single local avatar opens a sandbox dashboard for Items,
Controls, Profile, My Worlds, Preset Worlds, Favorites, Help, Main Door repair, Respawn, and Exit World
instead of exposing online social/account actions. `/help`, that dashboard, and
Sandbox Controls expose the same in-client local guide, with working shortcuts
back to Items, Controls, Profile, and the dashboard. Preset Worlds lists installed
planner and music presets, including MIDI arrangements, with buttons to visit
them. Signal-jammed and uninstalled worlds are omitted. The native Wardrobe
`Unequip All` action clears every equipped slot, persists first, and republishes
inventory and appearance. Its two stock Save/Load slots persist locally in
`data/wardrobe-presets.json`: Save records the nine equipped clothing slots,
and Load clears saved-zero slots, equips valid saved items still in the
backpack, and leaves missing or invalid nonzero slots unchanged. The separate
artifact/ancestral slot remains deferred and is saved as zero. The stock
Options death/respawn selectors now expose Default plus all three
effect definitions compiled into exact v5.55. Their native `setDeath` and
`setRespawn` choices persist in `data/animation-preferences.json`; login sends
the exact signed ownership masks before the unsigned current selections, and
the client applies and renders each selected effect without extra server
metadata. Daily Reward and the audited conditionally visible online pause
buttons now
open a local explanation with shortcuts back to Items and the dashboard instead
of silently doing nothing.

Player Info is available from Profile and the self-Wrench dashboard. It shows
the saved name/level/base skin, current gem balance and backpack item-type count,
equipped items, title selections and temporary suppression, and fire progress
toward the next Highly Combustible Box. Timed effects include their source item
and remaining hours/minutes/seconds; blocked powers are marked. Refresh reads
current state and drops expired effects from the display without changing any
saved values or extending deadlines. Links return to Profile, Titles or the
dashboard. Account age, playtime and unimplemented quest/achievement statistics
are not invented.

`/place` directly writes an audited item to exact tile coordinates, which is
useful for large builds and records that are awkward to target normally. The
exact-hash launcher now lets `/item Bedrock Seed` and the other structurally
valid catalogue items remain in the backpack. Some special items still have
separate client-side use/place gates, so `/place` remains their coordinate-safe
path. Unsupported TileExtra families fail closed and leave the tile unchanged.

Select a foreground or background item and click a tile to place it. Select the
Fist to remove a foreground tile first, then its background. A successful
ordinary Fist removal now makes one conservative local block/adjacent-seed
loot decision and, when eligible, creates a persistent native dropped object.
Each block/tree reward receives independently sampled 0-15 pixel X and Y
offsets inside its source tile, and that resulting position is stored with the
object. Worlds are saved atomically under `data/worlds/`; creative inventory
changes are saved in `data/player.json`. Schema-6 player saves persist lifetime
fire-extinguishing progress; schema-5 saves receive a `.pre-schema6.json` backup
and start at zero fires while retaining inventory, profile, controls and gems.
Schema-5 introduced a signed-32-bit gem balance; schema-4 saves receive a
`.pre-schema5.json` backup and start with zero gems.
Schema-4 introduced a strict local display name, level, and base skin color;
older player saves receive a
`player.json.pre-schema4.json` backup before migrating with instant break
disabled. Schema-4 world saves include the native v27 dropped-object list and
monotonic object UID counter; older schema-1/2/3 worlds migrate to an empty list
with a `.pre-schema4.json` backup. `/drop` creates a persistent object beside
the player without consuming creative inventory. In contrast, the inventory's
native Drop action deducts the selected amount and commits the new object plus
the player stack as one transaction; Fist and Wrench are protected. Drop and
Trash keep clothing equipped while copies remain, then unequip it when the
last copy is removed. The inventory, equipment and any ground object save
together before appearance and power updates. Pickup does not auto-equip it.
Native pickup requests are checked against the exact UID/token,
authoritative movement, and distance. Ordinary stacks fill available backpack
space; partial collection consumes the original object ID and leaves a new,
centered remainder. Both changes and the inventory credit share one journaled
save, including recovery after interrupted writes. Replaying the old ID cannot
collect the remainder. Native collector feedback precedes the authoritative
inventory/balance update because the client locally credits pickups; see
[pickup behavior and packet evidence](docs/object-pickup.md).
Item-112 gem objects credit the gem balance instead of occupying
backpack slots, and collection is rejected if the complete value would overflow
the balance. The exact signed `OnSetBux` packet publishes the balance on login
and collection. `/drop 112 <amount>` can create local gem objects for testing.
Eligible block breaks and mature trees now roll rarity-based gem rewards and
redistribute same-tile gems into 1/5/10/50/100 denominations. Tile removal and
all gem object changes save together; subsequent collection credits the balance.
Tea Basket collects fruit/seeds while leaving gems on the ground. See the
[gem reward rules and evidence](docs/gem-loot.md). Lucky bonuses, ATM generation
and gem spending remain missing.
Actions that change both a world and the player - including inventory
Drop, object pickup, storage transfers, provider rewards, Phone Booth swaps,
checkpoint activation, and combined controls/weather changes - first publish a
schema-1 after-image journal at
`data/.pending-world-player.json`. Each JSON replacement is flushed before its
atomic rename, and startup rolls any pending journal forward before publishing
the client patch token or admitting a peer. A malformed journal is retained for
inspection and stops startup instead of guessing at either state.

Interactive local items currently include:

- Love Potion #8 converts a foreground Rock into Heartstone. Enchanted
  Spatula reverses the shared native facing flag when a tile has a flippable
  foreground or background. Both preserve other tile contents and flags,
  including water, glue, and paint. Each successful use consumes one item in
  the same durable world/player transaction; rejected targets consume none.
  The conversion/facing and inventory changes survive restart, and pending
  transactions recover without consuming a second item. Love Potion sends
  the reference implementation's effect 44 through the exact native subtype-17
  layout, once after a successful save. Rejected uses and world reloads emit
  no transformation effect. The packet dispatcher, fields, and callback are
  checked against the private client binary. Visual/audio fidelity, Spatula's
  application effects, and Heartstone's Valentine reward pool remain open.
- Water Bucket adds/removes the exact native wet flag, including on empty
  cells. Water persists independently of foreground/background blocks through
  placement, breaking, planting, splicing, harvesting, Door Mover, and reload.
  Paint and glue coexist with water. The private client owns bucket-use and
  water-transition splash effects; their code paths and `audio/splash.wav`
  reference are pinned without launching the client. The server sends the
  existing native swimming-speed field. Filling or extinguishing fire consumes
  one bucket. Scooping keeps the held bucket and can recover one more, capped
  at 200; its roll follows the pinned reference server. Water/inventory and
  firefighting rewards save together. See [water bucket coverage](docs/water-bucket.md)
  for current-online probability, permissions and visual/audio gaps.
- Pocket Lighter ignites occupied foreground or background tiles, consumes
  one lighter atomically with the saved fire, and rejects empty, wet, already
  burning tiles and worlds at the documented 150-fire limit. Empty Highly
  Combustible Boxes become Combusted Boxes. Fire persists as a tile
  layer through building, breaking, tree operations, Door Mover, and reload.
  Water Bucket and equipped Fire Hose extinguish without adding water or
  damaging blocks. Ignition/extinguishing send native particle IDs 150/149
  once after durable saves, following the pinned community implementation.
  These transitions are checked through real ENet requests and interrupted
  transaction recovery. Reference: [Fire](https://growtopiawiki.com/w/Fire).
  Every 100 fires extinguished earns one Highly Combustible Box. The fire,
  lifetime counter and reward share a recoverable world/player transaction;
  ordinary saves and restart preserve progress. If the backpack or box stack
  is full, the reward becomes a persistent dropped object at the extinguished
  tile, following GTopia's complete `PutOutFire` path. The fallback shares the
  same transaction, so interrupted saves cannot lose or duplicate it.
  Spread timing, Firehouse automation, firefighting XP/achievements and
  visual/audio fidelity remain unfinished.
- Highly Combustible Box processes all 33 recipes in the
  [documented recipe list](https://growtopiawiki.com/w/Guide%3AHighly_Combustible_Box).
  Drop the ingredients inside its tile and ignite it with a Pocket Lighter.
  Each dropped stack converts independently: 20 Obsidian makes one Dragon
  Glass, 200 Fedora makes one Flare Fedora, and other recipes are 1:1.
  Incomplete batches, leftovers, unrelated items and neighboring tiles remain.
  Converted objects keep their IDs and use the exact native modify packet;
  leftovers receive new persistent IDs. Tile, contents, leftovers and lighter
  consumption are journaled together. Smoke effect 1 accompanies successful
  conversions. The private binary verifies object updates and its own
  `audio/object_spawn2.wav` cue; no duplicate server sound is sent. Additional
  recipes found only in community server code, chest pickup/visibility rules,
  and actual rendered/audio fidelity still need verification.
- Door Mover relocates the White Door and its bedrock footing in a world owned
  by the local player. Both destination foreground cells must be empty;
  backgrounds remain in place. The complete move is saved before reloading
  connected peers at the new entrance, which also becomes the entry after a
  restart. A successful move consumes one owned Door Mover; the entrance and
  inventory debit save together before peers reload. Missing/duplicate/alternate
  entrances, changed footings, and permanent boundary footings are rejected
  without erasing blocks. Movement follows the pinned catalogue and community
  implementation; the transition's visual/audio fidelity remains unverified.
- Block Glue toggles the native adjacency flag on blocks and empty tiles. Seven
  Paint Bucket colors set the client's paint channels while a Paintbrush is
  equipped in the hand slot; Varnish clears just those channels. Paint channels
  accumulate, following the pinned community implementation, and apply through
  the shared tile record. Glue, paint, facing, lock ownership, and tile contents
  persist together. Removing/replacing a foreground clears its finishes;
  empty cells retain glue. Successful paint/varnish use consumes one bucket.
  Applying glue consumes one; removing it requires an owned bottle and keeps
  that bottle. World and inventory save together. See
  [finish coverage and remaining fidelity gaps](docs/tile-finishes.md).
  The exact flag values and glue adjacency branch are checked against the
  private client binary; visual blending, edge refresh, application particles,
  sounds, and Paintball Power Popper behavior still need verification/work.
- Door, all audited catalogue Door variants, and all seven type-26 Portals.
  Wrench one to set its label, destination, and unique ID. Use `WORLD:ID` for
  another world or `:ID` for the current world. Main Door variants return to
  the local world selector; a newly placed empty Portal safely returns to the
  current world's Main Door or default spawn. Rejected or stale Door
  activations now explicitly release the client freeze and explain whether the
  destination needs to be configured or repaired. Closed source doors/portals
  also enforce covering-lock access before travel, including public/listed access
  and area overrides. Denied entry restores position/camera with a locked-door
  bubble and no opening sound. See [door traversal access](docs/door-traversal-access.md).
  Password Door and Haunted Door now ask for a case-insensitive password before
  travel, handle wrong/cancelled/distant replies, and preserve longer passwords
  across restart. See [password doors](docs/password-doors.md) for limits and verification.
  Path Marker, Carnival Landing,
  Gruesome Marker, and Objective Marker are destination-only targets: wrench
  one to set an ID, then point a Door at it. Their ID persists locally while
  the exact client map record deliberately carries an empty string.
- Small, Big, Huge, and Builder's area locks claim 10, 48, 200, and 200 tiles
  respectively, persist their parent links, send their protected shape to the client, and
  expose owner/public/re-apply and Ignore empty air controls. Builder’s Lock also
  exposes [build-only and limited-admin controls](docs/builder-lock.md). Saved boundaries
  remain stable on entry; [coverage settings](docs/area-lock-settings.md) describes
  connected-block reapplication and its remaining fidelity limits. The 21 audited world-lock styles own
  the remainder of the world and are limited to one per world. All local
  players use the same offline owner UID; Guild Lock still fails closed because
  v27 gives it an additional unaudited 16-byte guild tail. Clicking a full
  World Lock stack compresses it into a Diamond Lock. Clicking a Diamond Lock
  opens explicit `100 DL -> 1 BGL` and `1 DL -> 100 WL` choices; a Blue Gem Lock
  can be shattered back into 100 Diamond Locks.
- Growtokens, Caducei, Wolf Tickets, Zombie Brains, Mac n' Cheese Stars, and
  Buckazoids now support their description-exact 100-to-1 inventory conversions
  and reverse 1-to-100 conversions. Double-tap the ordinary or bundled currency
  to convert one batch. The three War Balloon buckets each open into 100
  matching balloons; ordinary balloons are not compressed by activation.
  All these conversions, including locks, stage their inventory changes and
  save before updating the session. A full stack or backpack rejects the whole
  conversion, and freeing the consumed source slot can make room for the result.
  Token earning/spending, balloon combat, and conversion-specific client visuals
  or sounds beyond the existing lock cue still require implementation or checks.
- Twenty-eight additional inventory recipes now craft from Dragon Bones, Lock of Black
  Fur, Devil Wing Fragments, Party Confetti, Emerald/Ruby Shards, Comet/Antimatter
  Dust, Cape Tatters, Zorbnik DNA, Blarney Pebbles, Extractium Shards, and Vaccine
  Drops, Cloverleaves, Mutated Cells, Party Tunes, all nine Silk Thread colors, Wood Chips, Wool, and Teeny Wing Fragments.
  Each activation consumes one complete batch and adds one result. Five
  recipes equip their wearable results immediately, with inventory and
  clothing committed in the same save. Capacity failure leaves ingredients and
  equipment unchanged; crafting an already equipped item keeps it equipped.
  [Recipe quantities and reference evidence](docs/inventory-crafting.md) are
  recorded separately; craft-specific visual/audio cues remain unverified.
- Pumpkin Candy creates a Demented Cowl from 100 candy only while the complete
  twelve-item collection is carried. The collection and outfit remain unchanged;
  only the candy is consumed. Wearing an owned Cowl protects against local
  Looming Shadows contact, including while stationary; unequipping restores
  danger. [Requirements and remaining gaps](docs/pumpkin-candy.md).
- Forge and Anvil smithing now supports Sword Blade, Death Metal Block,
  Celestial Blade, Spiked Collar, Icy Axe Blade, Flaming Feathers, 80's Tape Deck,
  Shark-Tooth Necklace, Amber Necklace, Cobra Statuette, Pick Blade, Iron Buckle,
  Cosmic Bridle, Spare Body, and Lucky Golden Crest
  (during local Lunar New Year). The Icy Axe recipe also
  consumes one Icy Heart Of Winter. Carrying a Buckle Design selects Iron Buckle
  instead of Pick Blade; Cosmic Bridle requires a Bridle Design. Both designs
  are consumed by their recipes.
  Nuclear Fuel raises Forge heat by 100 degrees, which cools one degree per
  second. Crafting requires 1,000 degrees in an adjacent Forge, the worn
  smithing ring/apron, and one consumed Crystal Smithing Tools. Heat and
  ingredients commit together. [Rules and remaining gaps](docs/smithing.md).
- Touching an Icy Heart Pickup grants one Icy Heart Of Winter, provided none
  is already in the backpack and a slot is available. The marker remains;
  storing or consuming a heart permits collection again. Rewards persist
  across restart. [Evidence and remaining event gaps](docs/icy-heart-pickup.md).
- Tiny, Small, and Large Radioactive Bits combine into Uranium Glowing Lures
  in batches of 50, 25, and 10. All four Hazmat pieces must be owned and worn
  in their catalogue slots. Missing equipment or insufficient space leaves
  the complete action unchanged; successful crafting retains the outfit.
  [Recipe requirements and verification](docs/inventory-crafting.md#radioactive-bits-and-required-equipment)
  are documented separately from radioactive fishing and client audio/visuals.
- Xenonite Crystal. Wrench it to force or block Double Jump, High Jump, Heat
  Resist, Strong Punch, Long Punch, Speedy, Long Build, and temporary powerups.
  Movement/punch/build policies are sent to the client, and temporary-powerup
  blocking suppresses the audited local consumables. Heat Resist halves local
  heat contact damage; blocking it restores normal damage.
- Wearables. Click a clothing item in inventory to equip or unequip its body
  slot. Ordinary clothing renders through the official client, while the local
  effect table supplies audited powers such as wing Double Jump, Speedy shoes,
  Slow Fall, punch visuals, strong punch, skin/visibility effects, and build
  distance. Equipping Digger's Spade makes Dirt and Cave Background break in
  one hit while every other block keeps its ordinary local durability.
  Poseidon's Digger's Trident similarly one-hits only Ocean Rock and Deep Sand.
  Equipping Ring of Nature in the hand slot gives every newly planted seed and
  successful splice result its description-exact 2% grow-time reduction.
  Dreamcatcher Staff makes one explicit harvest roll and adds exactly one fruit
  on its 2% success boundary for trees below rarity 100; no hidden RNG or seed
  reward change is involved.
  Harvester and Harvester Of Sorrows use their exact shoes slot and, while an
  exact Fuel Pack is equipped on the back, make an independent 10% roll to
  double fruit from trees below rarity 100. A successful roll consumes one
  Fuel Pack in the same durable world/player transaction; the final Pack also
  unequips itself. Hand Scythe suppresses this second 2x modifier, while
  Dreamcatcher's independent +1 can compose after a Harvester double.
  Ring of Range uses the exact world-sensitive reach: one extra punch/build
  tile (range bytes `0x81`) outside locally owned worlds and three extra tiles
  (`0x83`) after this local UID owns the world with a World Lock. Normal placement
  of World Locks and area locks consumes one owned lock and commits the debit
  together with ownership and protected-area changes. See the
  [common gameplay audit](docs/common-gameplay-audit.md). Placing,
  breaking, clearing, or undo-restoring that lock republishes the range
  immediately; Xenonite's Long Punch/Long Build blocks still take precedence.
  Asbestos Boots and Hazmat Boots implement their descriptions' exact 50%
  Lava-family damage reduction without stacking below 50%. Xenonite supplies
  the local Long Punch policy. Clothing High Jump
  uses an explicitly experimental gravity target.
- Fire Hose retains its existing water-jet appearance and player knockback,
  but does no ordinary foreground/background damage, as its description
  specifies. The restriction overrides damage bonuses and creative instant
  break, does not refresh existing crack timers, survives restart through the
  equipped hand slot, and ends when unequipped. Non-damaging interactive punch
  actions retain their existing behavior on non-burning tiles. Punching a
  burning tile extinguishes it first and advances the shared firefighting
  milestone counter. Firefighting XP and the full fire lifecycle remain unfinished.
- Eight audited consumables now have locally timed powers:
  Blueberry turns the avatar blue for exactly one hour, then restores the skin
  from the current profile/clothing; it never overwrites either saved appearance.
  Chocolate Bunny grants High Jump for 30 minutes, Janeway's Coffee grants
  Speedy for 10 minutes, and Blood Truffle Biscuits with Sweet Radish Pie
  grants Punch Damage for 10 minutes. Spike Juice grants its description-exact
  five seconds of immunity to heat and Death Spikes, without masking pain or
  the other instant-death blocks. Apple and Golden Apple share a 24-hour Doctor
  Repulsion effect that temporarily hides Dr. and Legendary titles, preserving
  their saved selections and all other title/badge flags. Expiry restores the
  currently selected titles automatically. The title dialog explains the
  temporary suppression; saving its checkboxes cannot bypass the timer.
  Gemmin' Juice grants its description-exact 10% chance of double block gems
  for 30 minutes. It doubles the complete eligible gem reward; it does not
  change block/seed item drops, tree harvesting or gem pickup values. Player
  Info shows its chance and remaining duration.
  Each activation consumes one held item. Exhausted stacks cannot refresh an
  effect or produce another eat sound instruction.
  Xenonite's `Block Use of Powerups` policy suppresses them. The mappings come
  from the pinned catalogue; Bunny, Janeway's Coffee, and Biscuits durations are
  corroborated by [community references](docs/temporary-effect-evidence.md).
  Exact official visual effects and movement magnitudes still need verification.
  Inventory removal and active powers in `data/temporary-effects.json` commit
  through the same recoverable world/player journal before the client is
  updated. Its schema-2 form includes effect after-images; older schema-1
  journals remain recoverable. Reconnecting or restarting retains the original deadline, including
  time spent offline; expired effects are pruned when loaded. Timed color
  takes precedence over a clothing tint while active. Short duration messages
  now show seconds, including Spike Juice's five seconds.
- Seeds and the audited generic provider subset (23 of 41 pinned type-38
  items). Their placement time is persisted locally;
  each map/tile update converts it to the elapsed-seconds layout consumed by
  the official tree/provider renderer, so offline time survives restarts.
  Normal seed placement and splicing require a supporting tile beneath the
  tree, including the current state of conditional-collision blocks. Wooden
  Platforms support planting; One-Way Blocks do not. Rejected attempts retain
  the seed and emit no success sound. See [seed support coverage](docs/seed-support.md).
  Placing a seed onto an immature planted seed now performs local splicing for
  the 951 recipes that are identical across archived schema-23/25/26 catalogues
  and whose result plus both ingredients exactly match the pinned v5.33 IDs and
  types. For ordinary seeds ingredient order is irrelevant; Magic Eggs must be
  applied to the other planted seed. The new result tree starts fresh,
  preserves its background/area-lock parent/facing, and records the official
  `WAS_SPLICED` tile bit across restarts. Mature trees, unknown recipes, and a
  third seed leave the authoritative tile untouched. Every successful splice consumes
  one owned ingredient seed and saves that debit together with the tree. Magic Eggs
  also require solid support beneath the planted seed. Successful splices send the native
  `success.wav` feedback instruction when feedback sounds are enabled. Every ordinary seed placement makes its seed-drop
  decision once from explicit live entropy and persists that boolean with the
  tree; spliced trees always force it off. `/place` and `/fill` use the same
  one-decision-per-tree rule. Ring of Nature records its 2% reduction as exact
  initial age in the same persistent timestamp; it never changes that seed-drop
  decision, accelerates an existing tree, or affects providers.
  Punching an immature timer leaves it intact; normally a mature tree creates
  native persistent world objects for its full safe fruit count and its already
  persisted optional seed. The tree removal and complete object batch are
  saved as one after-image, so an unsafe reward or exhausted object capacity
  leaves the tree intact. With the exact back-slot Tea Basket equipped, that
  persisted fruit/seed batch goes directly to the backpack instead, while
  rarity-based gems stay on the ground;
  a durable world/player journal commits both after-images before any client
  update. A full backpack or stack leaves the tree and inventory untouched.
  Mature Science Stations now produce one Chemical P, B, Y, R, or G after their
  catalogue's 12-hour charge. Their integer weights (64, 120, 140, 175, 525 out
  of 1024) exactly reproduce the conditional rolls in the pinned
  [Gurotopia implementation](https://github.com/gurotopia/Gurotopia/blob/74603b427823dea5ebe0bc35aa1efdd0311ae80e/include/state/tile_change.cpp#L158).
  These are community-derived compatibility rates. The complete selected
  reward must fit in the world object state before the timer resets; object
  capacity failure never selects a different chemical in the same attempt.
  Mature Cow, Chicken, Buffalo, Coffee Maker, Well,
  Sheep, and Tea Set providers atomically drop Milk, Egg, Milk, Coffee, Water
  Bucket, Wool, and Tea respectively, then reset. All eight providers use
  collectible world objects, so a full backpack does not prevent harvesting.
  Sheep yields one Wool bare-handed, or two when the exact Sheep Shears is
  equipped in its hand slot. Nearby same-item drops merge; if the entire reward
  cannot be staged, the provider stays charged. Pickup alone credits inventory
  and plays collection feedback. See [provider drops](docs/provider-drops.md).
  Harvesting a tree below rarity 100 with the exact hand-slot Hand Scythe
  doubles only its persisted fruit/block quantity; its already-persisted
  optional seed stays one. Rarity 100+ trees are unchanged, and failure to
  stage the complete fruit/seed batch leaves the tree intact. The Hand Scythe
  multiplier composes with Tea Basket's direct collection. Their online break
  probabilities are not quantified by the catalogue, so creative mode retains
  both items rather than inventing consumption rolls.
  Provider punches now honor covering-lock access and normal damage, including
  Pickaxe Enhanced Digging. Construction undo preserves spent cooldowns and
  paid seed growth, rejects harvested-tree resurrection, and still reverses
  explicit creative clears; see [growth undo](docs/growth-undo.md). Growing trees
  now take normal damage and can recover their own seed without early fruit or
  gems; see [growing-tree removal](docs/immature-trees.md).
  Classic chests now honor lock access, toggle and accumulate normal damage,
  preserve contents on destruction, and reject closed-chest pickup; see
  [chest interactions](docs/chest-interactions.md).
  Pickup now requires a passable destination and reachable route, and Display
  Box/Transmatter contents require direct lock access; see
  [pickup access](docs/pickup-access.md).
  Repeated punches can remove providers; auto-pickup
  items such as ATM return to inventory only when there is room. Providers
  without an implemented reward retain their charge on surviving punches and
  report that limitation. See [provider punches](docs/provider-punches.md). Supported provider rewards and timer resets are staged together
  before the durable world/player journal is written, so a failed save cannot
  mutate live drops or charge. Grow
  Spray Fertilizer and My First Grow Spray advance a target by one hour,
  Deluxe advances it by 24 hours, and Ultra advances it by at most 30 days.
  Deluxe/Ultra World Spray apply the same day/30-day caps to every immature
  tree in the world. Successful normal use consumes exactly one owned spray and
  saves the debit with the changed tree timestamps. Mature/invalid targets and
  missing inventory consume nothing. World sprays require the local World Lock
  owner and a confirmation dialog, available through tile use or inventory
  activation; Cancel, expired confirmations and repeat replies consume nothing.
  Using a spray on a Display Block retains its separate display behavior.
  See [grow spray coverage](docs/grow-sprays.md) for evidence and remaining UI gaps.
- Editable Signs from the conservative v5.33 allowlist. Wrench one to edit its
  persistent local text. Signs, Doors, Portals and Path Markers now enforce
  owner/listed/public lock access for edits, show private visitors read-only
  views, and discard Cancel/Close submissions. See
  [text editor access](docs/text-tile-access.md) for coverage and remaining travel gaps.
- The eight pinned type-32 objects (including Treasure Chest, Refrigerator,
  Giant Clam, Cooler, and related props). Punching toggles the official
  open/closed tile state; these are not inventory containers.
- Display Block stores one owned item in a locked area. Only the covering lock
  owner can deposit or retrieve it; wrench **Pick it up** or break the block to
  recover it. Full backpacks preserve the contents and block. Last-copy clothing
  unequips, and transfers persist atomically with native item feedback. See
  [Display Block transfers](docs/display-block-transfers.md) for coverage and limits.
- Painting Easel. Its exact discriminator-35 record includes the selected u32
  item ID and mandatory empty string tail. Wrench it to choose any pinned
  catalogue item by ID (or 0 to clear); the visual choice persists locally.
- Spotlight (ID 2646), the complete pinned type-59 family. Its exact v27
  TileExtra is discriminator 22 with no serialized fields. Wrench it to select
  your own local avatar or turn it off; selecting another avatar is still pending.
  The stock character-state spotlight bit
  is layered over the resolved wearable/control profile. The selected tile is
  deliberately session-only, switches cleanly between Spotlights, and resets
  on tile refresh/replacement, world leave/re-entry, disconnect, or restart.
- Country Flag (ID 3394), the complete pinned type-74 family. Its exact v27
  TileExtra is discriminator 33 followed by one u16-length country string.
  Normal placement, `/place`, and `/fill` snapshot the same `pt` country code
  advertised by the local avatar; the flag's country then persists with that
  tile and cannot be edited after placement. The catalogue's flippable flag
  still makes normal placement face with the avatar, while command placement
  uses the right-facing default.
- Storm Cloud (ID 7202), the complete pinned type-126 family. Its exact v27
  TileExtra is discriminator 72 followed by the constructor-default words
  `0, 1, 0`. Normal placement, `/place`, and `/fill` preserve that fixed record
  across restarts. The cloud's unquantified shock timing is intentionally not
  simulated by the server; no mutable tail or Wrench editor is invented.
- Bulletin Board, Guestbook, Scroll Bulletin, and Retinal Scan Data Repository.
  Their posts are stored only in the local world save and shown
  through a Wrench dialog.
- All ten audited Mannequin variants with exact nine-slot clothing records.
  Use owned clothing on one and confirm to transfer a copy into its matching
  slot. Swaps return the previous item, and the last equipped copy is unequipped.
  Wrenching can edit the label or return selected/all clothing; full backpacks
  preserve the complete outfit. Punching a dressed mannequin opens its clothing
  controls. [Transfer checks and remaining fidelity](docs/mannequin-transfers.md)
  cover access, confirmation, persistence and feedback. Snowtopian and Sandtopian Mannequins enforce
  their catalogue restriction against pants and shoes. Will of the Wild and
  Golem's Gift emit the exact conditional two-word state tail with safe zero
  defaults; richer state semantics remain uninterpreted.
- The 44 mapped Weather Machine variants now take ordinary punch damage and
  return to inventory when broken, subject to capacity and covering-lock access.
  A surviving hit that starts at full health toggles weather; repeated hits
  cannot reactivate it until the catalogue Restore delay expires. An identical
  machine also turns off already-matching weather. Removing an inactive machine
  preserves another active source. `/weather list` exposes the same audited
  presets directly. [Weather punching](docs/weather-punches.md) records the
  verification and remaining configurable-controller and GUI/audio gaps.
  New worlds and weather reset use client ID 0; Sunny machines use ID 4.
  Legacy saves and pending transactions migrate with preserved inventory/gems;
  see [weather IDs](docs/weather-ids.md).
- Persistent sandbox controls for command-locked camera zoom, speed,
  acceleration, gravity, punch knockback, build/punch range, instant breaking,
  feedback sounds, account tier, and world weather. Instant break is an explicit
  opt-in; sound feedback and zoom locking are enabled by default. Players now
  spawn without developer flags, including profiles whose old saves enabled
  developer state. Native tile interactions enforce the resolved build/punch
  radius from the player's position: normally three tiles for placement and two
  for punches on each axis, modified by equipped range items, world ownership
  and Xenonite rules. Creative commands
  such as `/place` remain explicit editing tools.
  With instant breaking disabled (the default), Fist hits accumulate against
  the pinned catalogue durability, and actor plus observer receive native damage
  events without an intervening crack-resetting tile replacement. Partial damage heals after each block's
  catalogue inactivity window, matching its Restore value. The Digger's Spade
  exception for Dirt and Cave Background and Poseidon's Digger's Trident
  exception for Ocean Rock and Deep Sand apply inside that same durability
  path.
- A local sandbox profile, opened with `/profile` or from `/controls`, stores a
  protocol-safe 2-24 character display name, level 1-125, and u32 RGBA base
  skin color. Name and skin changes apply immediately; the new level appears on
  the next world entry. The client's normal skin picker is handled locally too.
  The base color feeds the existing wearable resolver, so skin-changing
  equipment can still override it without changing movement, Xenonite, or
  temporary effects. Profile and controls dialogs require Save or Apply;
  Cancel and closing a dialog discard edited fields. Titles and the remaining
  native profile/settings options are tracked separately below.
- Titles are available from the self-Wrench dashboard and Profile. Seven local
  selections now persist in `data/title-preferences.json`: Legendary, Level 125,
  Dr., Mentor, Grow4Good, Content Creator Badge and TikTok Creator Badge. Save
  updates the avatar immediately; Cancel/close discard edits and Hide All clears
  them. The raw profile name remains separate, so renaming does not strip or
  duplicate titles. The native client receives the exact name suffix and country
  flags and owns icon precedence, colors and animation. These selections are
  unlocked for the offline sandbox; earning titles through quests, surgery,
  mentorship or event rankings remains unfinished. Newer title families also
  remain unfinished. Apple/Golden Apple suppression now expires locally. See the
  [title protocol audit](docs/player-titles.md) for evidence and limits.
- Audited mechanical tiles: Gateways expose public access through a Wrench
  editor; opening the editor no longer changes access. SwitcherROOs toggle
  on punch. Dice and Roshambo roll through native damage packets and use
  normal/Pickaxe durability, Restore, public-use permissions and atomic loot
  removal. See [random block interactions](docs/random-block-interactions.md).
  All 27 Checkpoints activate
  through contact requests and take ordinary punch damage with covering-lock
  access. Activation and active-checkpoint destruction save respawn atomically;
  removing the active one restores the Main Door/default fallback. See
  [checkpoint interactions](docs/checkpoint-interactions.md) for tested behavior
  and remaining client presentation gaps.
  All 131 audited switch and audiovisual blocks now accumulate normal punch
  damage and break through the shared reward transaction. Public-use flags
  permit toggling without granting destruction or settings access. The 143
  editable gateways/switches/audio/random/Guardian blocks use context-bound Wrench dialogs;
  audio editors also persist Silenced. Pickaxe, Fire Hose, instant break,
  capacity rejection and restart state are tested. See
  [mechanical interactions](docs/mechanical-interactions.md) for evidence,
  adventure/special-item gaps and remaining GUI/audio verification.
  Guardian Pineapple toggles only on healthy hits, takes normal/Pickaxe damage,
  and returns to the backpack atomically. Its public and Silenced settings
  persist; full-backpack rejection preserves protection. See
  [Guardian interactions](docs/guardian-interactions.md).
- All 128 pinned ordinary type-15 strong tiles use their exact bare eight-byte
  map record. This adds 127 creative blocks beyond the existing Bedrock,
  including the Starship/Federation hull sets, Space, Monochromatic Bedrock,
  and Bedrock Candy. Official worlds treat the whole family as unbreakable;
  this creative sandbox deliberately keeps only the generated final-row ID 8
  permanent so experimental hull art never traps a cell. The three internal
  state carriers -- Data Bedrock 3760, Data Starship Hull 6546, and Data
  Bedrock Candy 14910 -- fail closed with an explanation instead of emitting a
  short record that would desynchronize the client.
- Placement facing now follows the exact common v5.55 rule across every
  already-supported layer, not only fans and audiovisual props. In the pinned
  catalogue that covers 605 of 10,272 supported foregrounds and 43 of 326
  supported backgrounds, including Doors, Signs, providers, Mannequins,
  storage, Spotlight, Country Flag, Storm Cloud, Gateways, Checkpoints, chests, ordinary
  type-15/type-17 blocks, and TileExtra records. Normal click placement copies
  avatar facing; `/place` and `/fill` deliberately use the client's
  right-facing default. The shared
  flipped-X bit composes with public/on state, survives foreground removal when
  a flippable background remains, and is retained by save/load sanitization
  only while a validated flippable foreground or background can use it.
- All seven audited type-60 directional tiles: Summer Breeze, Winter Wind,
  Megawatt Bass Speaker, Starship Turbo Fan, Clover Fan, Conveyor Block, and
  Space Conveyor Block. Normal placement copies the avatar's facing direction
  into the exact flipped-X tile bit; `/place` and `/fill` default unflipped.
  These are ordinary eight-byte tiles with no TileExtra, and the stock client
  owns their pushing physics. The newer provisional type-144 Conveyor Belt is
  deliberately excluded.
- The 28 pinned instant-death blocks (Death Spikes, Guytraps, buzzsaws, mines,
  and the rest of catalogue type 6) detect overlap with the avatar's 20x30
  collision rectangle and respawn at the active checkpoint, then Main Door,
  then generated fallback. A cooldown prevents stale movement packets from
  retriggering a death loop.
- Native type-16 heat and type-25 pain contact bits feed a session-only health
  model without duplicating the client's own burn/ouch feedback or knockback.
  Normal contacts kill in five hits, Asbestos/Heat Resist makes heat kill in
  ten, Spike Juice briefly suppresses heat, simultaneous bits each count once,
  and five seconds without a hit fully recovers. The 10/2-unit numeric scale is
  a normalized emulation of those hit counts, not a claim about an undisclosed
  official HP value.
- The 61 conservative type-12 audiovisual blocks (Boomboxes, lights,
  fireplaces, and similar props) persist their on/off state when punched. The
  eleven jammer/generator/death-mechanic variants remain excluded from generic
  toggling until their dedicated world behavior is implemented.
- All 47 pinned type-122 audiovisual-action furnishings now place as exact
  no-TileExtra tiles and persist the stock client's punch-toggleable on/off
  bit. This includes music players, fountains and lights, plus client-owned
  effects such as Gravity Well pull, Incense Urn particles, and the Burrito
  Broncho Chair pose. The 12 catalogue-flippable members copy avatar facing on
  normal placement; `/place` and `/fill` default unflipped. WOTD Coin, The
  Monster Nian, Cactus Pot Block, and Portals retain their safe generic visual
  toggle only: Hunt, encounter, combat-damage, and beast-spawn behavior is not
  guessed locally.
- Vending Machine and DigiVend now transfer owned stock through the inventory
  picker, retrieve stock within backpack limits, collect conserved WL/DL
  earnings and set either signed price mode. Owner-only controls require a
  World-Locked world, bind replies to the machine, and preserve contents across
  restart or interrupted saves. Filled machines cannot be broken. Buyers now
  select quantities, confirm complete-bundle quotes and pay with WL/DL/BGL,
  receiving exact-value change. Sales enforce warm-up, stock, backpack and
  earnings limits, with cash-register and item-recovery feedback packets.
  Owners can confirm a 4,000-gem DigiVend upgrade while keeping all contents.
  Hubs and original-client GUI/audio comparison remain; see
  [vending inventory coverage](docs/vending-inventory.md).
- Display Shelf and its three audited variants use their exact four-item v27
  record. Wrench one to select owned items from the backpack, swap displayed
  items or take them back. Capacity limits, partial retrieval, lock access and
  filled-shelf protection apply to all variants; see
  [shelf transfers](docs/display-shelf-transfers.md).
- The five audited storage-box variants have persistent local contents. Wrench
  one to deposit or withdraw items. Xtreme levels 1/2/3 hold 20/40/90 stacks;
  Untrade-a-Box and Dynasty Vase hold 20. Multiple stacks may contain the same
  item. Use the backpack picker to deposit, or click a stored stack to choose
  a withdrawal quantity. Live fish deposits are rejected. The official client still
  receives the exact proven empty storage string; the contents are a local JSON
  sidecar, so no unaudited client blob is emitted. A nonempty (or malformed)
  local sidecar is break-protected until every stored item is withdrawn.
  Transfers require World Lock ownership; Untrade-a-Box accepts only
  untradeable deposits, while the other four variants accept tradeable items. Changes are staged before saving and recover together
  after an interrupted write. Untrade-a-Box prevents World Lock removal until
  every box is gone; creative replacement and undo cannot erase or duplicate
  stored items. Depositing the last copy of worn clothing unequips it and
  updates its powers; partial deposits retain equipment, and withdrawals do
  not auto-equip it. See [storage transfers](docs/storage-transfers.md)
  for checks and remaining native behavior gaps.
- Audio Gear and Audio Rack use their exact discriminator-56 notes/u32 record.
  Wrench one to enter up to five validated three-character notes and the raw
  0-100 volume/attenuation value. Their map state is persistent; actual music
  sequencing still depends on the official client's Sheet Music Marker
  behavior and awaits an unlocked smoke-test.
- Phone Booth uses its exact discriminator-19 nine-slot outfit record. Stand
  on it and punch to confirm an atomic swap between the booth and your complete
  outfit. Swaps transfer owned copies and equip the incoming clothes; wrench
  retrieval returns the complete outfit without equipping. World ownership,
  backpack limits, filled-break recovery and atomic saves apply; see
  [Phone Booth transfers](docs/phone-booth-transfers.md). Transmutabooth shares the same mandatory map
  frame and now has permanent local behavior: wrench it, choose two
  exact-client-transmutable clothing items in the same slot, and the functional
  item keeps its local powers while the client renders the selected appearance.
  Links are non-consuming and persist atomically in `data/transmutations.json`;
  the exact client receives its native `OnTransmutateLinkDataModified` mapping.
  Temporary previews and the online gem/economy flow remain deliberately
  unimplemented.

For example:

```text
/item Door 20
/drop Dirt 20
/item World Lock 1
/item Fairy Wings 1
/item Xenonite Crystal 1
/item Dirt Seed 20
/item Ring of Nature 1
/item Ring of Range 1
/item Dreamcatcher Staff 1
/item Hand Scythe 1
/item Tea Basket 1
/item Harvester Of Sorrows 1
/item Fuel Pack 200
/item Hazmat Boots 1
/item Sign 20
/item Display Block 20
/item Spotlight 1
/item Country Flag 20
/item Storm Cloud 20
/items fairy wngs
/weather snowy
/zoom 4000
```

Verified in the official client so far: the synthetic local login, world menu,
v27 world rendering, arbitrary local world creation, creative inventory, basic
placement/removal, authoritative tile resync, Door placement/rendering, and Door
persistence across a full client/server restart. The Door editor also opens in
the official UI, and its desktop-specific dialog-return framing is covered by a
regression test. Binary fixtures cover representative Door/Main Door/ordinary
lock records plus Xenonite, seeds, providers, Signs, Bulletin, Mannequin, and
Display Block, with shared catalogue-family invariants and variable-length
world-stream alignment. The fresh/reset Main Door layout, expanded terrain,
lock, weather, creative browser and local pause/menu/Store actions, local
profile, controls, classic durability/crack progression and both audited
digging-tool exceptions, native inventory Info/Drop/Trash/Favorite actions,
self-Wrench dashboard and Help, audited offline-feature notices, wardrobe
unequip-all, persistent native presets, and exact local death/respawn
preferences, typed/clicked/home saved-world
navigation, seven classic provider rewards, the Sheep Shears double-Wool and
Hand Scythe sub-100 tree-fruit modifier, Tea Basket's journaled direct tree
collection, Ring of Nature planting/splicing timestamps, Asbestos/Hazmat
Lava-family resistance, Ring of Range owned/unowned reach, Dreamcatcher Staff's
rarity-bounded extra-fruit roll, Harvester/Fuel Pack's atomic 10% double-fruit
roll and consumption, permanent Transmutabooth
links, currency conversion,
direct placement, mechanical/toggleable tiles, Portals, vending, display
shelves, and local storage behavior, persistent native dropped objects and
atomic full/partial pickup, journaled inventory-to-object Drop, atomic scattered
block/tree reward objects, and persisted one-time tree seed decisions, plus
directional wind/fan/conveyor framing and orientation, exact Country Flag and
Spotlight framing,
guarded wrench selection, and session-only character-state behavior,
the exact immutable Storm Cloud frame,
the complete type-122 audiovisual-action framing, orientation, toggling and
persistence, catalogue-wide facing for every supported foreground/background,
all 128 ordinary type-15 records with bottom-boundary protection, and the
digest-pinned 951-recipe seed-splicing subset are
unit/serialization tested but still await the next unlocked official-client
smoke-test.

Run the non-UI checks with:

```sh
npm test
```

Run `npm run audit` for a silent, headless catalogue audit. It exercises every
admitted item's placement and save/load serialization in isolated in-memory
worlds, counts mapped wearable/temporary/provider effects, and checks referenced
feedback sound files against the installed private client. `npm run audit --
--json` adds every item and per-type totals. Placement support is not a claim of
complete item behavior, and finding an audio file does not verify its playback.
No game process, network listener, or sound playback is started by this audit.

Run `npm run test:integration` to exercise the actual server through a silent
native ENet client. It creates temporary saves and random loopback ports, checks
the one-use admission proof, login, world entry, inventory commands, Giving
Tree placement/decorations and seasonal gating, provider rewards/cooldowns/full
stacks, block/tree gem generation and redistribution, gem collection/replay
rejection, and Blueberry appearance/sound
instructions. It also checks all six token conversion round trips, three
bucket openings, and all four lock conversions through native activation and
Diamond Lock dialog responses. Glue toggling, every paint color, Varnish, and
the Paintbrush requirement run through native tile requests and replies too.
Door Mover checks cover ownership/space rejection, the changed map records,
world reload, duplicate rejection, and the relocated entry after restart.
Water Bucket tests fill/scoop cycles, empty wet records, building and breaking
in water, preservation through Door Mover, and the native water-speed field.
Fire Hose checks repeated non-damaging punches with normal and instant break,
restoration of the equipped hose after restart, and breaking after unequipping.
Love Potion and Spatula tests cover transformed/facing tile records, consumption,
invalid targets, exhausted stacks, and preservation after restart.
The Love Potion particle test checks effect ID, position, zero optional fields,
single emission, rejection, and absence of replay after restart.
Fire tests cover lighter consumption/rejection, foreground/background ignition,
empty box combustion, Water Bucket/Fire Hose extinguishing, exact particle
frames, and persistence without replaying ignition on restart. The native
suite converts all 33 combustion recipes, checks object updates and remainders,
and preserves them across restart. Inventory Drop/Trash dialogs are exercised
through their real text actions and confirmation responses, covering quantity
conservation, collection, cancellation, replay protection, protected tools,
untradeable-item confirmation, whole-fish weight, and the trash sound instruction.
Profile tests exercise Save, Cancel, close, invalid values, immediate native
name/skin packets, and the normal skin picker. Controls tests verify Cancel,
Apply, camera zoom and suppression of sound instructions. Restart checks saved
name, level, base skin and camera zoom beneath a temporary skin override.
Title tests exercise all seven individual selections and their combination,
Cancel/close, Clear, malformed input, profile navigation, rename, and exact
name/country state after restart. Private binary assertions pin the native
callback, recognized flags, removal of old flags and Legendary icon suffix.
Consumable recovery tests interrupt every journal/world/player/effect write
boundary and verify that both item removal and the original expiry survive
recovery. Native tests consume both apples, reject exhausted stacks, preserve
suppression across restart, and use a short saved fixture to verify that the
live expiry timer restores titles without losing the Blueberry effect.
Recycling is still missing. The suite also
extinguishes 100 fires, checks the single box reward and rejects repeat
punch credit, then restarts and continues at 101 without renewing the milestone.
It then restarts the server and checks persisted rewards, season, decorations,
water/paint/glue flags, and effect expiry. Test processes and temporary saves are
removed afterward. This requires permission
to bind loopback sockets, but opens no game window and plays no sound. Passing
proves these server/network paths; it does not verify rendering or playback.

For an isolated server instance, `--state-dir <directory>` puts saves in its
`data` subdirectory and the startup ticket in `offline-patch-token` under that
directory. `--port` and `--login-port` override the loopback ports; `0` requests
an OS-assigned port printed at startup. Ordinary launches keep their existing
paths and ports, and the admission gate applies to isolated instances too.

## Deliberate limits

Local event timing is now available through `/events` and `/event`. A manual
Carnival run defaults to 72 hours; WinterFest and Lunar New Year default to
14 days. These local durations each accept a
1–744 hour override. Runs can also be scheduled for a future UTC timestamp.
The optional `auto` mode uses an explicit offline calendar: Carnival starts on
the second Friday of each month, and WinterFest on December 15, both at midnight
UTC. Lunar New Year requires explicit start/schedule because its official dates
vary; it has no automatic recurrence. These are reproducible local settings,
not official service dates. Events are
off until enabled. `/event <name> stop` disables both a pending run and recurring
starts. `/event <name> items` opens the existing creative browser for that name.

`data/local-events.json` stores the three independent schedules through flushed
atomic writes. Schema-1 saves migrate without changing Carnival or WinterFest
deadlines, with Lunar New Year initially off. Start/end boundaries survive restarts and time spent with the
server closed; expiration does not restart an event or replay missed runs.
Connected players receive transition notices. This is the event timing layer:
Carnival minigames, Growch, seasonal reward pools, and seasonal music are still
missing. Giving Tree placement now uses the exact client discriminator-28
record and persists its age and 0–100 decorations. During local WinterFest,
Tree Decorations add one percent per use (retained in creative inventory).
Punch/Wrench reports the description's four-hour charge. Mature trees preserve
their charge and decorations because gift pools and post-harvest lifecycle are
still unimplemented. Serialization is checked against the private client
binary; visual decoration, the native countdown, and playback await GUI checks.

The local server supplies a pinned public v5.33 macOS catalogue as a
compatibility bridge, not an exact v5.55 database. Growtopia 5.55 subsequently
caches those server-supplied bytes in its Application Support directory; that
cache equality is expected and is not independent v5.55 provenance. The
inspected client reports 109 media-hash disagreements against its installed
v5.55 resources, so the exact-build-only runtime override follows the client's
own no-download completion path. Some newer items may therefore be missing or
display incorrectly.

This is still a focused local sandbox rather than a complete online-server
reimplementation. Exact online block/tree rates, special gem generators and
bonuses, farmability,
server-only maximum-fruit tables, object merging/decay, remaining provider
reward pools, the current service's exact drop-position distribution, native
encoded container contents, richer special Mannequin state effects,
temporary/economic Transmutabooth flows, NPCs, PvP/PvE combat, economy, store,
accounts, events,
moderation, and many other item-specific families are not implemented. The 18
excluded provider IDs (Winterfest calendars, Item-O-Matics, and Building Blocks
Machine) also fail closed until exact-client captures settle their historical
tail variants. Unsupported placement resends the unchanged authoritative tile
so an unknown TileExtra cannot desynchronize or crash the client.

The three pinned type-15 Data Bedrock carriers are likewise intentionally not
placeable: IDs 3760 and 14910 require paired visual/data lifecycle semantics,
while ID 6546 additionally appends six state words and participates in a
single retained world pointer. The 127 newly supported ordinary type-15 items
do not share that TileExtra.
The newer Conveyor Belt (ID 15486/type 144) also remains excluded: it is outside
the exact v5.55 TileExtra constructor range audited for the seven type-60 wind
items and belongs to the provisional catalogue tail.

The stock v5.55 executable has a compiled inventory deny predicate covering 139
positive IDs (106 are seeds), plus two `flags2` bits. The hash-gated launcher
now bypasses that predicate only in the running process, after independently
checking its exact surrounding instructions; invalid IDs still fail the
original bounds checks. Patch mismatch exits the client before login. Guild
Lock remains excluded because the inventory parser has a second, separate
removal branch and its v27 world record has an unaudited guild tail. Unknown
wearables remain cosmetic until an audited local effect entry is added.

On a multi-display Mac, a launch may occasionally show a gray window before
BGFX initializes. Move the Growtopia window to another display from the macOS
Window menu; the resulting resize triggers initialization without changing the
app or sandbox.

## Profile and redistribution safety

`npm run patch-profile` can build a synthetic local profile from a
credential-free default at `runtime/client-default.save.dat`. It preserves the
default entries, sets the native 25+ age sentinel, and adds only the lab's fake
name/token. The runner does not install it automatically: while Growtopia is
closed, back up any existing
`~/Library/Application Support/Growtopia/save.dat`, then place the generated
`runtime/save.dat` at that path. Never use a real Growtopia account or password
in this experiment.

That synthetic login file is only the loopback bootstrap. The visible local
name, level, and skin color edited through `/profile` live separately in
`data/player.json` and never become online credentials.

Keep the Ubisoft app, artwork, audio, item data, and other original assets
private. Do not package or redistribute them with this project. This lab is for
local scientific interoperability and preservation work only.

## Protocol provenance

The implementation is a small original loopback server, not a fork of a public
private server. Wire layouts and behavior were cross-checked against pinned,
permissively licensed interoperability references (MIT, plus Apache-2.0 for
Gurotopia):

Exact-build ARM64 regression fixtures additionally pin the v5.55 primary-flags
u16 load/store at relative offsets `0xA5B3EC`/`0xA5B3F0`, the common placement
facing block at `0xAAAFA8`, and its tile-bit clear/set helpers at
`0xA8D850`/`0xA8D87C`. This keeps the catalogue flag-bit-0, Tank-state-bit-4,
and tile-flag-`0x20` mapping tied to the hash-gated client rather than a
community convention.

The Country Flag record is pinned directly to that same exact ARM64 slice:
the type-74 constructor at `0xAA3D24` selects discriminator 33 and assigns
`us`, while the discriminator-33 codec at `0xAA0C04` requires item 3394 and
passes its field to the shared u16-length string codec. The local server then
uses its one advertised avatar country when creating the persistent record.

The singleton Storm Cloud is pinned to the type-126 constructor at
`0xAA3AE4`, which selects discriminator 72 and initializes its three serialized
words to `0, 1, 0`. The discriminator-72 codec at `0xAA14C8` writes exactly
those three u32 words, producing a fixed 13-byte TileExtra record with no
variable tail.

The same exact-build fixtures pin the v27 world-object loader call at
`0xAAACCC`, its 16-byte object codec at `0xAC9B0C`, the subtype-14
spawn/modify/delete handler at `0xACBAEC`, and the subtype-11 pickup request
construction at `0x803550`. The implementation therefore writes the proven
`u16 item, f32 x, f32 y, u8 count, u8 flags, u32 UID` footer records and the
native 60-byte object packets instead of relying on a community-only layout.
The inspected client copies subtype-14 X/Y into its object record without
adding random motion. The lab's independently sampled 0-15 pixel tile-loot
offsets follow Gurotopia's maintained Apache-2.0 implementation as a visual
compatibility policy; they are not presented as proof of the current Ubisoft
server's exact drop-position algorithm.

The compact splice sidecar contains only little-endian numeric recipe triples.
Its 951 rows are the stable intersection of the public
[items.dat archive](https://github.com/StileDevs/itemsdat-archive/tree/5815d9af08d5457609df426afe38e763d730b304)
v5.36, v5.46, and v5.47 catalogues, checked against every participating ID in
the pinned v5.33 file; the module records the source commit, file hashes, row
count, and decoded-byte digest. Startup validates the packed count/digest and
every decoded recipe ID/type against the already hash-gated pinned catalogue.

- [GTopia](https://github.com/keichira/GTopia/tree/caaddd843efc5e8b295979a7dd3eb5eb9f005202)
- [GrowServer](https://github.com/StileDevs/GrowServer/tree/1dc04b4b463f512a94bcf8670fe7cfcd29de4faf)
- [Gurotopia](https://github.com/gurotopia/Gurotopia/tree/74603b427823dea5ebe0bc35aa1efdd0311ae80e)
- [growtopia.js](https://github.com/StileDevs/growtopia.js/tree/e27d548718ed2998422289d467fe2049a71ee5bd)

The local launcher and server do not bypass purchases, connect to Ubisoft game
servers, accept real credentials, or redistribute the client/resources. Local
interoperability and reverse-engineering exceptions vary by jurisdiction; this
project is not legal advice.
