import { LocalWorld } from "./local-sandbox.mjs";
import { createClothingSlots } from "./wearable-effects.mjs";
import { applyInteractiveDialogReturn } from "./interactive-tiles.mjs";

// Dialog handlers may edit several tiles and inventory entries. Keep those
// edits isolated until their world/player transaction is durably committed.
export function stageInteractiveDialogReturn(world, fields, options = {}) {
  const afterWorld = LocalWorld.fromJSON(
    JSON.parse(JSON.stringify(world.toJSON())),
    { itemLookup: options.itemLookup ?? world.itemLookup },
  );
  const inventory = options.inventory instanceof Map ? new Map(options.inventory) : null;
  const playerClothing = createClothingSlots(options.playerClothing);
  const result = applyInteractiveDialogReturn(afterWorld, fields, {
    ...options, inventory, playerClothing,
  });
  if (!result.accepted) return result;
  return {
    ...result,
    world: afterWorld,
    inventory,
    playerClothing: createClothingSlots(result.playerClothing ?? playerClothing),
  };
}
