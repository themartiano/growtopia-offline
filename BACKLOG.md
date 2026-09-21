# Offline Sandbox Backlog

This list tracks the remaining work required for full offline parity, including
UI interactions, gameplay, item behaviors, effects, sounds and timed events.
Passing headless tests alone does not establish rendering or audio fidelity.

The [playable checkpoint](PLAYABLE.md) summarizes launch instructions and measured
coverage. Pocket Lighter now rejects the protected tile families and blocks
beneath checkpoints/team flags without consuming supplies, while retaining
public ignition of ordinary dry blocks; see [fire immunity](docs/fire-immunity.md).

## Execution order: common gameplay first

Prioritize by how often players use a feature, as requested by the user. The
technical inventory below is not the implementation order. Finish an active
verification/checkpoint, then work from this order:

1. **World locks and access:** placement, ownership, public/private settings,
   access permissions, area-lock boundaries, removal and persistence.
   Shared checks now enforce owner/access-list/public permissions for ordinary
   placement, generic breaking and mature-tree harvesting, with area-lock
   precedence and owner-only lock placement/removal/settings. Unauthorized
   ordinary punches now reject before damage accumulation and resync the tile.
   Water edits honor listed access, while public-only access is insufficient
   and firefighting retains its stranger exception. Self-removal now works through
   the lock dialog and `/unaccess`, with ownership and other access preserved.
   Paint, Varnish and glue now honor owner/listed/public access and area overrides.
   World owner/admin name colors now update on entry, travel, lock changes and
   access removal, with title formatting preserved. Area locks now expose Ignore
   empty air; Re-apply follows connected foreground/background, while entry and
   Door Mover preserve saved boundaries. Builder’s Lock exposes build-only and
   limited-admin controls; limited admins now retain the selected action. See
   [coverage settings](docs/area-lock-settings.md) and [Builder controls](docs/builder-lock.md). Continue auditing
   specialized punch, wrench and consumable paths. Providers now enforce shared
   harvest/break permissions, area precedence and Builder settings;
   see [provider punches](docs/provider-punches.md). Multiple local identities now
   select isolated player files at login, share worlds, and use actor-bound
   transaction recovery. Native clients exchange avatar/movement/appearance and
   changed tile updates, with separate inventory/gem transfers and duplicate-login
   rejection. Shared tile damage now combines players and tool strengths while
   preserving progress through denial, public use and travel; see
   [shared damage](docs/shared-tile-damage.md). The launcher now offers an existing/
   new local-profile picker and explicit `--profile` selection, bound to its
   one-use launch proof; [launcher profiles](docs/launcher-profiles.md).
   Rendered picker/original-client verification and broader multiplayer effects
   remain shared-system priorities before more individual jammer work.
   Owner-issued invitations now use the native player picker, explicit self-Wrench
   acceptance and owner revocation for every supported lock. They bind stable
   users to current sessions, expire after travel/disconnect/tile changes, and
   save before publishing access; [lock invitations](docs/lock-invitations.md).
   See [local identities](docs/local-identities.md). Lock creation and Door
   Mover now accept an acting player ID; all 25 placeable locks are checked for
   ownership and inventory isolation. See
   [permission coverage](docs/lock-permissions.md).
   Ordinary chat and `/me` role-play actions now publish native speech-bubble and console packets to all
   players in the same world, with Unicode preserved and commands kept private;
   `/who` now lists current-world players and labels their avatars only for the
   requester, using current title/access names.
   See [world chat](docs/world-chat.md). Other-player Wrench now shows live worn
   clothes with menu contexts invalidated by travel/disconnect. Pull/Kick,
   friends, chat moderation and original-client presentation remain
   unfinished. Reciprocal Wrench friend requests now save both users atomically,
   expire on travel/disconnect and survive restart. Friends lists online/offline
   profiles, offers a bound cross-world message composer, and confirms removal,
   private-message/emote muting and incoming trade
   blocking. Friend Options persists location sharing and controls current-world
   text in friend details. Warp rechecks the friend's current shared world before
   ordinary world entry. Login/logout alerts now honor saved notification settings
   and the separate feedback-sound preference. Offline friend rows show persisted
   elapsed time since acceptance or an observed logout. Edit Friends now toggles mute/trade blocking and removes selected online/offline
   friends in one confirmed atomic batch. Non-friend ignore remains pending; [friendships](docs/friendships.md).
   See [inspection and Pull evidence](docs/player-inspection.md).
   Pull now has command/Wrench integration with target-area checks, listed/owner
   access, controlling-owner protection, stale-context rejection and trade
   cancellation. Native checks pass; Kick, Builder-specific and mixed-owner
   edge rules still need work.
   Private `/msg` and `/r` now route across local worlds, and Wrench offers a
   guarded Send Message composer. Signal Jammer toggles and masks message
   locations; the shared saved-world selector now hides actively jammed worlds,
   including LAB, while direct entry remains available. Personal owned/recent
   world sections now use live ownership and isolated saved visit history, with
   native restart/failure coverage. Owned-world acquisition ordering and Jammer
   Wrench settings remain incomplete; [personal navigation](docs/personal-worlds.md).
   See [private messages](docs/private-messages.md).
   Ordinary trading now joins both players through Wrench or `/trade <handle>`, uses native inventory
   activation/quantity offers and bilateral final confirmation, and journals both
   inventories before publication. Offer changes, inventory changes, travel,
   disconnect and stale replies cannot complete old terms. Failed commits stop
   the server and recover before admission. Headless tests cover native exchange
   and interrupted saves; [trade evidence](docs/trading-evidence.md). Ownership-key
   trades, request preferences, history and sound/animation fidelity remain open.
   Completed trades now publish native mode-3 transfers to same-world avatars
   and reference sound cues to participants according to their feedback settings.
   Replay, cancellation and failed commits emit no transfer feedback. Native
   byte/timing/scope tests pass; rendered motion and audible fidelity are unverified.
   Chat and both inspection pages now use current avatar name formatting,
   including lock access, titles, rename and temporary title suppression.
   Xenonite edits, placement, removal and Undo now refresh every same-world
   player's powers. Its editor rechecks direct covering-lock access and offers
   read-only visitor settings; see [Xenonite multiplayer](docs/xenonite-multiplayer.md).
   Creative world reset now preserves shared world identity, reloads every
   occupant and rejects stale confirmations; [shared reset](docs/shared-world-reset.md).
   Checkpoint removal now clears matching respawns across connected, traveling
   and offline profiles, including creative removal and replacement. Shared
   presentation still needs work;
   [checkpoint coverage](docs/checkpoint-interactions.md).
   Full-world reset uses the same cleanup, including offline profiles, while
   preserving checkpoint selections in other worlds.
   Startup recovers incomplete checkpoint cleanup after the existing transaction
   journal and before player admission. Failed profile writes prevent readiness;
   retry is idempotent. This recovery uses sequential profile saves.
2. **Everyday building and inventory:** placing/breaking blocks, planting,
   splicing and harvesting; dropping, collecting, trashing and recycling;
   stack limits, gems, WL/DL/BGL conversion and inventory double-click actions.
   Normal item use must consistently consume owned inventory, not only locks.
   Mannequin dressing now transfers owned clothing and returns replaced/cleared
   items atomically instead of creating visual copies. Display Blocks now store
   one owned item, enforce covering-lock ownership, and return contents through
   wrench retrieval or destruction with capacity checks and atomic saves. See
   [display transfers](docs/display-block-transfers.md). All four Display Shelves
   now use owned backpack pickers, return replaced items, stop Take All at the
   first capacity failure, enforce lock access and protect filled shelves.
   Completed partial returns save atomically. Building undo now protects shelf
   contents, Display Blocks, mannequin clothing, and vending stock/earnings
   against stale snapshots after inventory transfers; see
   [shelf transfers](docs/display-shelf-transfers.md). Vending/DigiVend owner
   controls now transfer owned stock, retrieve partial stacks, collect WL/DL
   earnings and save signed prices atomically. Raw stock/earnings edits are
   removed, filled machines are protected, and replies are context-bound.
   Buyer quantity/confirmation now checks live offers, warm-up, stock, capacity
   and earnings limits; WL/DL/BGL payment and change conserve value atomically.
   DigiVend upgrades now use a separate 4,000-gem owner confirmation and
   preserve stock, price, earnings and warm-up with an atomic gem debit.
   Next: hubs and original-client comparison of buyer presentation, bundle
   rounding and BGL denomination choices. See
   [vending inventory coverage](docs/vending-inventory.md).
   Atomic world/inventory placement now covers ordinary foreground/background
   blocks and seeds, and ordinary splicing. Owned planting/splicing now checks
   supporting collision below, sharing the Magic Egg rule; see
   [seed support coverage](docs/seed-support.md). Generic auto-pickup block recovery
   returns items directly to inventory with atomic ownership/removal saves.
   Phone Booths now exchange owned nine-slot outfits, require world ownership,
   return complete outfits through wrench/break with capacity checks, and
   commit inventory/clothing/world together. See [Phone Booth transfers](docs/phone-booth-transfers.md).
   Continue auditing special item-use handlers. Water now consumes on filling
   and extinguishing, with reference-based scoop recovery and atomic saves.
   Door Mover now consumes one device with
   its relocation transaction. Paint/varnish and glue now
   save successful application debits with the tile; glue removal retains the
   required owned bottle. Owned growth sprays
   now consume one item with their growth transaction and world confirmation.
   Keep explicitly invoked creative
   commands separate. Audit existing integration fixtures that assumed free use.
3. **Everyday player UI:** clothing/equipment, profile and skin color, titles,
   settings, doors/world travel, respawn and the dialogs supporting these flows.
   Signs, Doors, Portals and Path Markers now check lock access at open/submit,
   show read-only visitor views, and make Cancel/Close discard changed fields.
   See [text editor access](docs/text-tile-access.md). Closed source doors and
   portals now enforce owner/listed/public/unlocked access before traversal,
   with denial feedback and client freeze/camera recovery; see
   [door traversal access](docs/door-traversal-access.md). Password Door (762)
   and Haunted Door (4190) now use bound prompts, case-insensitive matching,
   reference distance checks, cancellation and failure feedback, and persistent
   longer passwords; see [password doors](docs/password-doors.md). Their
   profanity replacement and exact GUI/audio fidelity remain unverified.
   Current destination
   selection skips closed IDs, matching the pinned GTopia reference; do not
   change that rule based solely on an assumption about owner access.
   Personal `/sethome` and `/home` now persist per profile, use ordinary world
   entry and enforce an identity-scoped 15-second cooldown. Native checks cover
   restart and failed saves. The lobby Home action now uses the saved home and
   reports missing-home failure instead of always entering LAB; [home world](docs/home-world.md). Public home-profile
   personalization remains incomplete. Self-Wrench My Worlds now lists the home
   and full owned-world set, with current-ownership checks and shared home cooldown.
4. **Common progression and tools:** broadly used consumables, modifiers,
   storage, trading/economy and other frequently encountered gameplay systems.
5. **Seasonal systems:** complete Carnival, WinterFest and other timed events,
   including schedules, core activities and rewards.
6. **Uncommon and rare content:** specialist machines, individual rare items,
   niche reward pools, cosmetic variants and their remaining effects.

Audit existing implementations against the actual expected behavior rather than
treating a passing test as proof of completeness. Research catalogue, packet or
asset gaps when they block the next common feature; do not let isolated item
research displace common gameplay. GUI testing is paused at the user's request;
previous GUI permission is no longer active. Use silent/headless verification
until explicitly re-enabled, and track visual/audio gaps explicitly.

## Technical gap inventory

1. **Exact v5.55 item catalogue.** The pinned v5.33 Mac catalogue is stable but
   provisional; the v5.55 app has newer resources and 109 media-hash
   disagreements. Acquire or reconstruct a matching private catalogue before
   claiming every newer item is exact. The user-supplied Windows NSIS installer
   dated 2026-08-18 was also inspected without executing it: it contains both
   desktop executables and their resource trees, but no bundled `items.dat`, so
   it is useful as a second binary/resource reference rather than a direct
   catalogue source.
   Schema 22 also predates the recipe tail used by v5.55's newer parser. Local
   splicing therefore uses a separately digest-pinned 951-recipe intersection
   whose triples are unchanged in archived v5.36, v5.46, and v5.47 catalogues
   and whose participating IDs all match this pinned catalogue. The six
   changed/post-v5.33 result IDs remain excluded rather than being guessed.
2. **Remaining TileExtra families.** Bunny Egg type 51 now has byte-pinned
   discriminator-15/u32-counter evidence in [Magic Egg evidence](docs/magic-egg-evidence.md).
   Owned single-egg placement/growth and the persistent counter are implemented.
   Growth now emits the exact native particle instruction, including its client-owned
   sound path. Twelve fixed hatching reward ranges and seven-color pastel selection
   at 10–19%, plus Bonnet/Bowler hat selection at 40–49%, are implemented. Bulk absorption,
   random reward pools and Egged effects remain outstanding; current wiki rewards
   conflict with the older server table.
   Unsupported records continue to fail
   closed so one wrong variable-length record cannot desynchronize the rest of
   a world. Add them family-by-family only when their v27 layout is confirmed
   by independent parser fixtures or an exact-client capture. Phone Booth and
   Transmutabooth now have their exact shared discriminator-19 frame. Permanent
   account-local Transmutabooth links use the exact v5.55
   `OnTransmutateLinkDataModified` grammar and a strict local sidecar; temporary
   previews, gem costs, and the official server-authored dialog remain deferred
   instead of being guessed. Painting Easel
   now has its complete discriminator-35 frame and a bounded favorite-item
   dialog; its trailing string remains constructor-empty until that field's
   meaning is proven. Spotlight, the sole pinned type-59 item (ID 2646), now
   has its exact discriminator-only type-22 frame, guarded native player-picker
   dialog, and one-player character-state effect. Its target NetID remains
   intentionally session-only, matching the exact codec's empty write path and
   runtime reset on read; it is never stored in a world save. Country Flag, the
   sole pinned type-74 item (ID 3394), now carries its exact discriminator-33
   u16-length country string, snapshots the local avatar country at placement,
   persists it, and deliberately has no post-placement editor. Storm Cloud,
   the sole pinned type-126 item (ID 7202), now carries its exact immutable
   discriminator-72 constructor record (`0, 1, 0`) through placement and
   persistence; its catalogue does not advertise a Wrench editor, and the
   server does not invent unquantified shock damage or timing.
   Giving Tree now has its exact discriminator-28 frame, persistent age and
   decoration percentage, and local WinterFest-gated decoration up to 100%.
   Its four-hour server charge follows the pinned item description. Gift pools,
   lifecycle flags, native countdown, and visual rendering remain unverified;
   mature trees retain their charge and decorations until rewards are supported.
   Kranken's Galactic Block remains fail-closed even though its type-141
   discriminator-80 frame is narrowed to two u32 words with constructor values
   `0` and `0xffffffff`: its color/pattern mutation dialog is server-authored,
   and the exact return grammar and authoritative mutation rules are not in
   the client. Friends Entrance likewise remains deferred because its
   discriminator-81 words are coupled to an online friends-list access check.
   Placement facing itself is no longer family-deferred:
   all already-supported foreground/background paths use the exact common
   v5.55 rule, while any future TileExtra family must pass its proven record
   through that same helper. The seven pinned type-60 wind/fan/conveyor items
   are ordinary no-TileExtra tiles; Conveyor Belt 15486/type 144 remains
   excluded from that family until the provisional catalogue tail is matched
   to the exact client. The 127 newly admitted ordinary type-15 strong blocks
   are exact bare tiles;
   three internal records remain deferred instead of being guessed. Data
   Bedrock 3760 and Data Bedrock Candy 14910 need discriminator-42 state paired
   with the corresponding visual block, while Data Starship Hull 6546 also
   appends six state words and uses a retained per-world pointer. They must not
   be exposed as ordinary creative placements.
3. **Native container blobs and rewards.** Chests currently animate, seven
   classic providers drop collectible items before resetting, other audited providers retain
   their charge until rewards are implemented, and mature trees harvest. The five audited storage
   variants now have persistent local-only deposit/withdraw dialogs. Their
   client-facing record remains the exact empty string, and nonempty/malformed local sidecars are
   break-protected. Native v27 dropped-object framing, persistent object UIDs,
   creative `/drop`, the inventory's conserved and journaled Drop transaction,
   exact subtype-11 pickup validation, and journaled full/partial
   object-to-inventory transfer are implemented.
   Gem objects now credit a durable signed-32-bit balance with the exact native
   OnSetBux types. Collection journals the balance and object removal together;
   overflow, repeat pickup, interrupted saves, and restart recovery are tested.
   Normal block/tree gem generation now uses pinned community rarity rolls.
   Same-tile gems are redistributed into 1/5/10/50/100 denominations, preserving
   value and reusing existing IDs before removing excess or spawning new objects.
   Tile removal and reward objects persist together; native tests cover packet
   updates, repeat punches, restart and later collection. See `docs/gem-loot.md`.
   Lucky bonuses, exceptional gem generators, ATM generation and gem spending
   remain missing; exact current online rates and rendered feedback are unverified.
   Growtoken, Caduceus, Wolf Ticket, Zombie Brain, Mac n' Cheese Star, and
   Buckazoid currencies now support both description-exact 100:1 conversion
   directions. The three war-balloon buckets open into 100 matching balloons.
   These conversions and the existing lock conversions stage their inventories
   before saving, preserve other player state/gems, and reject partial results.
   Network activation/dialog paths, duplicate activation, capacity, persistence,
   and failed writes are tested; token earning/spending and balloon combat remain
   missing, and visual/audio behavior beyond the existing lock cue is unverified.
   Nine pinned community inventory recipes now cover Dragon Bone, Lock of Black
   Fur, Devil Wing Fragment, Party Confetti, Emerald Shard, Ruby Shard, Comet
   Dust, Antimatter Dust and Cape Tatters. Four wearable results automatically
   equip in the same saved player after-image. Tests cover exact one-batch
   consumption, capacity rejection, repeated activation, failed writes, native
   appearance packets and restart. Remaining recipes and craft-specific visual
   effects/sounds still need implementation or verification.
   Native ENet tests now exercise the actual inventory Drop/Trash dialogs,
   quantity confirmation, collection, cancel/replay handling, protected tools,
   trash.wav instruction and restart persistence. Untradeable catalogue items
   cannot be dropped and require a second trash confirmation; the server binds
   the item/amount, revalidates the current stack and rejects replay or a skipped
   confirmation. Fish Drop/Trash require their full weight. These rules use
   pinned community implementations, not an exact online-service capture.
   Native Drop now follows movement-facing with bounded scatter and the
   reference's sprite-origin conversion, checks displayed-tile collision,
   rejects the white Main Door and tiles already holding 20 objects, and
   rechecks after a moved/turned confirmation. Headless tests cover rejection
   without mutation, native talk bubbles, optional sound instructions and
   collection after the twentieth stack. See `docs/inventory-drop-placement.md`
   for reference details. Top/left sprite origins down to -8 now survive
   staging, save/load and map serialization, fixing rejected edge drops and
   top-row gem rewards. Native tests verify signed coordinates, inventory debit,
   restart and collection from an in-world avatar.
   Ordinary native Drop now compacts same-item objects by sprite-center tile,
   preserves surviving IDs/positions, deletes absorbed objects and allocates
   only a centered overflow stack. The inventory debit and all object changes
   are journaled together; crash-phase recovery, native modify/delete/spawn
   packets, replay rejection and restart pickup are tested. Fish weights remain
   separate. Pickup now follows GTOSLatest's explicit one-fish-per-species rule:
   a second catch stays in the world, emits native Item maxed feedback, and
   becomes collectible after the held fish is removed. Other species are
   independent, Info labels fish weight, and network tests check preserved
   weights, replay and restart. Catch generation, per-species weight limits,
   training, and tank interactions still need implementation/verification.
   Partial ordinary pickup now fills available backpack space, retires the old
   object UID and saves a centered remainder under a fresh UID. Native collector
   packets precede authoritative inventory/gem updates to account for the
   client's local pickup credit. Actual write-failure recovery, packet ordering,
   quantity feedback, replay after freeing space, and restart collection are
   tested. See `docs/object-pickup.md`; rendered pickup feedback remains unverified.
   Recycling now has user-authorized approximate rarity payouts, atomic removal
   and gem credit, native label switching and per-player Regular/Supporter/Super
   Supporter configuration through `/account` and `/controls`. Exact online
   payouts and other supporter benefits remain unverified/incomplete. Public server
   references have incomplete/conflicting payout implementations. A further
   pinned GTPS3 implementation depends on an absent external gem-range table;
   its store overrides also include historical/custom values. See
   `docs/recycling-evidence.md`. Source-linked data now handles eight explicit positive
   refunds, a curated 35-item legacy store list at 10%, and dated zero-value
   exceptions before applying the ordinary per-item rarity estimate. A separate
   source-price approximation adds 11 older direct purchases, divides by copies
   purchased, and labels its results as estimates; its 2016 cutoff is an offline
   assumption, not a verified eligibility boundary. Unknown
   specials are labeled unverified. Vaccine Drop has a wiki/user conflict; exact
   random weights, remaining special/store values and fish rewards remain open.
   Native Drop and Trash protect Fist and Wrench. Equipped clothing can be
   removed: partial stacks keep their equipment, while the last copy clears
   the corresponding slot and republishes appearance and powers. Drop journals
   equipment, inventory and object changes together; Trash saves inventory and
   equipment in one player after-image. Tests cover failed writes, partial and
   last-copy operations, untradeable confirmation/cancel/replay, restart and
   pickup without automatic equip. See `docs/equipped-inventory-removal.md`.
   Successful ordinary Fist removals now
   stage a conservative block/adjacent-seed reward together with the removed
   tile, and mature trees stage their persisted fruit/optional seed batch with
   the tree removal; a staging failure leaves the source tile intact. Each
   reward object gets independent 0-15 pixel X/Y scatter inside its source tile
   and persists that final position. Ordinary tree seed decisions are rolled
   once at planting and persisted, while spliced trees force the decision off.
   Those probabilities and the visual scatter are explicitly community-derived
   compatibility policy, not a claim about the current online service. Native
   nonempty storage encoding, exact online drop positioning/farmability/gem/
   maximum-fruit tables, merging for other object-producing actions, object
   decay, and remaining random/conditional
   provider reward pools still need proven behavior. Cow, Chicken, Buffalo,
   Coffee Maker, Well, bare-hand Sheep, and Tea Set now drop their
   conservative single classic output atomically before resetting.
   Science Station now has its 12-hour, one-chemical reward with explicit
   entropy and the pinned community implementation's weighted pool. All eight
   implemented provider rewards stage world drops and timer resets together
   before journaling; failed persistence leaves live state untouched. Full
   inventory stacks no longer prevent harvest; pickup handles capacity and
   collection feedback. See [provider drops](docs/provider-drops.md). Equipping
   Sheep Shears in its exact hand slot now applies its description-pinned
   two-Wool reward atomically; other equipped-provider modifiers remain deferred.
   Providers now accumulate normal damage and can be broken while charging,
   with catalogue auto-pickup recovery and capacity checks. Ordinary Pickaxe
   now supplies its Enhanced Digging bonus through the shared equipment table.
   See [provider punches](docs/provider-punches.md).
   Construction undo now preserves live seed/provider growth during background
   restores and rejects harvested-tree resurrection or incompatible later growth
   changes. Explicit creative clears remain undoable using captured post-edit
   growth state. See [growth undo](docs/growth-undo.md).
   Growing trees now reach shared permission/damage/removal, with same-seed
   ground recovery and no early fruit/gems. Mature trees still harvest first;
   the 50% seed return is explicitly a community compatibility rate pending
   live verification. See [growing-tree removal](docs/immature-trees.md).
   All eight classic chests now toggle on surviving punches, accumulate shared
   damage, enforce lock access, and preserve contents on removal. Closed-chest
   item/gem pickup is rejected using the object center; open pickup retains the
   normal capacity rules. See [chest interactions](docs/chest-interactions.md).
   Pickup now checks destination collision and a cardinal route from the saved
   player position, including gateway access and platform traversal. Display Box
   and Transmatter Field require direct covering-lock access even in public
   worlds. Rejected item/gem requests preserve state; opened routes admit pickup.
   See [pickup access](docs/pickup-access.md). Special entrance memberships,
   per-player adventure reversals, Storm Cloud collision, and exact live-client
   movement/range behavior remain unverified or unfinished.
   All 131 audited switch/animated/audio blocks, plus Signal Jammer, accumulate normal damage
   and use shared destruction/recovery transactions. Public use only toggles;
   it does not grant break or settings access. All 140 editable members,
   including gateways, now expose persistent public-use settings through bound
   Wrench dialogs; audio members also expose Silenced. Opening a Gateway editor
   no longer changes its access immediately. A removed foreground retains facing
   only for a flippable background, preventing restart-only state corrections.
   See [mechanical interactions](docs/mechanical-interactions.md). Adventure
   temporary inventory and specialist encounters remain unfinished. All 44
   mapped weather machines now use normal damage and auto-pickup recovery with
   lock/Builder access and capacity checks. Only healthy surviving hits activate
   weather; Restore re-enables activation. Identical and command-selected
   weather toggle off by weather ID, and inactive removal preserves another
   source. See [weather punching](docs/weather-punches.md). Configurable weather
   dialogs, Infinity/Guild/Epoch controllers, default-weather lock effects and
   original-client rendering/audio remain unfinished or unverified. Default weather now uses
   client ID 0 and Sunny uses ID 4. Legacy clear/Sunny saves and pending
   transactions migrate while preserving balances and normal-file backups;
   see [weather IDs](docs/weather-ids.md). All 27 checkpoints now separate
   type-7 contact from normal punch damage, with lock/Builder break access.
   Activation and active removal journal the respawn with the world; inactive
   removal and rejected loot admission preserve it. See
   [checkpoint interactions](docs/checkpoint-interactions.md). Dice and Roshambo
   now combine native roll packets with normal damage,
   covering-lock permissions, public-use settings and atomic loot removal; see
   [random block interactions](docs/random-block-interactions.md). Their exact
   GUI behavior still needs comparison. Guardian Pineapple now preserves
   the installed client’s healthy-hit toggle exception while restoring normal
   damage, lock access, atomic backpack recovery, Fire Hose extinguishing and
   public/Silenced settings. See [Guardian interactions](docs/guardian-interactions.md).
   Remaining dedicated jammers and generators still need their own rules,
   uniqueness checks and native interaction verification.
   Item flag 0x0002 is EDITABLE, distinct from PUBLIC (0x1000) and tile public
   flag 0x0080. Preserve that distinction in further handlers.
   Equipping the exact back-slot Tea Basket redirects the complete mature-tree
   fruit/seed reward batch into a staged inventory clone and journals it with
   tree removal and ground gem rewards;
   stack/backpack failure rolls back the whole harvest. Its unquantified online
   break chance is deliberately disabled in creative mode.
   Owned seed splicing is implemented for the stable 951-recipe subset, with
   atomic tree/inventory persistence and third-seed/maturity rejection.
4. **Special Mannequin state semantics and lock tails.** All ten Mannequin
   variants now support validated nine-slot dressing, persistence, wrench
   inspection/clearing, Snowtopian/Sandtopian restrictions, and the exact
   conditional two-word state tail required by Will of the Wild and Golem's
   Gift. Owned dressing now confirms and atomically transfers one copy, returns
   replaced/cleared items, unequips last copies and preserves full-backpack
   outfits. Dressed mannequins cannot be destroyed by ordinary punches. See
   [transfers](docs/mannequin-transfers.md). Those two state words intentionally stay zero until their behavior is
   understood. Guild Lock's guild payload and other special lock semantics
   remain disabled pending exact framing tests.
5. **Special weather controller dialogs.** Their exact v5.55 discriminator
   tails are now implemented, so empty records and fixed-weather variants are
   map-safe. Epoch, Guild, and Infinity controller configuration semantics are
   deferred even though their zero/default records can be placed safely.
6. **Remaining temporary consumables.** Blueberry's catalogue-exact one-hour
   blue tint now uses the pinned RGBA color without overwriting saved skin or
   clothing, and all implemented temporary effects persist their original
   expiration deadlines across restarts, including offline elapsed time.
   Chocolate Bunny, Janeway's Coffee,
   Blood Truffle Biscuits, and the exact five-second Spike Juice immunity now
   use their pinned description-audited powers. Apple and Golden Apple now
   share a 24-hour Doctor Repulsion record and temporarily suppress Dr. and
   Legendary presentation without changing the selected title preferences.
   Their duration/title behavior is catalogue- and community-derived, not an
   exact live-server capture. All eight supported temporary consumables now
   consume one item and journal inventory/effects together; recovery tests
   cover each write boundary. Headless tests verify Apple/Golden Apple use,
   exhausted stacks, title-dialog behavior, restart and automatic expiry.
   Gemmin' Juice now consumes one item for its catalogue-exact 30-minute,
   10% chance to double block gems. The roll doubles the complete gem reward
   only on eligible block breaks, preserves fruit/seed and tree rewards, and
   follows Xenonite temporary-powerup suppression. Player Info shows the
   readable effect and time remaining. Tests cover hit/miss boundaries, failed
   writes, restart, empty-stack refresh rejection, expiry and native collection.
   Surgery prevention and Golden Apple's use on other players remain tied to
   the unfinished surgery/multiplayer systems. Other type-8 consumables remain
   inert until their effects and expiry behavior are mapped conservatively.
   Green Beer/Avocado, Egg and Tomato have community-described skin changes,
   but exact colors and overlap precedence remain unresolved. The pinned
   community Egg mod gives a three-minute timer without its color; copying that
   incomplete definition would not establish appearance fidelity.
   Block Glue and the seven paint colors plus Varnish now have persistent
   native tile flags and targeted use. Paint requires the exact hand-slot
   Paintbrush; channels accumulate using the pinned community implementation's
   policy. Glue toggles the flag read by native adjacency routines. These paths
   preserve other tile state and atomically save world/inventory before publishing
   updates. Paint and varnish consume one bucket on a changed tile; glue
   consumes one on application and preserves the required bottle on removal.
   Empty/background-only glue now survives sanitization and restart. Whether
   identical-color paint or clean-tile varnish consumes online remains unverified;
   the existing local no-op rule retains those supplies. See
   [owned finish coverage](docs/tile-finishes.md).
   Real network/restart and failure tests pass; application particles/sounds,
   visual color blending/edge refresh, and Paintball Power Popper remain open.
   Door Mover now moves the White Door and footing after checking local world
   ownership and two empty foreground cells, consumes one owned device,
   saves the inventory debit and four-cell change before reloading peers,
   and restores the relocated entry after restart. Missing/duplicate/alternate
   entrances or changed/permanent footings fail without overwriting blocks.
   The map and spawn paths are network-tested; transition visuals/audio and
   alternate entrance behavior remain unverified.
   Water Bucket now toggles the exact native wet flag. Empty water cells and
   water beneath blocks persist through block placement/removal, tree
   planting/splicing/harvesting, Door Mover, and restart. Native network tile
   records and water-speed state are tested, with private-binary checks for
   the wet branch and client-owned bucket/transition splash effects. Filling
   and fire extinguishing now consume one bucket; scooping retains the held
   bucket and can recover another without overflowing 200. The recovery roll
   follows pinned GTopia (inclusive 0–100, return below 75), not a verified
   current-online probability. See [water bucket coverage](docs/water-bucket.md).
   Access lists/public permissions and swimming controls/rendering/playback
   remain open.
   Pocket Lighter now atomically consumes one item and ignites occupied dry
   tiles, rejects repeat/empty/wet targets and the documented 150-fire limit,
   and converts empty Highly Combustible Boxes to Combusted Boxes. Fire stays
   at its coordinate through building, breaking, trees, Door Mover and reload.
   Water Bucket and Fire Hose extinguish with native effect 149; ignition
   uses effect 150. Native ENet tests check exact frames, one emission,
   consumption and restart; interrupted-write tests cover journal recovery.
   Source: https://growtopiawiki.com/w/Fire and Gurotopia commit
   74603b427823dea5ebe0bc35aa1efdd0311ae80e (tile_change/remove_fire).
   Fire Hose and Water Bucket now journal lifetime extinguishing progress
   and one Highly Combustible Box per 100 fires with the removed fire.
   Schema-6 saves retain progress across ordinary saves/restarts and migrate
   older player saves/journals with zero initial fires while preserving gems.
   Full box stacks/backpacks now drop the earned box at the extinguished tile,
   following the more complete GTopia PutOutFire implementation. Fallback
   drops share the fire/counter transaction; save interruptions are tested. Native tests extinguish 100 fires and continue
   at 101 after restart; repeated requests, full stacks, migrations and
   journal/world/player write failures are covered. Firefighting XP and
   achievement/quest credit remain missing. Spread timing, Firehouse
   automation and visual/audio fidelity remain open. Highly Combustible Box
   now converts the 33 documented recipes from dropped objects in its tile,
   including 20:1 Obsidian and 200:1 Fedora, preserving remainders, unrelated
   objects and neighboring tiles. Contents, tile, new remainder IDs and lighter
   consumption commit together. Native tests cover all recipes and restart;
   private-binary checks pin subtype-14 modification, UID lookup, fields and
   client-owned object_spawn2.wav feedback. Smoke uses reference effect 1.
   Sources: https://growtopiawiki.com/w/Guide%3AHighly_Combustible_Box and
   GTopia caaddd843efc5e8b295979a7dd3eb5eb9f005202 World.cpp/ParticleEffect.h.
   Recipes present only in community code, closed-chest pickup/visibility,
   and actual rendering/playback remain unverified.
   Love Potion #8 now converts only foreground Rock into Heartstone, following
   the pinned community handler. Enchanted Spatula flips the exact native
   shared facing bit only when an existing layer is catalogue-flippable.
   Both journal one consumed item with the complete tile change, preserve
   unrelated contents/flags, and reject invalid targets without consumption.
   Native requests, restart, and interrupted-write recovery are tested.
   Love Potion now emits the reference's effect 44 through the exact native
   subtype-17 dispatcher: protocol >=44 reads the ID as a float at packet+40,
   position at +28/+32, with optional floats/delay zero. Private-binary tests
   pin the jump table, handler limit, argument types, and particle callback;
   network tests check one post-save emission and no rejection/restart replay.
   Visual/audio fidelity, Spatula application effects, and Heartstone's
   Valentine rewards remain unverified or missing.
7. **Remaining tool and wearable modifiers.** Normal breaking now uses
   pinned item durability/Restore values and retains the client's progressive
   crack stages. Digger's Spade implements its description-audited one-hit Dirt
   and Cave Background exception without accelerating other blocks. Poseidon's
   Digger's Trident likewise one-hits only Ocean Rock and Deep Sand. Ring of
   Nature now applies its exact 2% seed grow-time reduction only when planting
   or splicing. Ring of Range now grants one extra punch/build tile outside
   locally owned worlds and three extra tiles in a world owned by the local UID;
   ownership transitions republish its exact `0x81`/`0x83` range bytes, and
   Xenonite blocking remains authoritative. Dreamcatcher Staff now performs its
   exact 2% roll only for rarity-below-100 trees and adds one fruit on success;
   the roll is explicit, atomic with the complete harvest, and never changes the
   seed reward. Hand Scythe now doubles only the fruit/block reward of trees
   below rarity 100 when equipped in its exact hand slot; seed rewards and
   rarity 100+ trees are unchanged. Tea Basket now sends that complete planned
   fruit/seed batch directly to inventory only from its exact back slot, and it
   composes with Hand Scythe. Neither stated break chance is quantified, so
   creative mode explicitly retains both items instead of inventing a
   consumption roll. Harvester and Harvester Of Sorrows now use an independent
   explicit 10% roll to double sub-rarity-100 fruit only while their exact
   shoes slot and an exact back-slot Fuel Pack are equipped. A successful roll
   consumes one Pack (and unequips the final one) in the same journaled
   world/player after-image. Hand Scythe and Harvester do not stack; an equipped
   Dreamcatcher can still add its independent +1 after the Harvester double.
   Automatic walk-through tree harvesting and Harvester Of Sorrows' ghost
   particle remain exact-client-capture pending, so the server does not invent
   a second movement harvester that could duplicate native requests. Other tools or
   wearables do not receive invented break modifiers until their target
   families and damage rules have catalogue, binary, or capture support.
   Fire Hose now enforces its description's zero ordinary block damage even
   with temporary/creative damage bonuses or instant break. Existing crack
   timers are not extended. Native tests cover repeated punches, saved
   equipment/restart, and restoration of breaking after unequipping. Its
   existing jet/push presentation remains, and burning tiles are extinguished
   before other punch actions and shares the persistent 100-fire box reward
   counter with Water Bucket. Full fire lifecycle and XP remain unfinished.
   Chicken Plow/Doom Plow remain client-smoke pending: the exact movement packet
   already carries the selected item and the client is expected to emit the
   automatic type-3 seed placements. The server already accepts those placements;
   a second movement-driven planter is deliberately not added until a native
   capture proves it would not double-plant.
8. **Exact health calibration and combat.** Native type-16/type-25 contact bits,
   five-hit damage, Asbestos/Hazmat ten-hit Lava-family resistance, recovery,
   and local death are implemented. The internal 10/2-unit scale is
   deliberately normalized; exact ordinary-world HP is not exposed by this
   client. Type-43 PvE damage,
   PvP, and broader combat remain deferred.
9. **Type-122 online encounter tails.** All 47 pinned audiovisual-action
   furnishings now have exact ordinary tile framing, placement facing,
   persistent on/off toggle, and client-owned effects. WOTD Coin's Hunt target,
   The Monster Nian's fireworks encounter, Cactus Pot Block's combat response,
   and Portals' beast spawning remain deliberately generic-only until their
   online event state and packets are proven. No encounter Variants, NPC
   simulation, or server physics are guessed.
10. **Unlocked gesture smoke.** The exact-hash runtime patch now suppresses only
   the camera's `OnPinchMod` and mouse-wheel listeners, while retaining general
   wheel dispatch and the server-driven `OnZoomCamera` path. An unlocked Mac UI
   pass still needs to confirm trackpad zoom stays fixed and long dialogs keep
   scrolling normally.
11. **Remaining offline systems and events.** NPCs, combat, economy, store
   purchases, account behaviors, and event gameplay still need local equivalents
   within the full-parity goal. The pause menu's relabeled `Items` button
   is already the local creative browser and does not emulate store purchases.
   Carnival/WinterFest now have persistent manual/future/recurring offline
   schedules, exact boundary handling, restart recovery, item-browser shortcuts,
   and connected-player transition notices through `/event` and `/events`.
   The automatic dates are explicit offline policy, not official dates. Event
   gameplay, Growch, minigames, reward pools, and seasonal music remain missing.
   GUI/audio smoke tests require a fresh explicit user request: ongoing work
   must stay silent and in the background.
12. **Confirmed client actions without a proven response schema.** Wardrobe
    Unequip All and its two exact ten-token preset slots are implemented; the
    separately managed artifact/ancestral slot stays zero until its equip and
    appearance protocol is pinned. Exact v5.55 death and respawn preferences
    are now implemented for Default and the three compiled definitions in each
    registry, including durable local state and the callback's distinct signed
    ownership-mask/unsigned-selection types. Seed Diary data and Concert
    Lights' five RGB controls stay inert until their reply/JSON formats and, for
    Concert Lights, its post-v5.33 tile schema are pinned. Their outbound action
    names alone are not enough evidence to invent persistent state. Air Balloon
    style (signed IDs 0-3), Pure Being mode (unsigned IDs 0-1), and Plasma Globe
    Heart style (signed IDs 0-2) have exact inbound render callbacks, but no
    client-originated setter, ownership mask, or selector-visibility contract
    was found. Plasma's separate `PlasmaGlobeHeartLocalHour` action changes only
    its 0-23 local hour. These cosmetic states remain deferred rather than being
    exposed through a custom UI the native client cannot faithfully round-trip.
13. **Profile, titles and remaining settings.** Local name, level and base skin
    color persist; native setSkin updates appearance without overwriting
    temporary effects. Headless ENet tests now verify saved profile and camera
    zoom after restart, native name/skin packets, invalid input, Cancel/close,
    and feedback-sound suppression. Profile/controls Cancel previously applied
    edited values; only explicit Save/Apply/reset can now change them. Seven
    title/badge selections now persist and update native name/country state:
    Legendary, Level 125, Dr., Mentor, Grow4Good, Content Creator and TikTok
    Creator. The native country parser is binary-pinned, including its `donor`
    Grow4Good token, reset of old flags, and name-derived Legendary icon.
    Tests cover individual/combined choices, cancel/clear, rename and restart.
    Titles are available creatively; Apple/Golden Apple temporary suppression
    now preserves choices through restart and restores presentation on expiry.
    Earning/ownership progression, newer titles (Thanksgiving, Old Timer, Party Animal, Grow Royal,
    Award-Winning, Pet Battle League, Royal Winter), richer player info, and the
    remaining native game settings still require verified implementations. The
    `euphoriaTitle` country flag is recognized but its gameplay meaning remains
    unresolved; it is not mislabeled as one of those newer titles. Player Info
    now exposes authoritative profile, gem/backpack, equipment, selected and
    suppressed titles, fire progress and timed-effect state through Profile or
    self-Wrench. Refresh updates remaining time and removes expired effects;
    navigation and forged read-only response fields cannot change saved values.
    Network tests check gameplay changes, expiry and restart. Tracked connected playtime now persists per profile and appears in Player Info,
    with a tracking start date, disconnect saves and periodic checkpoints;
    [player activity](docs/player-activity.md). Historical totals, account age,
    achievements and quest statistics remain unimplemented. Rendered
    dialogs, title effects, skin appearance and audio playback remain unverified
    while original-client GUI checks are paused at the user's request.

14. **Native transport reliability.** Fixed the reproduced growtopia.js 2.2.0
    abort at port 65535 by widening the new-header divisor to u32 while keeping
    the original low-16-bit random sample. The pinned MIT native sources and
    Cargo lockfile build a local binding used by both server and headless client.
    Arithmetic tests cover every port and every sample at port 65535; real
    authenticated connections on 65534/65535 check fragmented world transfer,
    inventory and reliable replies. An offline rebuild passes with the cached
    dependencies. Other operating systems and architectures remain unverified.
    See [native transport](docs/native-transport.md).

The integrated wide-inventory implementation now supports the advertised 500
slots with version-1 packets and shared admission limits. Purchased expansion
and per-profile capacity remain pending; [capacity evidence](docs/backpack-capacity.md).

`/status` now privately reports current world/position/population, actual backpack
capacity, visit history and tracked effects; [status coverage](docs/player-status.md).
Complete original playmod names and unmapped effects remain pending.

Player XP now has a corroborated per-level progression model, schema-7 save and
journal preservation, and Player Info/status display. Fire extinguishing awards
one base XP with native level-up feedback after the transaction commits. Successful
harvests of the eight supported provider reward mappings now award one base XP
through the same transaction and feedback path.
Supported temporary-effect consumables also award one base XP with their debit
and effect transaction. Cuddly Bunny now awards one XP through both direct
self-use and inventory activation, with native rejection and recovery checks.
Direct use also targets another same-world avatar: the giver pays/earns XP,
the recipient reacts, and each observer's eating sound cue respects mute.
The flying-item packet and reference bubble text also have headless coverage;
rendered animation and audible fidelity remain unverified.
Six ordinary foods (Milk, Bread, Blueberry Muffin, Apple Pie, Cheeseburger and
Burrito) now share owned activation/feeding, giver XP and recipient feedback;
all six have native rejection and recovery coverage. See [ordinary food](docs/ordinary-food.md).
The four Harvest Festival mooncakes and Tangyuan now use that same consumption
path, bringing its native coverage to eleven foods. Mooncake Laboratory/E-Z Cook
Oven recipes and full seasonal event behavior remain unfinished.
Experience Potion inventory activation awards 10,000 XP
with its debit, and each crossed level receives staggered same-world feedback.
Its at-cap consumption follows the reference provisionally; official cap
behavior and other consumable families remain unfinished. Direct potion use
now checks self-overlap and shares the inventory-activation transaction; native
checks cover self/air/other-player targets and Guardian rejection.
Ordinary breaking/harvesting formulas still conflict across references; boosts,
milestone rewards and other earning actions remain unfinished. See
[XP evidence and transaction requirements](docs/player-xp-evidence.md).
