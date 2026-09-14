# Icy Heart pickup

The Icy Heart Pickup foreground tile (3212) grants one Icy Heart Of Winter
(3210) when the avatar overlaps it. The marker remains in place. Any positive
backpack count prevents another grant, including repeated movement packets and
reconnecting. Consuming or storing the heart makes the player eligible again.
Backpack capacity and valid in-world coordinates are required. The inventory
save precedes session adoption and the client inventory acknowledgement.

The [pickup reference](https://growtopia.fandom.com/wiki/Icy_Heart_Pickup)
describes the touch reward and one-heart limit. The
[heart reference](https://growtopia.fandom.com/wiki/Icy_Heart_Of_Winter)
explicitly distinguishes backpack ownership from hearts kept in an
Untrade-a-Box. These were checked on 2026-09-14. No daily cooldown or calendar
condition on the marker itself is evidenced, so neither is imposed here.

Unit checks cover the local 20×30 avatar rectangle, exact tile boundaries,
invalid/outside coordinates, capacity, duplicate ownership, retry after a
failed save, and persistence. Native ENet checks exercise movement contact,
inventory acknowledgement, duplicate packets, the retained marker, and restart.

This implements the marker in locally built worlds. Official GROWCH parkour
layouts, seasonal world access, Growch progression, Winter Wish List credit,
and Bingo are separate unfinished behaviors. The precise official contact
rectangle and pickup-specific particles/sound remain unverified. Headless tests
do not establish rendered or audible parity.
