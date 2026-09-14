import { LocalWorld } from "./local-sandbox.mjs";
import { buildItemLookup } from "./item-catalog.mjs";
import { applyBasicTileAction, isClientInventorySafeItem } from "./sandbox-protocol.mjs";
import { KNOWN_WEARABLE_EFFECTS } from "./wearable-effects.mjs";
import { temporaryEffectForItem } from "./temporary-effects.mjs";
import { providerRewardSpec } from "./provider-rewards.mjs";

/** Exercises the actual placement and save codecs without a server or GUI. */
export function auditOfflineCatalog(items, { nowMs = Date.now() } = {}) {
  const itemLookup = buildItemLookup(items);
  const records = [];
  for (const item of items) {
    const record = {
      id: item.id, name: item.name, type: item.type,
      inventorySafe: isClientInventorySafeItem(item),
      placement: "unavailable", reason: null, recordBytes: null,
      persistenceRoundTrip: null,
      wearableEffects: item.type === 20 ? [...(KNOWN_WEARABLE_EFFECTS[item.id]?.powers ?? [])] : null,
      temporaryEffect: temporaryEffectForItem(item)?.power ?? null,
      providerReward: item.type === 38 ? providerRewardSpec(item.id) !== null : null,
    };
    if (record.inventorySafe && ![8, 20, 37].includes(item.type) && ![18, 32].includes(item.id)) {
      // Every probe gets an isolated world so singleton locks/weather and state
      // from the previous item cannot influence the result.
      const world = LocalWorld.create("AUDIT", 10, 10, { itemLookup });
      const tile = world.tileAt(2, 2);
      Object.assign(tile, { fg: 0, bg: 0, parent: 0, flags: 0 });
      delete tile.extra;
      try {
        const placed = applyBasicTileAction(tile, item, {
          world, nowMs, itemLookup, seedWillSpawnSeed: false,
        });
        record.reason = placed.reason;
        if (placed.supported && (tile.fg === item.id || tile.bg === item.id)) {
          record.placement = "supported";
          const bytes = world.serializeTile(2, 2, { nowMs });
          record.recordBytes = bytes.length;
          const restored = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup });
          record.persistenceRoundTrip = bytes.equals(restored.serializeTile(2, 2, { nowMs }));
        }
      } catch (error) {
        record.placement = "error";
        record.reason = error.message;
      }
    }
    records.push(record);
  }
  const summary = {
    catalogueItems: records.length,
    inventorySafe: records.filter((r) => r.inventorySafe).length,
    supportedPlacements: records.filter((r) => r.placement === "supported").length,
    placementErrors: records.filter((r) => r.placement === "error").length,
    persistenceMismatches: records.filter((r) => r.persistenceRoundTrip === false).length,
    wearables: records.filter((r) => r.wearableEffects !== null).length,
    wearablesWithMappedEffects: records.filter((r) => r.wearableEffects?.length > 0).length,
    consumablesWithMappedTemporaryEffects: records.filter((r) => r.temporaryEffect !== null).length,
    providers: records.filter((r) => r.providerReward !== null).length,
    providersWithRewards: records.filter((r) => r.providerReward === true).length,
  };
  const byType = [...new Set(records.map((r) => r.type))].sort((a, b) => a - b).map((type) => {
    const family = records.filter((r) => r.type === type);
    return { type, items: family.length, supportedPlacements: family.filter((r) => r.placement === "supported").length };
  });
  return { summary, byType, records };
}

export function referencedFeedbackSounds(sources) {
  return [...new Set(sources.flatMap((source) =>
    [...source.matchAll(/"(?:audio\/)?([A-Za-z0-9_-]+\.wav)"/gu)].map((match) => match[1]),
  ))].sort();
}
