# Punch Damage equipment coverage

The shared Punch Damage / Enhanced Digging mod now applies to 294 catalog
clothes, including Golden Pickaxe, Death Ray, Amulet of Force and Dragon of
Legend. Previously only Pickaxe had the correct shared bonus; Dragon of Legend
used a separate, stronger bonus and most other matching items were cosmetic.

A normal punch contributes six raw damage. The shared mod increases this to
eight and does not stack across clothing slots or with temporary Punch Damage.
The previous temporary/Dragon bonus of four (ten total damage) was corrected to
two. Thus intact Dirt and Cave Background require three hits with any of these
ordinary damage modifiers, while Rock needs eight instead of ten. This corrects
a possible two-hit configuration, but does not establish which configuration
caused the user's earlier observation.

## Sources and mapping

- [Fist, revision 5218](https://growtopiawiki.com/index.php?title=Fist&oldid=5218)
  explicitly describes Punch Damage as the former Enhanced Digging mod and
  states it does not stack. It distinguishes knockback and range effects.
- [Module:Item, revision 248453](https://growtopiawiki.com/index.php?title=Module:Item&oldid=248453)
  uses raw hardness divided by six/eight for fist/Pickaxe hit counts.
- [Amulet of Force, revision 145331](https://growtopiawiki.com/index.php?title=Amulet_of_Force&oldid=145331)
  records removal of its stacking behavior in game version 2.98.
- [Punch Damage category](https://growtopiawiki.com/w/Category:Punch_Damage_Mod_Items)
  provided research candidates. Each admitted item's own `Item/Mod` template
  explicitly names Punch Damage. `src/punch-damage-items.json` records the
  matching local ID/name, wiki title and revision for each item. Matching is
  exact apart from case/underscores; category membership alone was not enough.

The downloaded category had 331 pages. There were 296 exact local clothing
matches, of which 294 had an ordinary admitted declaration. Flamethrower needs
fuel consumption and remains excluded; Jade Crescent Axe has a malformed mod
template and remains a review entry. The remaining 35 pages have no exact local
clothing match (including non-item pages, consumables and newer/differently
named items). The exclusions are retained with reasons in the policy file.
Raw wiki article downloads remain ignored under `runtime/punch-damage-audit/`.
The server uses only the checked-in facts and does not access the wiki at runtime.

## Targeted digging

[Mining Mech](https://growtopiawiki.com/w/Mining_Mech) also grants one-hit breaking
for Cave Dirt, Dark Cave Background, Magic Infused Stone, and Magic Infused Stone
Background. Those four targets now share the existing targeted digging path
used by Spade/Trident. On other materials it uses the ordinary eight-damage mod.
Fire Hose's no-damage behavior retains precedence, including when worn alongside
Mining Mech or another Punch Damage item.

## Verification and remaining gaps

All 1,029 unit tests pass. Every admitted wearable is checked alone and combined
with Pickaxe, Amulet and temporary damage; the tests verify three-hit Dirt and
eight-hit Rock, exact catalog ID/name/type alignment and no duplicate records.
Tests also cover Mining Mech targets, unrelated materials, Fire Hose and
Xenonite distinctions between temporary powers and equipped damage.

`npm run test:integration -- --punch-damage-only` passes over native ENet for
Golden Pickaxe, Death Ray, Dragon of Legend, Amulet, multiple equipped slots,
unequip, restart persistence, all four Mining Mech materials, ordinary materials,
and Fire Hose precedence. No GUI or audio playback was used.

This completes the common damage modifier for the mapped items, not their full
behavior. High-priority follow-up includes the broader Punch Range/Punch Power
families and their stacking limits, weaker-damage tools such as Cyclopean Visor,
Digger's Spade's slower behavior on other materials, fuel-consuming tools,
charged/area attacks, and individual audiovisual effects. Full offline parity
and GUI certification remain incomplete.

The subsequent [Punch Range checkpoint](punch-range-equipment.md) maps 307
ordinary range wearables and enforces the two-extra-tile equipment cap.
