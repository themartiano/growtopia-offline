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

## Ordinary placement

The same transaction now covers the ordinary placement dispatcher for foreground
blocks, backgrounds, seeds and supported extra-data blocks. A successful change
consumes exactly one owned item, including removing the final stack entry. No-op
and rejected placements consume nothing. The world is copied before applying
the placement, then the complete world/player transaction is saved before any
inventory or tile acknowledgement. Seed placement retains the existing growth
and seed-drop decision path; the transaction does not invent a new reward roll.
Explicit `/place` and rectangle-building commands retain their creative role.

Native fixture setup now obtains materials that earlier tests expected to reuse
for free. Dedicated native checks cover the last Dirt, Cave Background and Dirt
Seed, rejection after exhaustion, and restart persistence. Unit checks cover
ordinary and extra-data placements, seed state, no-ops and untouched input state.

## Seed splicing

Ordinary seed-on-seed actions now use the same owned-item transaction as
placement. Both ingredient orders consume exactly one held seed on success;
the existing planted seed becomes the recipe result. Unknown recipes, mature
trees, third seeds and missing inventory preserve both world and backpack.
Native checks cover both orders, exhausted stacks, rejected recipes and trees,
success-only sound instructions, and complete world/player persistence across
restart. The 951-recipe catalogue coverage and existing growth/reward limits
remain unchanged.

This establishes owned ordinary placement and splicing, not complete lock or
inventory parity. Remaining common work includes special item-use debits, lock recovery on removal, access-list behavior and
broader public/private permission enforcement. Profile ownership is still the
single local avatar. GUI verification is authorized but has not been performed
for this checkpoint; native packet tests do not prove rendered behavior.
