import { phoneBoothHasContents, planPhoneBoothTransfer } from "./phone-booth-inventory.mjs";
import { VENDING_ITEM_IDS } from "./vending-extra.mjs";
import { governingLock, ownsLock } from "./lock-permissions.mjs";
import { tileBuildPermission } from "./lock-permissions.mjs";
import { planDisplayBlockTransfer } from "./display-block-inventory.mjs";
import { DISPLAY_BLOCK_ITEM_ID, MANNEQUIN_ITEM_IDS } from "./tile-extra.mjs";
import { droppedObjectChanges } from "./dropped-object-merging.mjs";
import { LocalWorld } from "./local-sandbox.mjs";
import { blockGemAmount, stageTileGems, treeGemAmount } from "./gem-loot.mjs";
import { applyProviderReward } from "./provider-rewards.mjs";
import {
  applyBasicTileAction,
  applyTimedTilePunch,
  creditCreativeStack,
  localBlockRestoreDelayMs,
} from "./sandbox-protocol.mjs";
import {
  decideTreeWillSpawnSeed,
  planDestroyedTileLoot,
  planPersistedTreeLoot,
  stageDroppedObjectBatch,
  CATALOG_ITEM_FLAG_AUTOPICKUP,
} from "./loot-drops.mjs";
import {
  FUEL_PACK_ITEM_ID,
  HARVESTER_FUEL_COST,
  isExactTeaBasket,
  TEA_BASKET_ITEM_ID,
} from "./tree-harvest-modifiers.mjs";

// Auto-pickup props permit their healthy hit, then require backpack room
// before further damage. A blocked actor must not heal or refresh shared health.
export function autoPickupPunchNeedsSpace(item, previous, inventory, { nowMs = Date.now() } = {}) {
  if (!(item?.flags & CATALOG_ITEM_FLAG_AUTOPICKUP) || !(previous?.damage > 0) ||
      !Number.isSafeInteger(previous.lastHitAtMs) || nowMs < previous.lastHitAtMs ||
      nowMs - previous.lastHitAtMs >= localBlockRestoreDelayMs(item)) return false;
  if (!(inventory instanceof Map)) return true;
  return !creditCreativeStack(new Map(inventory), item, 1).accepted;
}

function cloneWorldAfterImage(world, itemLookup) {
  try {
    return LocalWorld.fromJSON(
      JSON.parse(JSON.stringify(world?.toJSON?.())),
      { itemLookup },
    );
  } catch {
    return null;
  }
}

function validTileCoordinate(world, x, y) {
  return Boolean(
    world &&
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < world.width &&
    y < world.height,
  );
}

/** Stage collectible provider loot and its timer in the same world after-image. */
export function stageProviderHarvest(world, x, y, itemLookup, {
  inventory,
  equippedHandItem = null,
  nowMs = Date.now(),
  quantitySample = 0,
  rewardSample = null,
  positionSamples = null,
  playerUserID = 1,
  adminMode = false,
} = {}) {
  if (!validTileCoordinate(world, x, y) || !(inventory instanceof Map)) {
    return { handled: false, changed: false, reason: "invalid-provider-harvest" };
  }
  const permission = tileBuildPermission(world, world.tileAt(x, y), { playerUserID, operation: "break", itemLookup, adminMode });
  if (!permission.accepted) return { handled: true, changed: false, reason: permission.reason };
  const afterWorld = cloneWorldAfterImage(world, itemLookup);
  if (!afterWorld) return { handled: true, changed: false, reason: "invalid-provider-world" };
  const afterInventory = new Map(inventory);
  const tile = afterWorld.tileAt(x, y);
  let drops;
  const result = applyProviderReward(tile, itemLookup.byID.get(tile.fg), {
    nowMs, quantitySample, rewardSample, equippedHandItem,
    acceptReward: ({ itemID, amount }) => {
      drops = stageTileLootObjects(afterWorld, [{ itemID, amount }], itemLookup, x, y, positionSamples);
      return { ...drops, credited: drops.accepted ? amount : 0 };
    },
  });
  return result.changed ? { ...result, ...drops, afterWorld, inventory: afterInventory,
    reason: result.reason } : result;
}

export const TILE_DROP_JITTER_PIXELS = 16;

function validPositionSamples(samples, rewardCount) {
  if (samples === null || samples === undefined) return true;
  return Array.isArray(samples) &&
    samples.length >= rewardCount * 2 &&
    samples.slice(0, rewardCount * 2).every(
      (sample) => Number.isFinite(sample) && sample >= 0 && sample < 1,
    );
}

function tileObjectPosition(x, y, samples = null, rewardIndex = 0) {
  // v5.55 copies subtype-14 X/Y into the object record without adding its own
  // randomness. Gurotopia's maintained Apache-2.0 server scatters tile loot
  // over a 16x16 pixel square; use that same community compatibility policy
  // when explicit entropy is supplied. Missing entropy retains the old exact
  // center fixture, never a hidden random source.
  const offsetX = Array.isArray(samples)
    ? Math.floor(samples[rewardIndex * 2] * TILE_DROP_JITTER_PIXELS)
    : 16;
  const offsetY = Array.isArray(samples)
    ? Math.floor(samples[rewardIndex * 2 + 1] * TILE_DROP_JITTER_PIXELS)
    : 16;
  return {
    x: Math.fround(x * 32 + offsetX),
    y: Math.fround(y * 32 + offsetY),
  };
}

function adoptObjectBatch(world, staged) {
  world.lastDroppedObjectUID = staged.lastDroppedObjectUID;
  world.droppedObjects = staged.droppedObjects;
}

function stageTileLootObjects(
  afterWorld,
  rewards,
  itemLookup,
  x,
  y,
  positionSamples,
) {
  if (!validPositionSamples(positionSamples, rewards.length)) {
    return { accepted: false, reason: "invalid-position-entropy", objects: [] };
  }
  const beforeObjects = afterWorld.droppedObjects;
  for (let index = 0; index < rewards.length; index += 1) {
    const staged = stageDroppedObjectBatch(
      afterWorld,
      [rewards[index]],
      itemLookup,
      { ...tileObjectPosition(x, y, positionSamples, index), merge: true },
    );
    if (!staged.accepted) {
      return { accepted: false, reason: staged.reason, objects: [] };
    }
    adoptObjectBatch(afterWorld, staged);
  }
  return { accepted: true, reason: "tile-loot-staged", ...droppedObjectChanges(beforeObjects, afterWorld.droppedObjects) };
}

function rejected(reason, details = {}) {
  return {
    handled: true,
    accepted: false,
    changed: false,
    reason,
    ...details,
  };
}

function stageTreeRewardInventory(rewards, inventory, itemLookup) {
  if (!(inventory instanceof Map)) {
    return { accepted: false, reason: "invalid-inventory" };
  }
  const afterInventory = new Map(inventory);
  for (let rewardIndex = 0; rewardIndex < rewards.length; rewardIndex += 1) {
    const reward = rewards[rewardIndex];
    const rewardItem = itemLookup.byID.get(reward.itemID);
    const credit = creditCreativeStack(
      afterInventory,
      rewardItem,
      reward.amount,
    );
    if (!credit.accepted || credit.changed !== true) {
      return {
        accepted: false,
        reason: credit.reason,
        rewardIndex,
        credit,
      };
    }
  }
  return {
    accepted: true,
    reason: "tree-inventory-staged",
    inventory: afterInventory,
  };
}

function stageFuelPackConsumption(inventory, clothing, amount) {
  if (
    !(inventory instanceof Map) ||
    !clothing ||
    typeof clothing !== "object" ||
    clothing.back !== FUEL_PACK_ITEM_ID ||
    amount !== HARVESTER_FUEL_COST
  ) {
    return { accepted: false, reason: "invalid-fuel-state" };
  }
  const current = inventory.get(FUEL_PACK_ITEM_ID);
  if (!Number.isInteger(current) || current < amount) {
    return { accepted: false, reason: "insufficient-fuel" };
  }
  const afterInventory = new Map(inventory);
  const afterClothing = { ...clothing };
  const remaining = current - amount;
  if (remaining === 0) {
    afterInventory.delete(FUEL_PACK_ITEM_ID);
    afterClothing.back = 0;
  } else {
    afterInventory.set(FUEL_PACK_ITEM_ID, remaining);
  }
  return {
    accepted: true,
    reason: "fuel-consumption-staged",
    inventory: afterInventory,
    clothing: afterClothing,
    consumed: amount,
    remaining,
  };
}

/**
 * Place an ordinary seed only after a caller-supplied entropy sample has been
 * converted into its one-time persisted seed-drop decision. No hidden random
 * source exists here, which keeps placement boundaries deterministic in tests.
 */
export function applyOrdinarySeedPlacement(
  tile,
  item,
  {
    world = null,
    itemLookup = world?.itemLookup ?? null,
    sample,
    nowMs = Date.now(),
    tankState = 0,
    equippedHandItem = null,
  } = {},
) {
  const decision = decideTreeWillSpawnSeed(item, itemLookup, { sample });
  if (!decision.accepted) {
    return rejected("invalid-seed-drop-decision", { decision });
  }
  const action = applyBasicTileAction(tile, item, {
    world,
    nowMs,
    tankState,
    seedWillSpawnSeed: decision.willSpawnSeed,
    equippedHandItem,
  });
  return {
    handled: true,
    accepted: action.supported,
    ...action,
    decision,
  };
}

/**
 * Stage one mature tree removal plus every persisted fruit/seed reward on an
 * isolated world after-image. The authoritative world is never mutated here.
 */
export function stageMatureTreeHarvest(
  world,
  x,
  y,
  itemLookup,
  {
    nowMs = Date.now(),
    positionSamples = null,
    equippedHandItem = null,
    equippedFeetItem = null,
    equippedBackItem = null,
    inventory = null,
    playerUserID = 1,
    adminMode = false,
    clothing = null,
    dreamcatcherSample,
    harvesterSample,
    modifierSample = dreamcatcherSample,
    gemSample = 0,
    gemPositionSample,
  } = {},
) {
  if (!validTileCoordinate(world, x, y) || !(itemLookup?.byID instanceof Map)) {
    return rejected("invalid-tree-context");
  }
  const tile = world.tileAt(x, y);
  const item = itemLookup.byID.get(tile?.fg);
  if (item?.type !== 19 || tile?.extra?.kind !== "seed") {
    return { handled: false, accepted: false, changed: false, reason: "not-tree" };
  }

  const permission = tileBuildPermission(world, tile, { playerUserID, operation: "break", itemLookup, adminMode });
  if (!permission.accepted) return rejected(permission.reason);

  const afterWorld = cloneWorldAfterImage(world, itemLookup);
  if (!afterWorld) return rejected("invalid-world-after-image");
  const afterTile = afterWorld.tileAt(x, y);
  const timed = applyTimedTilePunch(afterTile, item, {
    nowMs,
    // This admission only authorizes mutation of the isolated after-image.
    // Actual rewards are planned and staged together below.
    acceptSeedReward: () => ({ accepted: true, changed: false }),
  });
  if (timed.reason === "seed-growing") {
    return {
      handled: true,
      accepted: true,
      changed: false,
      reason: timed.reason,
      remainingSeconds: timed.remainingSeconds,
    };
  }
  if (timed.reason !== "seed-harvested" || !timed.changed) {
    return rejected("tree-harvest-rejected", { harvestReason: timed.reason });
  }

  const loot = planPersistedTreeLoot(tile, itemLookup, {
    equippedHandItem,
    equippedFeetItem,
    equippedBackItem,
    fuelPackCount: inventory instanceof Map
      ? inventory.get(FUEL_PACK_ITEM_ID) ?? 0
      : 0,
    modifierSample,
    harvesterSample,
  });
  if (!loot.accepted) {
    return rejected("tree-loot-rejected", { lootReason: loot.reason });
  }
  const collectsToInventory = isExactTeaBasket(equippedBackItem);
  const staged = collectsToInventory
    ? stageTreeRewardInventory(loot.rewards, inventory, itemLookup)
    : stageTileLootObjects(
        afterWorld,
        loot.rewards,
        itemLookup,
        x,
        y,
        positionSamples,
      );
  if (!staged.accepted) {
    return rejected(
      collectsToInventory
        ? "tree-inventory-stage-rejected"
        : "tree-object-stage-rejected",
      {
        stageReason: staged.reason,
        rewardCount: loot.rewards.length,
        ...(staged.rewardIndex === undefined
          ? {}
          : { rewardIndex: staged.rewardIndex }),
      },
    );
  }
  const gemAmount = treeGemAmount(item, itemLookup.byID.get(item.id - 1), { sample: gemSample });
  const gems = stageTileGems(afterWorld, x, y, gemAmount, itemLookup, { positionSample: gemPositionSample });
  if (!gems.accepted) return rejected("tree-object-stage-rejected", { stageReason: gems.reason });
  adoptObjectBatch(afterWorld, gems);
  const fuelStage = loot.fuelConsumed > 0
    ? stageFuelPackConsumption(inventory, clothing, loot.fuelConsumed)
    : null;
  if (fuelStage && !fuelStage.accepted) {
    return rejected("tree-fuel-stage-rejected", {
      stageReason: fuelStage.reason,
    });
  }
  return {
    handled: true,
    accepted: true,
    changed: true,
    reason: "tree-harvest-staged",
    afterWorld,
    objects: [...(staged.objects ?? []), ...gems.objects],
    modifiedObjects: [...(staged.modifiedObjects ?? []), ...gems.modifiedObjects],
    removedObjects: [...(staged.removedObjects ?? []), ...gems.removedObjects],
    gemAmount,
    rewards: loot.rewards,
    fruitItemID: loot.fruitItemID,
    seedItemID: loot.seedItemID,
    ...(collectsToInventory
      ? {
          inventory: staged.inventory,
          collectionModifierItemID: TEA_BASKET_ITEM_ID,
        }
      : {}),
    ...(fuelStage
      ? {
          inventory: fuelStage.inventory,
          clothing: fuelStage.clothing,
          fuelConsumed: fuelStage.consumed,
          fuelRemaining: fuelStage.remaining,
        }
      : {}),
    ...(loot.modifierItemID === undefined
      ? {}
      : {
          modifierItemID: loot.modifierItemID,
          modifierKind: loot.modifierKind,
          ...(loot.fruitMultiplier === undefined
            ? {}
            : { fruitMultiplier: loot.fruitMultiplier }),
          ...(loot.fruitBonus === undefined
            ? {}
            : { fruitBonus: loot.fruitBonus }),
        }),
    ...(loot.harvesterModifierItemID === undefined
      ? {}
      : { harvesterModifierItemID: loot.harvesterModifierItemID }),
    ...(loot.dreamcatcherModifierItemID === undefined
      ? {}
      : { dreamcatcherModifierItemID: loot.dreamcatcherModifierItemID }),
  };
}

/**
 * Stage the final authorized generic Fist removal and its conservative loot as
 * one world after-image. Protection, boundary, storage, and lock side effects
 * are delegated to the same basic action used by the live sandbox.
 */
export function stageOrdinaryFistBreak(
  world,
  x,
  y,
  fistItem,
  itemLookup,
  { inventory = null, playerUserID = 1, adminMode = false, sample, positionSamples = null, gemBonusSample = 0.5, gemAmountSample = 0, gemPositionSample, gemDoubleChanceActive = false, gemDoubleSample = 0.5, luckyActive = false, luckySample = 0.5, luckySeedSample = 0.5, treasureScarfSample = 0.5 } = {},
) {
  if (
    fistItem?.id !== 18 ||
    !validTileCoordinate(world, x, y) ||
    !(itemLookup?.byID instanceof Map)
  ) {
    return rejected("invalid-break-context");
  }
  const tile = world.tileAt(x, y);
  const permission = tileBuildPermission(world, tile, { playerUserID, operation: "break", itemLookup, adminMode });
  if (!permission.accepted) return rejected(permission.reason);
  if (MANNEQUIN_ITEM_IDS.has(tile.fg) && tile.extra?.clothing?.some(id => id > 0)) return rejected("mannequin-clothing-present");
  if (VENDING_ITEM_IDS.has(tile.fg) && governingLock(world, tile) && !ownsLock(governingLock(world, tile), playerUserID)) return rejected("vending-owner-required");
  let boothReturn = null;
  if (phoneBoothHasContents(tile)) {
    boothReturn = planPhoneBoothTransfer(world, tile, inventory, { itemLookup, playerUserID, takeAll: true });
    if (!boothReturn.accepted) return rejected(boothReturn.reason);
  }
  let displayReturn = null;
  if (tile.fg === DISPLAY_BLOCK_ITEM_ID && tile.extra?.displayedItemID) {
    displayReturn = planDisplayBlockTransfer(world, tile, inventory, { itemLookup, playerUserID });
    if (!displayReturn.accepted) return rejected(displayReturn.reason);
  }
  const removedItem = itemLookup.byID.get(tile.fg !== 0 ? tile.fg : tile.bg);
  const afterWorld = cloneWorldAfterImage(world, itemLookup);
  if (!afterWorld) return rejected("invalid-world-after-image");
  if (boothReturn) afterWorld.tileAt(x, y).extra = boothReturn.extra;
  const action = applyBasicTileAction(afterWorld.tileAt(x, y), fistItem, {
    world: afterWorld,
    allowProtectedEdits: adminMode,
  });
  if (!action.changed) {
    return {
      handled: true,
      accepted: action.supported,
      changed: false,
      reason: action.reason,
      action,
    };
  }
  if (action.reason !== "fist") {
    return rejected("unexpected-break-action", { actionReason: action.reason });
  }

  // AUTO_PICKUP items, including ordinary locks, return directly to the
  // backpack. Capacity failure must preserve the block and all lock/weather
  // side effects; no ground loot or random reward roll belongs to this path.
  if (removedItem?.flags & CATALOG_ITEM_FLAG_AUTOPICKUP) {
    if (!(inventory instanceof Map)) return rejected("break-inventory-required");
    const afterInventory = new Map(boothReturn?.inventory ?? displayReturn?.inventory ?? inventory);
    const credit = creditCreativeStack(afterInventory, removedItem, 1);
    if (!credit.accepted) return rejected("break-inventory-full", { inventoryReason: credit.reason });
    return {
      handled: true, accepted: true, changed: true, reason: "fist-break-staged",
      action, afterWorld, inventory: afterInventory,
      objects: [], modifiedObjects: [], removedObjects: [], gemAmount: 0,
      rewards: [{ itemID: removedItem.id, amount: 1, source: "auto-pickup" }],
      lootReason: "auto-pickup", removedItemID: removedItem.id,
    };
  }

  if (typeof luckyActive !== 'boolean' || !Number.isFinite(luckySample) || luckySample < 0 || luckySample >= 1) {
    return rejected('invalid-luck-entropy');
  }
  const lucky = luckyActive && luckySample < 0.1;
  const loot = planDestroyedTileLoot(removedItem, itemLookup, { sample, lucky, luckySeedSample, cloverActive: luckyActive, treasureScarfSample });
  if (!loot.accepted) {
    return rejected("break-loot-rejected", { lootReason: loot.reason });
  }
  const staged = stageTileLootObjects(
    afterWorld,
    loot.rewards,
    itemLookup,
    x,
    y,
    positionSamples,
  );
  if (!staged.accepted) {
    return rejected("break-object-stage-rejected", {
      stageReason: staged.reason,
      rewardCount: loot.rewards.length,
    });
  }
  const gemAmount = blockGemAmount(removedItem, { sample, bonusSample: gemBonusSample, amountSample: gemAmountSample, doubleChanceActive: gemDoubleChanceActive, doubleSample: gemDoubleSample, lucky });
  const gems = stageTileGems(afterWorld, x, y, gemAmount, itemLookup, { positionSample: gemPositionSample });
  if (!gems.accepted) return rejected("break-object-stage-rejected", { stageReason: gems.reason });
  adoptObjectBatch(afterWorld, gems);
  return {
    handled: true,
    accepted: true,
    changed: true,
    reason: "fist-break-staged",
    action,
    afterWorld,
    objects: [...staged.objects, ...gems.objects],
    modifiedObjects: [...(staged.modifiedObjects ?? []), ...gems.modifiedObjects],
    removedObjects: [...(staged.removedObjects ?? []), ...gems.removedObjects],
    gemAmount,
    rewards: gemAmount > 0 ? [...loot.rewards, { itemID: 112, amount: gemAmount, source: "block-gems" }] : loot.rewards,
    lootReason: loot.reason,
    removedItemID: removedItem.id,
    ...(boothReturn ? { inventory: boothReturn.inventory, recoveredItemIDs: boothReturn.returnedItemIDs } : {}),
    ...(displayReturn ? { inventory: displayReturn.inventory, recoveredItemID: displayReturn.transferredItemID } : {}),
  };
}
