# Growtopia Offline

Play Growtopia on your own Mac, or with friends on your home network, with no
official servers involved. Growtopia Offline is a small private server plus a
launcher for the official macOS client. Double-click it, log in with a GrowID,
and play. Worlds, inventories and accounts are saved on your Mac.

> Unofficial fan project. It is not affiliated with or endorsed by Ubisoft. It
> doesn't include or modify the game's files, and it never connects to the
> official servers or uses real Growtopia accounts.

## What you need

- A Mac with Apple Silicon (M1 or newer), running macOS 13 Ventura or later.
- The official **Growtopia 5.62** for macOS from
  [growtopiagame.com](https://growtopiagame.com), installed in Applications.
  Each release supports one client version (see Troubleshooting).
- An internet connection the first time only: the launcher downloads the item
  database (about 6 MB) once. After that, everything works offline.

## Install

1. Make sure the official **Growtopia.app** (from
   [growtopiagame.com](https://growtopiagame.com)) is in your **Applications**
   folder. If you just installed it, open it once and allow it in
   **System Settings → Privacy & Security** (**Open Anyway**), then close it.
2. Download `Growtopia-Offline-<version>-macOS-arm64.zip` from the
   [Releases](../../releases) page and unzip it.
3. Drag **Growtopia Offline.app** into your **Applications** folder.
4. Open **Growtopia Offline.app**. It isn't notarized by Apple, so macOS will
   block it the first time:
   - **macOS 15 and later:** open **System Settings → Privacy & Security**,
     scroll down to the message about Growtopia Offline, and click
     **Open Anyway**. If macOS says the app *"is damaged and can't be opened"*,
     run `xattr -cr "/Applications/Growtopia Offline.app"` once in Terminal.
   - **macOS 13–14:** right-click (or Control-click) the app, choose **Open**,
     then click **Open** again.

   You only need to do this once.

## Play

1. Click **Play**. The first launch takes a few seconds longer while it sets up.
2. Growtopia opens. Click **Play Online**.
3. Start by creating a local account: choose **Create GrowID**, pick a name
   (3–18 letters or numbers) and a password (at least 8 characters), then log in
   with it. After that, the game remembers you for 90 days, or you can log out
   and create additional local accounts anytime.
4. Enter a world name, or pick one from the list, and play.

Closing the game stops the server too. Everything—accounts, worlds, and
inventories—is stored locally on your Mac and saves automatically.

GrowIDs exist only on the server they were created on and never touch real
Growtopia accounts. Passwords are stored only as salted scrypt hashes, never in
plain text. Don't reuse your real Growtopia password.

## Play with friends on your network

Everyone needs a Mac with this app and the same Growtopia version.

**Host:** tick **Let friends on my network join**, click **Play**, then click
**Copy Invite** and send the invite (it starts with `growtopia-lan://`) to your
friends.

**Friends:** click **Join a Friend…**, paste the invite and click **Join**.
Each friend creates their own GrowID on the host's server.

The host's Mac keeps all worlds and accounts, so friends' progress is saved
there. Keep the invite within your group. Up to 32 players can be connected at
once. Only Macs that used the invite can reach the server.

Game traffic on the network isn't encrypted, as in the original game's local
protocol, so only host on networks you trust (your home network, or a VPN such
as Tailscale that puts everyone on one private network). Playing over the open
internet isn't supported. See [LAN play](docs/lan-play.md) for firewall ports
and command-line options.

## In the game

- **Items & admin tools (no commands needed):**
  - Open **Pause → Items** (or tap the **Gems** counter on the HUD, or type
    `/items`) to search and add any block or item to your backpack.
  - Inside the Items browser, click **Sandbox Controls & Profile** for **Admin
    mode** (instant breaking, max reach, unrestricted editing), run speed,
    gravity, camera zoom, weather, and Supporter tier.
  - **Wrench your own character** to open the **Sandbox Dashboard** (Creative
    Items, Sandbox Controls, Name/Level/Skin, Titles, My Worlds, Favorited
    Items, and Help).
- **Everyday gameplay:** build, break, farm and splice seeds; place locks to
  protect your worlds; trade, chat, add friends and send private messages; wear
  clothes with their powers; and set a home world with `/sethome`. Type `/help`
  for the full command list.

See the [gameplay guide](PLAYABLE.md) for a first-session walkthrough and the
full list of what works and what doesn't yet.

## Your data

| What | Where |
| --- | --- |
| Worlds, players, GrowIDs | `~/Library/Application Support/Growtopia Offline` |
| Logs (`game.log`, `server.log`) | `~/Library/Logs/Growtopia Offline` |

The launcher's menu has **Show Saved Data** and **Show Logs**. To back up, quit
the game and copy the whole data folder. Updating the app keeps your data.

**Forgotten password:** the host chooses **Reset a GrowID Password…** in the
launcher's menu, enters the player's GrowID, and gives them the new password.

## Troubleshooting

- **"Growtopia isn't installed"**: install Growtopia from growtopiagame.com
  into Applications, then click Play again.
- **"macOS blocked Growtopia from opening"**: the official Growtopia app isn't
  notarized either, so macOS blocks it until you allow it once. Open
  `Growtopia.app` directly from Applications, allow it in **System Settings →
  Privacy & Security** (**Open Anyway**), close it, and click Play again.
- **"This version of Growtopia isn't supported yet"**: Growtopia updated
  itself to a version whose core hooks changed. Check Releases for a newer
  version.
- **"Another Growtopia Offline game is already running"**: close the other
  session first; only one can run per Mac.
- **The window stays gray** on a Mac with several displays: move the Growtopia
  window to another display from the Window menu.
- **Anything else**: choose **Show Logs** and look at the end of `game.log`
  and `server.log`. Include them when you report a problem.

## For developers

Building from source, running the tests and making a release are covered in
[Development](docs/development.md). Notes on each game system, and the
evidence behind it, are in [implementation notes](docs/implementation-notes.md)
and the other files in [`docs/`](docs/).

## License

[MIT](LICENSE). Third-party notices are included in the repository and app
bundle.
