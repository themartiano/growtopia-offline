import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
import { LOCK_CURRENCY_ACTION, stageLockCurrency } from "../src/lock-behavior.mjs";
import { inventoryConversionSpec, stageInventoryConversion, TOKEN_CURRENCY_PAIRS, WAR_BALLOON_BUCKET_PAIRS } from "../src/inventory-conversions.mjs";

const { items } = decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)));
const lookup = buildItemLookup(items);
const item = (id) => lookup.byID.get(id);
const convert = (inventory, id, options) => stageInventoryConversion(inventory, item(id), lookup, options);

test("all six currency pairs and three bucket openings match their exact catalogue descriptions", () => {
  const expectedNames = [
    ["Growtoken", "Mega Growtoken"], ["Caduceus", "Golden Caduceus"],
    ["Wolf Ticket", "Enchanted Wolf Ticket"], ["Zombie Brain", "Pile of Zombie Brains"],
    ["Mac n' Cheese Star", "Plethora Of Mac n' Cheese Stars"], ["Buckazoid", "Mega Buckazoid"],
  ];
  assert.deepEqual(TOKEN_CURRENCY_PAIRS.map((pair) => pair.map((id) => item(id).name)), expectedNames);
  for (const pair of TOKEN_CURRENCY_PAIRS) for (const id of pair) {
    assert.equal(item(id).type, 37);
    assert.equal(item(id).maxAmount, 200);
    assert.match(item(id).description, /100/u);
    assert.match(item(id).description, /tap.*inventory/iu);
  }
  for (const [bucket, balloon] of WAR_BALLOON_BUCKET_PAIRS) {
    assert.equal(item(bucket).name, `Bucket of ${item(balloon).name}s`);
    assert.ok(item(bucket).description.includes(`100 ${item(balloon).name}s`));
    assert.match(item(bucket).description, /Double-tap.*inventory.*convert/iu);
    assert.equal(inventoryConversionSpec(item(balloon)), null);
  }
});

test("every currency conserves value through compression and expansion without changing its input", () => {
  for (const [small, large] of TOKEN_CURRENCY_PAIRS) {
    const original = new Map([[small, 150], [large, 1], [2, 17]]);
    const compressed = convert(original, small);
    assert.equal(compressed.changed, true);
    assert.deepEqual([...compressed.inventory], [[small, 50], [large, 2], [2, 17]]);
    assert.deepEqual([...original], [[small, 150], [large, 1], [2, 17]]);
    const expanded = convert(compressed.inventory, large);
    assert.equal(expanded.changed, true);
    assert.deepEqual(expanded.inventory, original);
    assert.equal(convert(new Map([[small, 99]]), small).reason, "insufficient-source");
    assert.equal(convert(new Map(), large).reason, "insufficient-source");
  }
});

test("conversion accounts for freed source slots and rejects partial or overflowing results", () => {
  const full = new Map(Array.from({ length: 249 }, (_, index) => [10_000 + index, 1]));
  full.set(1486, 100);
  const fits = convert(full, 1486);
  assert.equal(fits.inventory.size, 250);
  assert.equal(fits.inventory.has(1486), false);
  assert.equal(fits.inventory.get(6802), 1);
  full.set(1486, 101);
  assert.equal(convert(full, 1486).reason, "inventory-full");
  assert.equal(full.get(1486), 101);
  assert.equal(full.has(6802), false);
  assert.equal(convert(new Map([[1486, 100], [6802, 200]]), 1486).reason, "target-stack-full");
  assert.equal(convert(new Map([[1486, 101], [6802, 1]]), 6802).reason, "target-stack-full");
  for (const count of [-1, 0, 201, NaN, 1.5, "100"]) {
    assert.equal(convert(new Map([[1486, count]]), 1486).reason, "invalid-inventory");
  }
  assert.equal(stageInventoryConversion(new Map([[1486, 100]]), { ...item(1486), type: 8 }, lookup).handled, false);
  assert.equal(stageInventoryConversion(new Map([[1486, 100]]), item(1486), { byID: new Map([[6802, { ...item(6802), type: 8 }]]) }).reason, "conversion-catalogue-mismatch");
});

test("each bucket consumes exactly one bucket for 100 matching balloons and never creates the reverse action", () => {
  for (const [bucket, balloon] of WAR_BALLOON_BUCKET_PAIRS) {
    const source = new Map([[bucket, 2], [balloon, 100]]);
    const opened = convert(source, bucket);
    assert.equal(opened.inventory.get(bucket), 1);
    assert.equal(opened.inventory.get(balloon), 200);
    assert.equal(convert(opened.inventory, bucket).reason, "target-stack-full");
    assert.deepEqual([...source], [[bucket, 2], [balloon, 100]]);
    assert.equal(convert(source, balloon).handled, false);
    assert.deepEqual([...convert(new Map([[bucket, 1]]), bucket).inventory], [[balloon, 100]]);
  }
});

test("conversion after-images survive reload and failed writes preserve live inventory and gems", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-conversion-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup: lookup });
    const original = new Map([[1486, 100], [2, 17]]);
    store.savePlayerState(original, {}, {}, null, { displayName: "Token Keeper" }, 57);
    const player = store.loadPlayerState();
    const staged = convert(player.inventory, 1486);
    const blocked = join(directory, "player.json.tmp");
    mkdirSync(blocked);
    assert.throws(() => store.savePlayerState(staged.inventory, player.clothing, player.controls, player.respawn, player.profile, player.gems));
    assert.deepEqual(player.inventory, original);
    assert.deepEqual(store.loadPlayerState().inventory, original);
    assert.equal(store.loadPlayerState().gems, 57);
    rmSync(blocked, { recursive: true });
    store.savePlayerState(staged.inventory, player.clothing, player.controls, player.respawn, player.profile, player.gems);
    const restored = new LocalSandboxStore(directory, { itemLookup: lookup }).loadPlayerState();
    assert.deepEqual(restored.inventory, staged.inventory);
    assert.equal(restored.gems, 57);
    assert.equal(restored.profile.displayName, "Token Keeper");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("all lock conversions stage independently and remain unchanged on a failed save", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-lock-conversion-"));
  try {
    const store = new LocalSandboxStore(directory);
    for (const [source, count, action, target, produced] of [
      [242, 100, LOCK_CURRENCY_ACTION.COMPRESS_WORLD_LOCKS, 1796, 1],
      [1796, 1, LOCK_CURRENCY_ACTION.SHATTER_DIAMOND_LOCK, 242, 100],
      [1796, 100, LOCK_CURRENCY_ACTION.COMPRESS_DIAMOND_LOCKS, 7188, 1],
      [7188, 1, LOCK_CURRENCY_ACTION.SHATTER_BLUE_GEM_LOCK, 1796, 100],
    ]) {
      const before = new Map([[source, count], [2, 17]]);
      store.savePlayerState(before, {}, {}, null, {}, 57);
      const staged = stageLockCurrency(before, action);
      assert.equal(staged.changed, true);
      assert.deepEqual([...before], [[source, count], [2, 17]]);
      assert.equal(staged.inventory.has(source), false);
      assert.equal(staged.inventory.get(target), produced);
      const blocked = join(directory, "player.json.tmp");
      mkdirSync(blocked);
      assert.throws(() => store.savePlayerState(staged.inventory));
      assert.deepEqual(store.loadPlayerState().inventory, before);
      assert.equal(store.loadPlayerState().gems, 57);
      rmSync(blocked, { recursive: true });
      store.savePlayerState(staged.inventory);
      assert.deepEqual(store.loadPlayerState().inventory, staged.inventory);
      assert.equal(store.loadPlayerState().gems, 57);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
