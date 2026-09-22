# Temporary consumable evidence

Checked on 2026-09-14:

| Item | Effect | Duration |
| --- | --- | --- |
| Chocolate Bunny (5984) | High Jump | 30 minutes |
| Janeway's Coffee (12152) | Speedy | 10 minutes |
| Blood Truffle Biscuits with Sweet Radish Pie (12156) | Punch Damage | 10 minutes |

The community references for
[Chocolate Bunny](https://growtopia.fandom.com/wiki/Chocolate_Bunny),
[Janeway's Coffee](https://growtopia.fandom.com/wiki/Janeway%27s_Coffee), and
[Blood Truffle Biscuits](https://growtopia.fandom.com/wiki/Blood_Truffle_Biscuits_with_Sweet_Radish_Pie)
explicitly state these durations. This corroborates the existing timers; they
were previously labelled provisional. It does not establish exact official
movement/damage magnitudes, effect particles, or audible playback parity.

The boundary tests activate each effect at a fixed clock, verify its persisted
absolute deadline, reload immediately before expiration, and prune exactly at
expiration. Reloading must not extend the duration.

Ordinary [Coffee](https://growtopia.fandom.com/wiki/Coffee) (1634) is distinct
from Janeway's Coffee: Caffeinated lasts five seconds and includes particles
and an emote. Its exact movement values, interaction with other speed effects,
and presentation still need implementation and verification. It must not simply
reuse Janeway's ten-minute timer.

[Cherry](https://growtopia.fandom.com/wiki/Cherry) changes skin for 30 minutes.
Its exact packed color and interaction with other simultaneous skin effects
remain unverified, so it is not yet enabled as a temporary effect.

Lucky Clover (528) now grants the thirty-minute Lucky! effect and modifies
ordinary block rewards. See [Lucky Clover evidence](lucky-clover-evidence.md)
for the public wiki/reference policy, verified persistence and remaining gaps.
