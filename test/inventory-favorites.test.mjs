import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildFavoriteItemsDialog,
  MAX_FAVORITE_ITEMS,
  normalizeFavoriteItemIDs,
  toggleFavoriteItem,
} from "../src/inventory-favorites.mjs";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";

test("favorite IDs are unique, bounded, and preserve backpack order", () => {
  const source = [2, 2, -1, 65_536, ...Array.from({ length: 30 }, (_, i) => i + 10)];
  const normalized = normalizeFavoriteItemIDs(source);
  assert.equal(normalized.length, MAX_FAVORITE_ITEMS);
  assert.deepEqual(normalized.slice(0, 3), [2, 10, 11]);
  assert.equal(new Set(normalized).size, normalized.length);
  assert.deepEqual(normalizeFavoriteItemIDs([2, 3], { maximum: 0 }), []);
});

test("favorite toggles are explicit and enforce the native twenty-item limit", () => {
  const availableItemIDs = new Set([2, 3, ...Array.from({ length: 20 }, (_, i) => i + 100)]);
  const added = toggleFavoriteItem([], 2, { availableItemIDs });
  assert.deepEqual(added, {
    accepted: true,
    changed: true,
    favorite: true,
    itemIDs: [2],
    reason: "favorite-added",
  });
  const removed = toggleFavoriteItem(added.itemIDs, 2, { availableItemIDs });
  assert.equal(removed.accepted, true);
  assert.equal(removed.favorite, false);
  assert.deepEqual(removed.itemIDs, []);

  const full = Array.from({ length: 20 }, (_, i) => i + 100);
  const rejected = toggleFavoriteItem(full, 3, { availableItemIDs });
  assert.equal(rejected.accepted, false);
  assert.equal(rejected.reason, "favorite-limit");
  assert.deepEqual(rejected.itemIDs, full);
  assert.equal(
    toggleFavoriteItem([], 999, { availableItemIDs }).reason,
    "favorite-item-unavailable",
  );
});

test("favorite dialog is readable and sanitizes catalogue names", () => {
  const dialog = buildFavoriteItemsDialog([2, 242], (itemID) =>
    itemID === 2 ? "Dirt" : "World|Lock\nunsafe"
  );
  assert.match(dialog, /2\/20 local favorites/u);
  assert.match(dialog, /`wDirt``\|left\|2\|/u);
  assert.match(dialog, /`wWorld Lock\?unsafe``\|left\|242\|/u);
  assert.match(dialog, /end_dialog\|local_inventory_favorites\|Close\|\|/u);
});

test("favorite IDs persist in a strict local-only sidecar", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-favorites-"));
  try {
    const store = new LocalSandboxStore(directory);
    assert.deepEqual(store.loadFavoriteItemIDs(), []);
    assert.deepEqual(store.saveFavoriteItemIDs(new Set([242, 2, 242])), [242, 2]);
    assert.deepEqual(new LocalSandboxStore(directory).loadFavoriteItemIDs(), [242, 2]);
    assert.deepEqual(
      JSON.parse(readFileSync(join(directory, "favorite-items.json"), "utf8")),
      { schema: 1, itemIDs: [242, 2] },
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
