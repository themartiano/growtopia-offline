// Exact v5.55 ARM64 evidence, slice SHA-256
// 8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21:
// type-67 constructor jump table -> 0x100aa40d4: discriminator 28, flags 0,
// elapsed age 0, decoration byte 0. Codec 0x100aa0b90 -> 0x100aa2138 writes
// u8 flags, u32 age seconds, u8 decorations after the discriminator.
// Tooltip 0x100a8fd04 loads object+0x60 and appends "% Decorated"; the same
// tooltip compares catalogue grow time with elapsed age for "to gift!".
// Only the constructor-zero flag is emitted: its nonzero lifecycle is not yet
// implemented. Gift pools must be verified before collecting/resetting a tree.
export const GIVING_TREE_ITEM_ID = 3200;
export const GIVING_TREE_ITEM_TYPE = 67;
export const TREE_DECORATIONS_ITEM_ID = 3204;
export const GIVING_TREE_CHARGE_SECONDS = 14_400;
export const TILE_EXTRA_TYPE_GIVING_TREE = 28;

export function isGivingTreeItem(item) {
  return item?.id === GIVING_TREE_ITEM_ID && item?.type === GIVING_TREE_ITEM_TYPE;
}

export function sanitizeGivingTreeExtra(value, { nowMs = Date.now() } = {}) {
  const source = value && typeof value === "object" ? value : {};
  const fallback = Number.isSafeInteger(nowMs) && nowMs >= 0 ? nowMs : 0;
  return {
    kind: "giving-tree",
    placedAtMs: Number.isSafeInteger(source.placedAtMs) && source.placedAtMs >= 0
      ? source.placedAtMs : fallback,
    decorations: Number.isInteger(source.decorations) && source.decorations >= 0 && source.decorations <= 100
      ? source.decorations : 0,
  };
}

export function serializeGivingTreeExtra(value, { nowMs = Date.now() } = {}) {
  const extra = sanitizeGivingTreeExtra(value, { nowMs });
  const elapsed = Number.isSafeInteger(nowMs)
    ? Math.max(0, Math.min(0xffffffff, Math.floor((nowMs - extra.placedAtMs) / 1000))) : 0;
  const data = Buffer.alloc(7);
  data.writeUInt8(TILE_EXTRA_TYPE_GIVING_TREE, 0);
  data.writeUInt8(0, 1);
  data.writeUInt32LE(elapsed, 2);
  data.writeUInt8(extra.decorations, 6);
  return data;
}

export function applyGivingTreeAction(tile, heldItem, { winterfestActive = false, nowMs = Date.now() } = {}) {
  if (tile?.fg !== GIVING_TREE_ITEM_ID || tile.extra?.kind !== "giving-tree" ||
    !([18, 32].includes(heldItem?.id) || (heldItem?.id === TREE_DECORATIONS_ITEM_ID && heldItem.type === 8))) {
    return { handled: false, changed: false, reason: "not-giving-tree-action" };
  }
  const extra = tile.extra;
  if (!Number.isSafeInteger(nowMs) || nowMs < 0 ||
    !Number.isSafeInteger(extra.placedAtMs) || extra.placedAtMs < 0 ||
    !Number.isInteger(extra.decorations) || extra.decorations < 0 || extra.decorations > 100) {
    return { handled: true, changed: false, reason: "giving-tree-state-invalid" };
  }
  const remainingSeconds = Math.max(0, Math.ceil((GIVING_TREE_CHARGE_SECONDS * 1000 - (nowMs - extra.placedAtMs)) / 1000));
  const result = { handled: true, changed: false, decorations: extra.decorations, remainingSeconds };
  if (winterfestActive !== true) return { ...result, reason: "giving-tree-out-of-season" };
  if (nowMs < extra.placedAtMs) return { ...result, reason: "giving-tree-clock-rollback" };
  if (heldItem.id === TREE_DECORATIONS_ITEM_ID) {
    if (extra.decorations === 100) return { ...result, reason: "giving-tree-fully-decorated" };
    tile.extra = { ...extra, decorations: extra.decorations + 1 };
    return { ...result, changed: true, decorations: tile.extra.decorations, reason: "giving-tree-decorated" };
  }
  return { ...result, reason: remainingSeconds > 0 ? "giving-tree-charging" : "giving-tree-reward-unsupported" };
}
