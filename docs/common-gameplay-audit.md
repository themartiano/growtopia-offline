# Common gameplay audit

Execution priority is recorded in [BACKLOG](../BACKLOG.md): complete frequent
player actions before rare items. Normal gameplay must use owned inventory
consistently. Creative build commands are separate explicit tools.

## Lock placement

Normal tile placement of the supported World Lock styles and area locks now
requires one owned lock. The placement is staged on a world copy using existing
blank-tile, duplicate-world-lock and area-ownership validation. Success commits
the inventory debit, ownership record and area coverage together before sending
inventory, tile, lock visualization and sound instructions. Failure consumes
nothing and does not alter live world state. The local owner remains UID 1.

Unit checks cover World Lock, Small Lock, Big Lock and Huge Lock, last-item
consumption, occupied targets, duplicate World Locks, unchanged source state
and a failed transaction-journal write followed by retry. Native checks cover
unowned World Lock rejection, successful placement/debit, duplicate rejection,
Small Lock placement/coverage, `use_lock.wav` instructions and persistence after
restart. The complete native suite also exercises the existing Door Mover and
storage ownership paths with the changed inventory behavior.

This establishes owned placement, not complete lock parity. Remaining common
work includes ordinary block/background/seed consumption, non-creative splicing
and special item-use debits, lock recovery on removal, access-list behavior and
broader public/private permission enforcement. Profile ownership is still the
single local avatar. GUI verification is authorized but has not been performed
for this checkpoint; native packet tests do not prove rendered behavior.
