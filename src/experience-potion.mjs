import { planBasePlayerXPAward } from "./player-xp.mjs";

export const EXPERIENCE_POTION_ID = 1488;

// Private catalogue: 10,000 XP, self use only. GTPS3's pinned handler debits
// one even at the cap; official cap behavior and milestone rewards remain
// unverified. See docs/player-xp-evidence.md.
export function stageExperiencePotion(inventory, item, profile, progression) {
  if (item?.id !== EXPERIENCE_POTION_ID || item.type !== 8 || item.maxAmount !== 200) {
    return { accepted: false, reason: "unsupported-potion" };
  }
  const count = inventory?.get?.(item.id);
  if (!(inventory instanceof Map) || !Number.isInteger(count) || count < 1 || count > item.maxAmount) {
    return { accepted: false, reason: "item-not-owned" };
  }
  const xp = planBasePlayerXPAward(profile, progression, 10_000);
  const afterInventory = new Map(inventory);
  if (count === 1) afterInventory.delete(item.id);
  else afterInventory.set(item.id, count - 1);
  return { accepted: true, inventory: afterInventory, xp };
}
