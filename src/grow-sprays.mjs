import { stageOwnedPlacement } from "./owned-placement.mjs";
import { applyGrowSprayToSeed, applyWorldGrowSpray, isTargetedGrowSprayItem, isWorldGrowSprayItem } from "./sandbox-protocol.mjs";
import { LOCAL_OWNER_USER_ID, worldLockTile } from "./lock-behavior.mjs";
import { guardianBlocksConsumable } from "./player-consumables.mjs";

export const WORLD_GROW_SPRAY_DIALOG = "world_grow_spray";
export const WORLD_GROW_SPRAY_CONFIRM_MS = 60_000;

export function stageOwnedGrowSpray(world, inventory, item, x, y, {
  itemLookup = world?.itemLookup,
  nowMs = Date.now(),
  playerUserID = LOCAL_OWNER_USER_ID,
} = {}) {
  const reject = reason => ({ changed: false, supported: false, reason });
  const canonical = itemLookup?.byID?.get(item?.id);
  if (canonical?.type !== 8 || canonical.maxAmount !== 200 ||
      !(isTargetedGrowSprayItem(canonical) || isWorldGrowSprayItem(canonical))) return reject("unsupported-grow-spray");
  if (guardianBlocksConsumable(world, canonical)) return reject("consumables-blocked");
  const worldWide = isWorldGrowSprayItem(canonical);
  if (worldWide && worldLockTile(world)?.tile.extra?.ownerUserID !== playerUserID) return reject("world-spray-owner-required");
  return {
    worldWide,
    ...stageOwnedPlacement(world, inventory, canonical, x, y, {
      itemLookup,
      allowOccupiedForeground: true,
      applyPlacement: (tile, afterWorld) => worldWide
        ? applyWorldGrowSpray(afterWorld, itemLookup, canonical.id, { nowMs })
        : applyGrowSprayToSeed(tile, itemLookup.byID.get(tile.fg), { sprayItemID: canonical.id, nowMs }),
    }),
  };
}

export function validWorldGrowSprayConfirmation(context, worldName, nowMs = Date.now()) {
  return Boolean(context?.dialogName === WORLD_GROW_SPRAY_DIALOG && context.worldName === worldName &&
    Number.isSafeInteger(context.openedAt) && Number.isSafeInteger(nowMs) &&
    nowMs >= context.openedAt && nowMs - context.openedAt < WORLD_GROW_SPRAY_CONFIRM_MS &&
    [12600,13574].includes(context.sprayItemID));
}
