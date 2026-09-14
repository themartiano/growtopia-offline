import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
import { createClothingSlots, resolveWearableEffects } from "../src/wearable-effects.mjs";
import { DIAMOND_HORN_CYCLE, stageWearableActivation } from "../src/wearable-activation.mjs";
const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);

test("Diamond Horn activation equips first, then unequips and transforms the full stack through all three forms", () => {
  for (const [sourceID, targetID] of DIAMOND_HORN_CYCLE) {
    const inventory = new Map([[sourceID, 2]]), clothing = createClothingSlots({ shoes: 496 });
    const worn = stageWearableActivation(inventory, clothing, lookup.byID.get(sourceID), lookup);
    assert.equal(worn.equipped, true);
    assert.equal(worn.inventory.get(sourceID), 2);
    assert.equal(worn.clothing.hat, sourceID);
    assert.equal(resolveWearableEffects({ equipped: worn.clothing }).buildRange, 0x81);
    const removed = stageWearableActivation(worn.inventory, worn.clothing, lookup.byID.get(sourceID), lookup);
    assert.equal(removed.transformed, true);
    assert.equal(removed.inventory.has(sourceID), false);
    assert.equal(removed.inventory.get(targetID), 2);
    assert.equal(removed.clothing.hat, 0);
    assert.equal(removed.clothing.shoes, 496);
    assert.equal(resolveWearableEffects({ equipped: removed.clothing }).buildRange, 0x80);
    assert.equal(inventory.get(sourceID), 2);
    assert.equal(clothing.hat, 0);
  }
});

test("transformation merges only if the full target fits; missing stacks and ordinary toggles remain correct", () => {
  const clothing = createClothingSlots({ hat: 4746 });
  const inventory = new Map([[4746, 2], [4748, 199]]);
  assert.equal(stageWearableActivation(inventory, clothing, lookup.byID.get(4746), lookup).reason, "target-stack-full");
  assert.equal(clothing.hat, 4746);
  assert.equal(inventory.get(4746), 2);
  inventory.set(4748, 198);
  const merged = stageWearableActivation(inventory, clothing, lookup.byID.get(4746), lookup);
  assert.equal(merged.inventory.get(4748), 200);
  assert.equal(merged.clothing.hat, 0);
  assert.equal(stageWearableActivation(new Map(), clothing, lookup.byID.get(4746), lookup).accepted, false);
  const ordinary = stageWearableActivation(new Map([[156, 1]]), createClothingSlots({ back: 156 }), lookup.byID.get(156), lookup);
  assert.equal(ordinary.equipped, false);
  assert.equal(ordinary.inventory.get(156), 1);
  assert.equal(ordinary.clothing.back, 0);
});

test("failed activation saves preserve inventory and equipment; a committed transformation survives restart", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-activation-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup: lookup });
    store.savePlayerState(new Map([[4746, 2]]), { hat: 4746, shoes: 496 }, {}, null, {}, 123, 101);
    const before = store.loadPlayerState();
    const result = stageWearableActivation(before.inventory, before.clothing, lookup.byID.get(4746), lookup);
    const obstruction = join(directory, "player.json.tmp");
    mkdirSync(obstruction);
    assert.throws(() => store.savePlayerState(result.inventory, result.clothing, before.controls, before.respawn, before.profile, before.gems));
    assert.equal(before.clothing.hat, 4746);
    assert.equal(before.inventory.get(4746), 2);
    assert.equal(store.loadPlayerState().clothing.hat, 4746);
    rmSync(obstruction, { recursive: true });
    store.savePlayerState(result.inventory, result.clothing, before.controls, before.respawn, before.profile, before.gems);
    const after = new LocalSandboxStore(directory, { itemLookup: lookup }).loadPlayerState();
    assert.equal(after.clothing.hat, 0);
    assert.equal(after.clothing.shoes, 496);
    assert.equal(after.inventory.get(4748), 2);
    assert.equal(after.inventory.has(4746), false);
    assert.equal(after.gems, 123);
    assert.equal(after.firesExtinguished, 101);
    assert.deepEqual(after.profile, before.profile);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
