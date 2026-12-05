import { stageCombustibleContents } from "./combustible-box.mjs";
import { LocalWorld } from "./local-sandbox.mjs";
import { isFlippableItem, TILE_FLAG_FLIPPED_X } from "./placement-facing.mjs";
import { POCKET_LIGHTER_ITEM_ID, HIGHLY_COMBUSTIBLE_BOX_ITEM_ID, validateFireIgnition, igniteTile } from "./tile-fire.mjs";
import { tileBuildPermission } from "./lock-permissions.mjs";

export const ENCHANTED_SPATULA_ITEM_ID = 2966;
export const LOVE_POTION_ITEM_ID = 3400;
export const ROCK_ITEM_ID = 10;
export const HEARTSTONE_ITEM_ID = 392;

export function isTargetedTileConsumable(item) {
  return item?.type === 8 && [ENCHANTED_SPATULA_ITEM_ID, LOVE_POTION_ITEM_ID, POCKET_LIGHTER_ITEM_ID].includes(item.id);
}

// Catalogue FLIPPABLE and native FLIPPED_X describe the shared orientation
// of a tile's layers. Love Potion's exact 10 -> 392 conversion is corroborated
// by Gurotopia 74603b427823dea5ebe0bc35aa1efdd0311ae80e tile_change.cpp.
export function stageTargetedTileConsumable(world, inventory, item, x, y, { itemLookup = world?.itemLookup, positionSamples = null, playerUserID = 1 } = {}) {
  const reject = (reason) => ({ accepted: false, reason });
  if (!isTargetedTileConsumable(item)) return reject("unsupported-consumable");
  const amount = inventory?.get?.(item.id);
  if (!(inventory instanceof Map) || !Number.isInteger(amount) || amount < 1 || amount > 200) return reject("consumable-not-owned");
  const tile = world?.tileAt?.(x, y);
  if (!tile || [tile.fg, tile.bg, tile.parent, tile.flags].some((value) => !Number.isInteger(value) || value < 0 || value > 0xffff)) return reject("invalid-target");
  // The Pocket Lighter works "whether you own it or not"; its own target
  // rules protect locks and other non-flammable tiles.
  if (item.id !== POCKET_LIGHTER_ITEM_ID) {
    const permission = tileBuildPermission(world, tile, { playerUserID, operation: "place", item, itemLookup });
    if (!permission.accepted) return reject(permission.reason);
  }
  if (item.id === POCKET_LIGHTER_ITEM_ID) {
    const reason = validateFireIgnition(world, tile, { itemLookup });
    if (reason) return reject(reason);
  } else if (item.id === LOVE_POTION_ITEM_ID) {
    if (tile.fg !== ROCK_ITEM_ID) return reject("love-potion-needs-rock");
    if (itemLookup?.byID.get(ROCK_ITEM_ID)?.type !== 17 || itemLookup?.byID.get(HEARTSTONE_ITEM_ID)?.type !== 17 || tile.extra !== undefined) return reject("unsupported-rock-state");
  } else if (!isFlippableItem(itemLookup?.byID.get(tile.fg)) && !isFlippableItem(itemLookup?.byID.get(tile.bg))) {
    return reject("target-not-flippable");
  }
  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
  const afterTile = afterWorld.tileAt(x, y);
  let combustion = null;
  if (item.id === POCKET_LIGHTER_ITEM_ID) {
    if (afterTile.fg === HIGHLY_COMBUSTIBLE_BOX_ITEM_ID) {
      combustion = stageCombustibleContents(afterWorld, x, y, { itemLookup, positionSamples });
      if (!combustion.accepted) return reject(combustion.reason);
      afterWorld.droppedObjects = combustion.droppedObjects;
      afterWorld.lastDroppedObjectUID = combustion.lastDroppedObjectUID;
    }
    igniteTile(afterTile);
  }
  else if (item.id === LOVE_POTION_ITEM_ID) afterTile.fg = HEARTSTONE_ITEM_ID;
  else afterTile.flags ^= TILE_FLAG_FLIPPED_X;
  const afterInventory = new Map(inventory);
  if (amount === 1) afterInventory.delete(item.id);
  else afterInventory.set(item.id, amount - 1);
  return { accepted: true, reason: item.id === POCKET_LIGHTER_ITEM_ID ? "fire-started" : item.id === LOVE_POTION_ITEM_ID ? "rock-transformed" : "tile-turned", world: afterWorld, inventory: afterInventory, combustion };
}
