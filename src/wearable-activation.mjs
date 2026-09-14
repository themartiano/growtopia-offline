import { clothingSlotForItem, toggleWearable } from "./wearable-effects.mjs";

// The pinned descriptions say the horn changes on unequip. GTopia's
// ToggleCloth confirms this cycle and transforms the complete backpack stack.
export const DIAMOND_HORN_CYCLE = new Map([[4746, 4748], [4748, 4750], [4750, 4746]]);

export function stageWearableActivation(inventory, clothing, item, itemLookup) {
  const held = inventory instanceof Map ? inventory.get(item?.id) : null;
  if (!Number.isInteger(held) || held < 1 || held > 200) {
    return { accepted: false, changed: false, reason: "item-not-present" };
  }
  const toggled = toggleWearable(clothing, item);
  if (!toggled.accepted) return toggled;
  const afterInventory = new Map(inventory);
  const targetID = !toggled.equipped ? DIAMOND_HORN_CYCLE.get(item.id) : null;
  if (targetID) {
    const target = itemLookup?.byID?.get(targetID);
    if (clothingSlotForItem(target) !== toggled.slot || target?.maxAmount !== 200) {
      return { accepted: false, changed: false, reason: "transformation-catalogue-mismatch" };
    }
    const targetHeld = inventory.get(targetID) ?? 0;
    if (!Number.isInteger(targetHeld) || targetHeld < 0 || targetHeld + held > target.maxAmount) {
      return { accepted: false, changed: false, reason: "target-stack-full" };
    }
    afterInventory.delete(item.id);
    afterInventory.set(targetID, targetHeld + held);
  }
  return {
    ...toggled, inventory: afterInventory,
    ...(targetID ? { transformed: true, sourceID: item.id, targetID, amount: held } : {}),
  };
}
