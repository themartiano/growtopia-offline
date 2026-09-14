# Inventory activation

The server handles the type-10 item-activation packet used by inventory double
clicks. Its existing dispatch covers ordinary wearable equip/unequip, the
supported temporary consumables, World/Diamond/Blue Gem Lock conversion,
six token-currency pairs, three war-balloon buckets, twenty-eight ordinary crafting
recipes and three Radioactive Bit recipes requiring the complete worn Hazmat
outfit.
These remain distinct behaviors: wearable toggles do not consume ordinary
clothes, consumables remove one item, and conversions require the whole source
batch and enough room for the complete result.

World spray inventory activation now opens the same confirmation as tile use.
The world and backpack remain unchanged until Use Spray is confirmed. Cancel,
expired interactions and repeat replies cannot consume another item; confirmation
rechecks ownership, inventory and Guardian protection. See
[growth sprays](grow-sprays.md) for scope and remaining fidelity gaps.

Diamond Horn (4746), Diamond Horns (4748), and Diamond Devil Horns (4750) now
cycle in that order on explicit unequip through inventory activation. The first
activation equips the selected form. Activating the worn form clears the hat
slot and transforms the entire held stack into the next form, merging with an
existing target stack only if all copies fit. The final form cycles back to
Diamond Horn. A full target stack leaves both the source stack and its equipped
state unchanged. All three already have their corresponding wearable effects;
the appearance/power update removes those effects after unequipping.

The pinned item descriptions explicitly state transformation on unequip.
[GTopia ToggleCloth](https://github.com/keichira/GTopia/blob/caaddd843efc5e8b295979a7dd3eb5eb9f005202/GameServer/Player/GamePlayer.cpp#L780)
provides the three-form order and full-stack removal/addition in its worn-item
branch. That public server is an interoperability reference, not proof of
complete current official behavior.

Wearable activation stages inventory and clothing together. The player save
commits before either live field is assigned and before inventory/appearance
packets are sent. Failed saves cannot leave an unsaved outfit active. Tests
cover the full horn cycle, target-capacity rejection and merging, build-range
changes, unchanged ordinary clothing counts, failed player writes, and restart
persistence. The full headless suite also exercises consumption, lock/token
conversions, ordinary wearables and the new horn cycle through type-10 packets.

The test client does not synthesize a real desktop mouse double click, render
the inventory, or play audio. Those input/render/playback outcomes remain
unverified. Other consumables and transformations still need implementation;
additional horn unequip routes such as wardrobe presets and Unequip All need
separate review. No new horn-specific sound is guessed here.
