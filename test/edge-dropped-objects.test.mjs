import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld, LocalSandboxStore } from "../src/local-sandbox.mjs";
import { buildDroppedObjectSpawnPacket, droppedObjectPickupToken, normalizeDroppedObjectState, serializeDroppedObjectFooter, stageCreativeDroppedObject, stageDroppedObjectPickup } from "../src/dropped-objects.mjs";
import { stageOrdinaryFistBreak, stageMatureTreeHarvest } from "../src/loot-transactions.mjs";
import { stageLocalInventoryDrop } from "../src/inventory-actions.mjs";
import { inventoryDropPosition } from "../src/inventory-drop-placement.mjs";
import { creditCreativeStack } from "../src/sandbox-protocol.mjs";

const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const world = () => LocalWorld.create("EDGE", 40, 24, { itemLookup: lookup });

test("sprite origins down to -8 survive normalization and native float serialization", () => {
  const source = world();
  const staged = stageCreativeDroppedObject(source, lookup.byID.get(2), 7, { x: -8, y: -8 });
  assert.equal(staged.accepted, true);
  const state = normalizeDroppedObjectState(staged, { itemLookup: lookup, width: 40, height: 24 });
  assert.deepEqual(state.droppedObjects, staged.droppedObjects);
  const footer = serializeDroppedObjectFooter(state.droppedObjects, state.lastDroppedObjectUID);
  assert.equal(footer.readFloatLE(22), -8);
  assert.equal(footer.readFloatLE(26), -8);
  const spawn = buildDroppedObjectSpawnPacket(staged.object);
  assert.equal(spawn.readFloatLE(28), -8);
  assert.equal(spawn.readFloatLE(32), -8);
  for (const bad of [-8.00000001, -9, -Infinity, NaN]) {
    assert.equal(stageCreativeDroppedObject(source, lookup.byID.get(2), 1, { x: bad, y: 0 }).accepted, false);
    assert.throws(() => normalizeDroppedObjectState({ ...state, droppedObjects: [{ ...staged.object, y: bad }] }, { itemLookup: lookup, width: 40, height: 24 }));
  }
  // Previously accepted right/bottom origins remain readable in schema 4.
  assert.equal(stageCreativeDroppedObject(source, lookup.byID.get(2), 1, { x: 1279, y: 767 }).accepted, true);
});

test("a left-edge inventory drop debits and merges at its actual sprite center", () => {
  const source = world();
  const inventory = new Map([[2, 10]]);
  const placement = inventoryDropPosition(source, 16, 0, { tankState: 0x10, rollInteger: () => 0 });
  assert.deepEqual(placement.position, { x: -6, y: 7 });
  const first = stageLocalInventoryDrop(source, inventory, lookup.byID.get(2), 7, placement.position);
  assert.equal(first.accepted, true);
  assert.equal(first.inventory.get(2), 3);
  assert.equal(first.object.x, -6);
  const second = stageLocalInventoryDrop({ ...source, droppedObjects: first.droppedObjects, lastDroppedObjectUID: first.lastDroppedObjectUID }, first.inventory, lookup.byID.get(2), 3, placement.position);
  assert.equal(second.accepted, true);
  assert.equal(second.object, null);
  assert.equal(second.modifiedObjects[0].count, 10);
  assert.equal(second.modifiedObjects[0].x, -6);
  assert.equal(second.inventory.has(2), false);
  assert.equal(inventory.get(2), 10);
  assert.deepEqual(source.droppedObjects, []);
});

test("top-row block and tree gem scatter commits, reloads and collects from an in-world avatar", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-edge-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup: lookup });
    const source = store.loadWorld("EDGE");
    source.tileAt(2, 0).fg = 340;
    Object.assign(source.tileAt(3, 0), { fg: 341, flags: 0, extra: { kind: "seed", placedAtMs: 1, fruitCount: 2, willSpawnSeed: true } });
    store.saveWorld(source);
    const broken = stageOrdinaryFistBreak(source, 2, 0, lookup.byID.get(18), lookup, { sample: 0.99, gemAmountSample: 0.99, gemPositionSample: () => 0 });
    assert.equal(broken.changed, true);
    assert.ok(broken.objects.every(({ y }) => y === -3));
    const harvested = stageMatureTreeHarvest(broken.afterWorld, 3, 0, lookup, { nowMs: 1_000_000_000, gemSample: 0.99, gemPositionSample: () => 0 });
    assert.equal(harvested.changed, true);
    store.saveWorld(harvested.afterWorld);
    const restored = new LocalSandboxStore(directory, { itemLookup: lookup }).loadWorld("EDGE");
    assert.equal(restored.tileAt(2, 0).fg, 0);
    assert.equal(restored.tileAt(3, 0).fg, 0);
    const gems = restored.droppedObjects.filter(({ itemID }) => itemID === 112);
    assert.equal(gems.reduce((sum, object) => sum + object.count, 0), 40);
    assert.ok(gems.every(({ y }) => y === -3));
    const object = gems[0];
    const request = { type: 11, state: 0, info: object.uid, xPos: object.x, yPos: 0, xPunch: droppedObjectPickupToken(object.x, 0), yPunch: 0 };
    const picked = stageDroppedObjectPickup(restored, new Map(), request, { itemLookup: lookup, creditStack: creditCreativeStack, gems: 5, sessionX: object.x, sessionY: 0 });
    assert.equal(picked.accepted, true);
    assert.equal(picked.gems, 15);
    assert.equal(picked.droppedObjects.some(({ uid }) => uid === object.uid), false);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
