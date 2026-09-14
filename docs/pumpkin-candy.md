# Pumpkin Candy and Demented Cowl

Inventory activation of 100 Pumpkin Candy (5256) produces one Demented Cowl
(5234) only if all twelve items below are carried. The collection is retained;
only candy is consumed.

| Required item | ID |
| --- | ---: |
| Killer Doctor's Cap | 5216 |
| Killer Doctor's Face Mask | 5218 |
| Killer Doctor's Pants | 5220 |
| Killer Doctor's Smock | 5214 |
| Fish Monster Mask | 5232 |
| Demon Clown Mask | 5222 |
| Looming Shadows | 5238 |
| Hanging Bats | 5240 |
| Plastic Ghost | 5244 |
| Totally Harmless Doll | 5246 |
| Iron Maiden | 5236 |
| Neon Voodoo Mask - Pure White | 5224 |

The [Pumpkin Candy](https://growtopiawiki.com/w/Pumpkin_Candy) and
[Demented Cowl](https://growtopiawiki.com/w/Demented_Cowl) references were checked
on 2026-09-14. The latter explicitly says only candy is consumed. Neither
requires wearing the collection. No calendar restriction on using already-owned
candy is imposed. Automatic equipment of the reward is unverified; this path
preserves the current outfit and allows normal later equipment of the cowl.

Validation rejects missing/invalid collection stacks, wrong catalogue types,
insufficient candy, and full output/backpack without mutation. Consuming the
last candy stack can free the result slot. Unit tests cover every prerequisite.
Native tests cover missing collection, successful crafting, repeated activation,
preserved clothing/collection, and restart persistence.

Growganoth acquisition and exact crafting messages, sounds and particles remain
separate gaps. Headless checks do not
verify visual or audible output.

[Pinned client timing evidence](looming-shadows-evidence.md) now identifies
the Shadows danger window and Cowl branch. Local timed contact and immunity
are implemented; exact synchronization with client animation remains unverified.
