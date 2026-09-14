import { randomInt } from "node:crypto";
import { GAME_PACKET_FLAG_FACING_LEFT } from "./placement-facing.mjs";
import { MAIN_DOOR_ITEM_ID, TILE_FLAG_IS_ON } from "./tile-extra.mjs";

export const MAX_INVENTORY_DROPS_PER_TILE = 20;

// GTopia caaddd843efc5e8b295979a7dd3eb5eb9f005202: GamePlayer::DropItem,
// GetRandomPlayerItemDropOffset and TileInfo::IsCollidable. These are drop
// destination rules, not avatar movement collision/access rules.
export function inventoryDropPosition(world, x, y, {
  tankState = 0, itemLookup = world?.itemLookup, rollInteger = randomInt,
} = {}) {
  const reject = (reason) => ({ accepted: false, reason });
  if (!Number.isFinite(x) || !Number.isFinite(y) || !world?.tileAt ||
      !Array.isArray(world.droppedObjects)) return reject("invalid-position");
  const scatterX = rollInteger(-7, 7);
  const scatterY = rollInteger(-3, 3);
  if (!Number.isInteger(scatterX) || scatterX < -7 || scatterX > 6 ||
      !Number.isInteger(scatterY) || scatterY < -3 || scatterY > 2) return reject("invalid-position");
  const targetX = x + 10 + scatterX + ((tankState & GAME_PACKET_FLAG_FACING_LEFT) ? -24 : 24);
  const targetY = y + 15 + scatterY;
  const tileX = Math.floor(targetX / 32);
  const tileY = Math.floor(targetY / 32);
  const tile = world.tileAt(tileX, tileY);
  if (!tile) return reject("drop-blocked");
  const displayedID = tile.fg || tile.bg || 0;
  const item = itemLookup?.byID?.get(displayedID);
  const on = (tile.flags & TILE_FLAG_IS_ON) !== 0;
  const blocked = !item || (item.collisionType === 4 ? !on :
    item.collisionType === 9 ? on : ![0, 5].includes(item.collisionType));
  if (blocked) return reject("drop-blocked");
  const count = world.droppedObjects.filter((object) =>
    Math.floor(object.x / 32) === tileX && Math.floor(object.y / 32) === tileY).length;
  if (count >= MAX_INVENTORY_DROPS_PER_TILE) return reject("drop-tile-full");
  if (displayedID === MAIN_DOOR_ITEM_ID) return reject("drop-main-door");
  return {
    accepted: true,
    position: {
      // DropObjectOnTile uses tile origin + 8 with a center-relative offset:
      // its transmitted sprite origin is eight pixels before the chosen point.
      x: Math.fround(Math.max(tileX * 32 + 2, Math.min(tileX * 32 + 29, targetX)) - 8),
      y: Math.fround(Math.max(tileY * 32 + 2, Math.min(tileY * 32 + 29, targetY)) - 8),
    },
  };
}

export function inventoryDropPlacementMessage(reason) {
  if (reason === "drop-tile-full") return "You can't drop that here, find an emptier spot!";
  if (reason === "drop-main-door") return "You can't drop items on the white door.";
  return "You can't drop that here, face somewhere with open space.";
}
