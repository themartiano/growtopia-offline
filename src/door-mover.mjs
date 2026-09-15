import { LocalWorld } from "./local-sandbox.mjs";
import { LOCAL_OWNER_USER_ID, validateAreaLockParents, worldLockTile } from "./lock-behavior.mjs";
import { MAIN_DOOR_ITEM_ID, MAIN_DOOR_ITEM_IDS, createDoorExtra } from "./tile-extra.mjs";
import { BEDROCK_ITEM_ID, isPermanentBedrockBoundaryTile } from "./strong-tiles.mjs";
import { tileEnvironmentFlags } from "./tile-water.mjs";
import { guardianBlocksConsumable } from "./player-consumables.mjs";
import { ownsLock } from "./lock-permissions.mjs";

export const DOOR_MOVER_ITEM_ID = 1404;

export function isDoorMoverItem(item) {
  return item?.id === DOOR_MOVER_ITEM_ID && item.type === 8;
}

export function stageOwnedDoorMove(world, inventory, item, x, y, { itemLookup = world?.itemLookup, playerUserID = LOCAL_OWNER_USER_ID } = {}) {
  const reject = reason => ({ accepted: false, reason });
  const canonical = itemLookup?.byID?.get(item?.id);
  if (!isDoorMoverItem(canonical) || canonical.maxAmount !== 200) return reject("not-door-mover");
  if (guardianBlocksConsumable(world, canonical)) return reject("consumables-blocked");
  const count = inventory?.get?.(canonical.id);
  if (!(inventory instanceof Map) || !Number.isInteger(count) || count < 1 || count > canonical.maxAmount) return reject("item-not-owned");
  const result = stageDoorMove(world, canonical, x, y, { itemLookup, playerUserID });
  if (!result.accepted) return result;
  const afterInventory = new Map(inventory);
  if (count === 1) afterInventory.delete(canonical.id);
  else afterInventory.set(canonical.id, count - 1);
  return { ...result, inventory: afterInventory, consumedAmount: 1 };
}

// Catalogue description supplies ownership and two empty foreground cells.
// Moving the door plus its footing and reloading the world follows Gurotopia
// 74603b427823dea5ebe0bc35aa1efdd0311ae80e's door_mover / tile_change handlers.
// Unusual, missing, or duplicate entrances are rejected instead of guessing
// which saved blocks to erase. The input world remains untouched until saved.
export function stageDoorMove(world, item, x, y, { itemLookup, playerUserID = LOCAL_OWNER_USER_ID } = {}) {
  const reject = (reason) => ({ accepted: false, reason });
  if (!isDoorMoverItem(item)) return reject("not-door-mover");
  if (!ownsLock(worldLockTile(world)?.tile, playerUserID)) return reject("world-lock-required");
  const target = world.tileAt(x, y);
  const footing = world.tileAt(x, y + 1);
  if (!target || !footing) return reject("door-position-out-of-bounds");
  if (target.fg !== 0 || footing.fg !== 0) return reject("door-needs-two-empty-cells");
  const entrances = world.tiles.flatMap((tile, index) => MAIN_DOOR_ITEM_IDS.has(tile.fg) ? [index] : []);
  if (entrances.length !== 1 || world.tiles[entrances[0]].fg !== MAIN_DOOR_ITEM_ID) return reject("door-source-unsupported");
  const sourceIndex = entrances[0];
  const oldX = sourceIndex % world.width;
  const oldY = Math.floor(sourceIndex / world.width);
  const sourceFooting = world.tileAt(oldX, oldY + 1);
  if (sourceFooting?.fg !== BEDROCK_ITEM_ID || isPermanentBedrockBoundaryTile(world, sourceFooting)) return reject("door-footing-unsupported");

  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup: itemLookup ?? world.itemLookup });
  for (const [tileX, tileY, fg] of [[oldX, oldY, 0], [oldX, oldY + 1, 0], [x, y, MAIN_DOOR_ITEM_ID], [x, y + 1, BEDROCK_ITEM_ID]]) {
    const tile = afterWorld.tileAt(tileX, tileY);
    tile.fg = fg;
    tile.flags = tileEnvironmentFlags(tile.flags);
    tile.parent = 0;
    delete tile.extra;
    if (fg === MAIN_DOOR_ITEM_ID) tile.extra = createDoorExtra({ mainDoor: true });
  }
  validateAreaLockParents(afterWorld);
  return { accepted: true, reason: "door-moved", world: afterWorld, arrival: { x, y } };
}
