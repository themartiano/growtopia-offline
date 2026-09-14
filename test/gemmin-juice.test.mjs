import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { TEMPORARY_POWER, activeTemporaryPowers, stageTemporaryConsumable } from "../src/temporary-effects.mjs";
import { resolveWearableEffects, XENONITE_FLAGS_2 } from "../src/wearable-effects.mjs";
import { blockGemAmount, stageTileGems, treeGemAmount } from "../src/gem-loot.mjs";
import { stageOrdinaryFistBreak } from "../src/loot-transactions.mjs";
import { buildPlayerInfoDialog } from "../src/player-info.mjs";

const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const juice = lookup.byID.get(4348), block = lookup.byID.get(340);
const power = TEMPORARY_POWER.DOUBLE_BLOCK_GEMS;

test("Gemmin' Juice consumes one item for its description-exact 30-minute effect and exposes readable status", () => {
  assert.equal(juice.name, "Gemmin' Juice");
  assert.match(juice.description, /10% chance of getting double gems from any blocks you break for 30 minutes/);
  const inventory = new Map([[4348, 1]]), effects = new Map();
  const result = stageTemporaryConsumable(inventory, effects, juice, { nowMs: 1000 });
  assert.equal(result.durationMs, 1_800_000);
  assert.equal(result.expiresAt, 1_801_000);
  assert.equal(result.inventory.has(4348), false);
  assert.equal(inventory.get(4348), 1);
  assert.equal(effects.size, 0);
  assert.equal(stageTemporaryConsumable(result.inventory, result.effects, juice, { nowMs: 2000 }).accepted, false);
  assert.deepEqual(activeTemporaryPowers(result.effects, { nowMs: 1_800_999 }), [power]);
  assert.deepEqual(activeTemporaryPowers(result.effects, { nowMs: 1_801_000 }), []);
  const dialog = buildPlayerInfoDialog({ temporaryEffects: result.effects, itemLookup: lookup, effectiveTemporaryPowers: [power] }, { nowMs: 1000 });
  assert.match(dialog, /10% chance of double block gems - Gemmin' Juice - 30m 0s remaining/);
});

test("the doubling roll multiplies only eligible block gems and preserves the exact 10% boundary", () => {
  const options = { sample: 0.99, bonusSample: 0, amountSample: 0.99, doubleChanceActive: true };
  assert.equal(blockGemAmount(block, { ...options, doubleSample: 0.099999 }), 42);
  assert.equal(blockGemAmount(block, { ...options, doubleSample: 0.1 }), 21);
  assert.equal(blockGemAmount(block, { ...options, doubleSample: 0, doubleChanceActive: false }), 21);
  assert.equal(blockGemAmount(block, { ...options, sample: 0.1, doubleSample: 0 }), 0);
  assert.equal(blockGemAmount({ ...block, flags2: 0x20000 }, { ...options, doubleSample: 0 }), 0);
  assert.equal(blockGemAmount({ ...block, rarity: 998 }, { ...options, amountSample: 0.9999, doubleSample: 0 }), 498);
  assert.equal(blockGemAmount(block, { ...options, doubleSample: NaN }), null);
  assert.equal(treeGemAmount(lookup.byID.get(341), block, { sample: 0.99, doubleChanceActive: true, doubleSample: 0 }), 20);
  const source = LocalWorld.create("JUICE", 40, 24, { itemLookup: lookup });
  const gems = stageTileGems(source, 2, 2, 498, lookup);
  assert.equal(gems.accepted, true);
  assert.equal(gems.objects.reduce((sum, object) => sum + object.count, 0), 498);
  assert.ok(gems.objects.every(({ count }) => [1, 5, 10, 50, 100].includes(count)));
});

test("Xenonite blocks the server reward power without giving it movement or appearance flags", () => {
  const base = resolveWearableEffects({});
  const active = resolveWearableEffects({ temporaryPowers: [power] });
  assert.ok(active.temporaryPowers.includes(power));
  for (const field of ["gravity", "speed", "acceleration", "blockDamage", "skinColor", "flags"]) assert.equal(active[field], base[field]);
  const blocked = resolveWearableEffects({ temporaryPowers: [power], xenonite: { flags: 0, flags2: XENONITE_FLAGS_2.BLOCK_TEMPORARY_POWERUPS } });
  assert.equal(blocked.temporaryPowers.includes(power), false);
  assert.equal(resolveWearableEffects({ temporaryPowers: [power], base: { temporaryPowerupsAllowed: false } }).temporaryPowers.includes(power), false);
});

test("double gems are part of the tile after-image and a failed save cannot publish a partial reward", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-juice-world-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup: lookup });
    const source = store.loadWorld("JUICE");
    source.tileAt(2, 2).fg = 340;
    store.saveWorld(source);
    const result = stageOrdinaryFistBreak(source, 2, 2, lookup.byID.get(18), lookup, { sample: 0.99, gemAmountSample: 0.99, gemDoubleChanceActive: true, gemDoubleSample: 0 });
    assert.equal(result.gemAmount, 40);
    assert.equal(source.tileAt(2, 2).fg, 340);
    const obstruction = `${store.worldPath("JUICE")}.tmp`;
    mkdirSync(obstruction);
    assert.throws(() => store.saveWorld(result.afterWorld));
    assert.equal(new LocalSandboxStore(directory, { itemLookup: lookup }).loadWorld("JUICE").tileAt(2, 2).fg, 340);
    rmSync(obstruction, { recursive: true });
    store.saveWorld(result.afterWorld);
    const restored = new LocalSandboxStore(directory, { itemLookup: lookup }).loadWorld("JUICE");
    assert.equal(restored.droppedObjects.reduce((sum, object) => sum + object.count, 0), 40);
    assert.equal(stageOrdinaryFistBreak(restored, 2, 2, lookup.byID.get(18), lookup, { sample: 0.99, gemAmountSample: 0.99, gemDoubleChanceActive: true, gemDoubleSample: 0 }).changed, false);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
