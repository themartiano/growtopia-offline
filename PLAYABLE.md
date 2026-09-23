# Playable checkpoint

This workspace provides an offline creative sandbox using the installed macOS
Growtopia 5.55 client. Build worlds, collect and manage items, dress your player,
edit your profile, and save your progress. Full game parity is still unfinished.

## September 23 playable build

This checkpoint adds LAN hosting/joining in the launcher, preset-only ownership
transfer through Wrench, private defaults for newly imported locks, corrected
Main Door footing at the first Dirt row, live equipment reach checks, and the
standard quantity field for Drop/Trash/Recycle.

Public build/break access remains available in every world. Older imported saves
may still be public from the previous importer; claim the preset or disable its
public setting to make it private. Existing terrain is preserved; new worlds and
`/resetworld` use the corrected layout.

The full unit suite passes. Focused native protocol checks pass for equipment
reach, recycling/account tiers, and sequential LAN admission for two profiles.
Launcher build, signature and silent self-tests pass. GUI rendering, physical
keyboard input and audio playback remain unverified while GUI testing is paused.
See [LAN play](docs/lan-play.md) for the invitation flow and Internet limitations.

## Start playing

Open **Growtopia Offline** from your Applications folder (or double-click
**Growtopia Offline.app** in this workspace). Choose a local player from the
dropdown, or type a new name, then click **Play**. No Terminal window is needed.
The app remembers your last player and has an optional **Mute game audio** setting.

Close the game to end the session, or use the launcher's **Stop** button. Quitting
the launcher also stops its game and server; closing only the launcher window
leaves the session running. Click its Dock icon to show the window again.

This is a local launcher: it uses the existing workspace, Node installation,
original client and saves. Keep those in place. Developers can rebuild the app
with `npm run build:app`; see [Mac launcher](docs/mac-launcher.md).

The older command-line launch remains available:

```sh
cd /Users/dudas/martiano/growtopia
npm run play
```

Choose an existing local player or create a new handle. To skip the picker:

```sh
npm run play -- --profile OfflineScientist
```

Both launchers start the local server and original client. For command-line
launches, closing the game or pressing Ctrl-C in its terminal stops both.
Clicking Play opens the game and may play
its normal audio; the automated checks do neither. Don't start another server
on the same ports. Detailed prerequisites and troubleshooting are in
[README](README.md#run-the-lab).

The September 18 login fix accepts the installed client's token-only login and
uses the local profile chosen in the launcher. Earlier builds could remain at
“Located server, connecting” because they only handled name-based login packets.
Close that game session (or press Ctrl-C in its launcher terminal), then run the
launcher again to load the fix. Headless regression reproduces the old stall and
verifies item-data download, world selection, entry and profile persistence after
restart; GUI verification remains paused.

## First session

1. Enter `LAB`, or enter a new world name to create your own saved world.
2. Open the pause menu's **Items** browser, or type `/items`. Search for an item
   and add it to your backpack. `/item Dirt 200` supplies a specific stack.
3. Select blocks to build, use Fist to break, and Wrench to configure supported
   objects. Seeds grow and the audited splicing recipes work locally.
4. Use the inventory's native Info, Drop, Trash and activation actions.
   Collect dropped items and gems by moving over them. Wearables equip through
   inventory activation; supported consumables and conversions use that same
   native action, including 100 World Locks to one Diamond Lock.
5. Use `/sethome` to set or clear a personal home world, and `/home` to return
   there (15-second command cooldown). The world selector’s Home action also uses
   your saved home.
6. Open `/profile` and `/controls` for appearance and sandbox settings. Use
   self-Wrench for My Worlds, Player Info, titles, wardrobe and lock invitations.
   Player Info shows tracked connected playtime, its tracking start date, and local account age for newly created profiles. Legacy account age remains unknown.
   Native checks verify its real periodic saves, disconnect and restart.
   Use `/account regular`, `/account supporter`, or `/account super-supporter`
   to set this player's account tier (also available in `/controls`). Regular
   accounts Trash; supporters Recycle with source-backed fixed refunds and
   estimated rarity payouts. Special items may have refunds; unverified values
   are labeled in the dialog. See [recycling evidence](docs/recycling-evidence.md)
   for coverage and source conflicts. These settings do not implement every
   original supporter perk.
7. Place a World Lock to claim the world. Separate local profiles keep their
   inventories and settings while sharing saved worlds.
8. For two connected local players, Wrench each other and choose **Trade**,
   or use `/trade <local profile handle>` from each player.
   Activate inventory items to offer them, accept the offer, then both confirm.
9. Wrench → **Add as friend** sends a local request; the other player accepts
   through the same action. Friends in the pause menu lists online/offline
   friends and lets you send messages, mute, block trade requests or remove a friend.
   Friend Options controls whether friends can see your world in that menu.
   Select a friend sharing their location to warp to their current world.
10. Use `/msg <local handle> <message>` or Wrench → **Send Message** to message
   a connected player; `/r <message>` replies to the last incoming sender.
11. Quit and launch the same profile to continue. Saves are automatic.

`/help` lists local tools. This is a creative economy: item grants and profile
controls are available locally; earning all items, titles and levels through
the original progression is not implemented. Unsupported item-specific actions
may be inert even when an item is available in the browser.

## What is covered

| Area | Current state | Remaining work |
| --- | --- | --- |
| Building and farming | Placement, breaking, shared tile damage, [catalog-wide wiki hit-count audit](docs/hardness-audit.md), seeds, 951 audited splice recipes, growth and harvests | Exact online yields and specialized farming modifiers |
| Backpack and currency | 500-slot backpacks with version-1 packets, native drops, collection, gems, trashing, account-gated approximate recycling, favorites, equipment, supported activation recipes, lock conversions and ordinary player trading | Exact recycling payouts, ownership-key trades, special inventory handlers and exact economic parity |
| Locks and local players | World/area locks, owner/access checks, invitations, revocation, isolated profiles, shared worlds, avatars, world chat, `/me`, `/status`, `/stats`, `/who`, private messages and reciprocal friend requests | Player controls such as Pull/Kick and continued audit of specialized interactions |
| Profile and settings | Name, level, skin, seven title selections, Player Info, age/home sharing with preview, wardrobe, other-player worn-clothes inspection, persistent sandbox controls and saved XP including base block-breaking/tree-harvesting awards | XP bonuses and milestone rewards, achievements, quests, historical activity and remaining native settings |
| Items and effects | Thousands of placeable items; doors, storage, displays, weather, mechanical families, mapped wearable powers (including [294 shared Punch Damage items](docs/punch-damage-equipment.md), [307 Punch Range items](docs/punch-range-equipment.md), and [86 Build Range items](docs/build-range-equipment.md)) and consumables | Many special powers, machines, encounters and item-specific behavior |
| Seasonal events | Persistent manual, scheduled and recurring local timing; notices and item shortcuts | Carnival games, Growch, rewards and seasonal music |
| Presentation | Original installed graphics/audio assets; tested packet and binary contracts for many actions | Original-client GUI regression and actual sound/effect playback checks |

## Measured coverage

The 2026-09-15 catalogue audit reports:

| Measurement | Result |
| --- | ---: |
| Catalogue records | 15,796 |
| Records admitted by the inventory safety check | 15,793 |
| Successful placement and save round trips | 10,599 |
| Placement errors / save mismatches | 0 / 0 |
| Wearable records | 3,830 |
| Wearables with explicitly mapped powers | 120 |
| Consumables with mapped timed powers | 8 |
| Classic provider reward mappings | 8 of 41 provider records |

These are separate measurements, not a completion percentage. Wearables and
consumables generally aren't placeable, and many clothes are cosmetic. The
provider placement codec supports 23 of 41 records, while eight have working
reward mappings. An admitted
item or a serializable tile does not establish its complete gameplay behavior.

The unit suite now has **1,026 passing tests**, including silent FMOD initialization,
UTF-8 world chat, player inspection and Xenonite editing permissions.
The latest complete unit run used `DEVELOPER_DIR=/Library/Developer/CommandLineTools`
because the selected Xcode installation requires license acceptance. No system
setting changed.
The complete native ENet regression at checkpoint `2a392a7` passes **123 groups**,
including login, gameplay, multiple local players, chat, Wrench inspection and
restart/recovery. This includes Xenonite multiplayer
coverage for world-wide power changes, access checks, removal, Undo and restart;
see [Xenonite multiplayer](docs/xenonite-multiplayer.md).
Shared creative reset also has native coverage for occupant reloads,
preserved player assets and confirmation expiry; see [shared reset](docs/shared-world-reset.md).
Checkpoint checks cover other-player removal and saved selections for
traveling/offline profiles; [checkpoint coverage](docs/checkpoint-interactions.md).
Startup recovery also checks interrupted checkpoint cleanup before player
admission, including failed writes and retry.
The native trading flow and two-player journal have focused headless
coverage for negotiation, confirmation, cancellation, interrupted exchange recovery
and both inventories after restart. Native transfer effects and sound cues have
packet, recipient-scope and suppression checks; see [trade progress](docs/trading-evidence.md).
Private messaging has focused native coverage for cross-world delivery, replies,
composer expiry, Jammer location masking and sound suppression; see
[private messages](docs/private-messages.md). Active Signal Jammers also hide worlds
from the shared selector; direct entry and saved toggle state have native coverage.
Personal My Worlds and Recently Visited sections retain known jammed worlds, with
per-profile history and restart checks; [personal navigation](docs/personal-worlds.md).
Personal navigation was added after the 123-group baseline and has focused native
coverage. The newer full run at `3f81d4b` completed 117 groups before a navigation
fixture failed on history retained from earlier cases. That fixture is corrected;
a complete passing regression of the newer integration is still pending.
The corrected run at `9b46e63` completed 120 groups, then timed out waiting for
the inventory update after confirming Drop in the 500-slot fixture. A shorter
four-group reproduction identified random drop scatter onto the Main Door from
the test's spawn position. Moving the fixture avatar into clear air fixes the
sequence; all four groups now pass. A full regression remains required. Failed
native runs now retain their temporary fixture directory and inventory waits
report recent server feedback to preserve the evidence needed for diagnosis.
The next full run at `4639671` stopped after 114 groups during simultaneous
disconnects: avatar removal attempted to send to a closed native peer. A
server-wide live-connection guard now covers outbound sends; complete regression
success remains pending.
The full run at `9fb79d5` stopped after 67 groups on an inventory-only fixture
save: omitting its profile reset the level while preserving XP. Partial saves
now retain the saved profile by default; the XP consistency check remains strict.
Partial saves also retain equipment, controls and respawn when omitted. Focused
native checks pass for that follow-up and for base XP from extinguishing fires,
supported-provider harvests and supported temporary consumables, including
restart and interrupted-save recovery. Experience Potion inventory activation
also has focused native coverage for its 10,000 XP, multiple level-ups, recipient
scope, rejection and interrupted-save recovery. Official capped consumption and
milestone rewards remain unverified or incomplete.
Eleven ordinary foods now have native coverage for activation, feeding another
player, debit/XP, recipient feedback and recovery; see [ordinary food](docs/ordinary-food.md).
Pull now works through `/pull <local handle>` and eligible Wrench menus, with
native target-area, revoked-access, movement and trade-cancellation checks;
see [player controls](docs/player-inspection.md#pull-integration). Kick remains pending.
The full run at `206dfbc` failed after 103 groups when the local-identity fixture
reset a profile while retaining its old XP. The fixture now explicitly clears
XP with that reset, and its focused check passes with inherited lower-level XP.
A complete passing regression of these newer changes remains required.
The next full run at `1edb911` failed after 105 groups: world chat earned XP at
a custom level, then the world-power fixture replaced its profile without
resetting XP. An audit corrected all 15 remaining fixture profile replacements
with explicit XP resets. The four-group `--xp-fixture-transitions-only` sequence
now passes chat → world powers → trade recovery → trading. Production saves
still reject mismatched profile/XP levels; partial-write preservation is unchanged.
The complete regression includes friendship coverage for
reciprocal consent, menu settings, mute/trade enforcement, removal, friend warp,
login/logout notifications, offline elapsed times, selected-friend batch editing, restart and failed saves; [friendships](docs/friendships.md).
`npm run audit` passes placement/save checks;
all 31 referenced sound files are present locally. Actual visuals and
audio playback remain unverified for this checkpoint. An earlier silent GUI
session verified only start-screen rendering, then GUI testing was paused at
the user's request; see [silent launch verification](docs/silent-launch.md).

The catalogue is a provisional v5.33 bridge used with the exact inspected
v5.55 client. Newer items and some media can be missing or mismatched. The
remaining work is substantial; there is no defensible overall percentage until
the full set of required behaviors has been enumerated and checked. The
[ordered backlog](BACKLOG.md) retains the detailed common-first work list.

## Saves and portability

Player/world state lives in `data/` in this workspace. With the game and server
closed, copy that whole directory for a backup, keeping profiles, worlds and
journals together. Don't delete it to update the code. Runtime assets, native
build outputs and launch capabilities live in `runtime/` and remain private.

This checkpoint uses the already installed original app and local catalogue;
it is not a self-contained distributable game bundle. The original assets,
credentials and player/world saves are excluded from Git. Other operating
systems and client builds have not been verified.


Focused native checks accept exactly one supported filter. Run
`npm run test:integration -- --list-checks` to list them, or
`npm run test:integration` with no filter for the complete suite. Unknown or
combined filters now fail immediately with exit code 2, before catalogue reads
or server creation; they cannot silently trigger an unintended full run.
