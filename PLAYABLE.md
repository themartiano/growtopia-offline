# Gameplay guide

Growtopia Offline is a creative sandbox: you can get any item from the item
browser, build and farm freely, and play with friends on your network. It
isn't a full copy of the online game. The tables below say what works and what
doesn't yet. Installing and starting the game are covered in the
[README](README.md).

## Your first session

1. **Pick a world.** Enter any name (letters and numbers) to create a new
   world. It's saved automatically. If you import optional preset worlds when
   running from source, they appear under **Preset Worlds** in the menu and can
   be claimed as your own.
2. **Get items.** Open **Items** in the pause menu, or type `/items`, and search
   for anything. `/item Dirt 200` gives a specific stack.
3. **Build and farm.** Select a block to place it; punch with the Fist to break.
   Seeds grow into trees; harvest them for blocks and seeds. Splicing two seeds
   works for the 951 known recipes.
4. **Use your backpack.** Each item's Info, Drop, Trash and use actions work
   from the inventory. Walk over dropped items and gems to collect them. Equip
   clothes by using them; many give their usual powers. 100 World Locks
   convert to a Diamond Lock as usual.
5. **Protect your world.** Place a World Lock to claim it. Use the Wrench on the
   lock to make it public, or add players as owners through lock invitations.
   Area locks (Small, Big, Huge, Builder's) protect parts of a world.
6. **Play together.** Wrench another player to see their profile, trade, add
   them as a friend, send a message, or pull, kick or ban them (as world owner). `/msg NAME
   text` sends a private message and `/r` replies. The **Friends** menu shows
   who's online and lets you warp to them.
7. **Make it yours.** `/sethome` sets your home world, and `/home` takes you
   there. Wrench yourself for your profile, titles, worlds and wardrobe.
   `/profile` changes your look; `/controls` holds sandbox settings such as
   instant breaking.

`/help` lists every command. Saves are automatic: quit whenever you like.

## What works

| Area | Works | Not yet |
| --- | --- | --- |
| Building and farming | Placing and breaking (per-block hit counts), shared block damage, seeds, growth, harvests, 951 splice recipes | Exact online drop rates and some farming modifiers |
| Backpack and gems | 500-slot backpack, drops, pickup, gems, trash, recycling (supporter tiers), favorites, equipment, item use recipes, lock conversions, trading | Exact recycling payouts, some special item actions |
| Worlds and locks | World and area locks, access lists, public building, lock invitations, Builder's Lock modes, preset worlds, home worlds, world bans | Guilds |
| Players | GrowID accounts, separate inventories, world chat, `/me`, `/status`, `/who`, private messages, friends, trading, pull, kick and world bans, player profiles and wardrobe | Server-wide moderation tools, achievements, quests |
| Items and effects | Most of the 16,500+ items place correctly; doors, signs, storage, displays, vending machines, weather machines, mechanical blocks, many clothing powers and consumables | Many special powers, machines and item-specific behaviors |
| Progression | Levels and XP from breaking, harvesting and some actions; titles | XP bonuses, milestone rewards, the store |
| Events | Local Carnival, WinterFest and Lunar New Year timing (`/events`) | Carnival games, Growch, seasonal rewards |
| Multiplayer | Up to 32 players on one host over a local network | Playing over the internet without a VPN |

Some items in the item browser may do nothing special yet when used. If
something breaks or behaves oddly, the server log (launcher menu → **Show
Logs**) usually says why. Open an issue with the end of `server.log` and
`game.log`.

## Commands at a glance

| Command | What it does |
| --- | --- |
| `/help` | Lists all commands |
| `/items`, `/item NAME [COUNT]` | Item browser; give yourself an item |
| `/sethome`, `/home` | Set and visit your home world |
| `/msg NAME TEXT`, `/r TEXT` | Private message and reply |
| `/trade NAME` | Start a trade with a player in your world |
| `/pull NAME`, `/kick NAME`, `/ban NAME` | Pull, kick or ban a player from your world (owners) |
| `/kickall`, `/uba` | Kick everyone; lift all bans in your world |
| `/profile`, `/controls` | Appearance and sandbox settings |
| `/account regular\|supporter\|super-supporter` | Account tier (recycling instead of trash) |
| `/events`, `/event NAME start\|stop` | Local seasonal events |
| `/resetworld` | Regenerate the current world (asks first, keeps a backup) |

## Saves

Everything lives in `~/Library/Application Support/Growtopia Offline` (or in
`data/` when running from source). To back up, quit the game and copy that
folder. To move to a new Mac, copy it to the same place there.

The [backlog](BACKLOG.md) lists the remaining work in order of priority.
