import assert from "node:assert/strict";
import test from "node:test";
import { stageMergedDroppedObject } from "../src/dropped-object-merging.mjs";
import { stageLocalInventoryDrop } from "../src/inventory-actions.mjs";
import { MAX_DROPPED_OBJECT_UID, MAX_DROPPED_OBJECTS } from "../src/dropped-objects.mjs";

const item = { id: 2, type: 0, name: "Dirt", maxAmount: 200 };
const position = { x: 100, y: 70 };
const object = (uid, count, overrides = {}) => ({ uid, itemID: 2, count, x: 100, y: 70, flags: 0, ...overrides });
const world = (objects, lastDroppedObjectUID = objects.at(-1)?.uid ?? 0) => ({
  width: 40, height: 24, droppedObjects: objects, lastDroppedObjectUID,
});

test("native drop merges into an existing object without creating a UID or mutating inputs", () => {
  const source = world([object(7, 150)]);
  const inventory = new Map([[2, 100]]);
  const before = structuredClone(source);
  const result = stageLocalInventoryDrop(source, inventory, item, 30, position);
  assert.equal(result.accepted, true);
  assert.equal(result.object, null);
  assert.deepEqual(result.modifiedObjects, [object(7, 180)]);
  assert.deepEqual(result.removedObjects, []);
  assert.equal(result.lastDroppedObjectUID, 7);
  assert.equal(result.inventory.get(2), 70);
  assert.equal(result.droppedObjects[0].count + result.inventory.get(2), 250);
  assert.deepEqual(source, before);
  assert.equal(inventory.get(2), 100);
});

test("overflow fills existing stacks, allocates only the remainder, and centers it in the tile", () => {
  const source = world([object(7, 190)]);
  const result = stageMergedDroppedObject(source, item, 30, position);
  assert.deepEqual(result.modifiedObjects, [object(7, 200)]);
  assert.deepEqual(result.object, object(8, 20, { x: 104, y: 72 }));
  assert.equal(result.lastDroppedObjectUID, 8);
  assert.equal(source.droppedObjects[0].count, 190);
  const full = stageMergedDroppedObject(world([object(9, 200)]), item, 30, position);
  assert.deepEqual(full.modifiedObjects, []);
  assert.deepEqual(full.object, object(10, 30, { x: 104, y: 72 }));
  const first = stageMergedDroppedObject(world([]), item, 30, position);
  assert.deepEqual(first.object, object(1, 30), "first drop retains its scatter");
});

test("compaction deletes absorbed old objects and retains the reference's surviving IDs", () => {
  const source = world([object(4, 100), object(5, 50), object(9, 100)]);
  const result = stageMergedDroppedObject(source, item, 25, position);
  assert.equal(result.object, null);
  assert.deepEqual(result.removedObjects, [object(5, 50)]);
  assert.deepEqual(result.modifiedObjects, [object(4, 200), object(9, 75)]);
  assert.deepEqual(result.droppedObjects, [object(4, 200), object(9, 75)]);
  const exact = stageMergedDroppedObject(world([object(4, 100), object(5, 100)]), item, 25, position);
  assert.deepEqual(exact.droppedObjects, [object(4, 200), object(5, 25)], "a zeroed base can receive the following stack in the reference pass");
});

test("merge membership uses sprite centers and excludes other items, adjacent tiles and non-stacking objects", () => {
  const source = world([
    object(1, 20, { x: 90 }), // Sprite origin lies in previous tile; center is in target.
    object(2, 20, { x: 120 }), // Center is exactly in the next tile.
    object(3, 20, { itemID: 4 }),
    object(4, 20, { flags: 4 }),
  ]);
  const result = stageMergedDroppedObject(source, item, 30, position);
  assert.deepEqual(result.modifiedObjects, [object(1, 50, { x: 90 })]);
  assert.deepEqual(result.droppedObjects.slice(1), source.droppedObjects.slice(1));
  const fish = stageMergedDroppedObject(world([object(1, 37)]), { ...item, type: 64 }, 22, position);
  assert.equal(fish.object.count, 22);
  assert.equal(fish.droppedObjects[0].count, 37, "fish weights are not added together by ordinary-stack merging");
});

test("complete merges work at world/UID capacity; overflowing failures preserve all original stacks", () => {
  const source = world(Array.from({ length: MAX_DROPPED_OBJECTS }, (_, index) =>
    object(index + 1, index === 0 ? 190 : 200, { x: index === 0 ? 100 : 300 })), MAX_DROPPED_OBJECT_UID);
  const before = structuredClone(source);
  assert.equal(stageMergedDroppedObject(source, item, 10, position).accepted, true);
  assert.equal(stageMergedDroppedObject(source, item, 11, position).reason, "object-limit");
  assert.equal(stageMergedDroppedObject(world([object(1, 190)], MAX_DROPPED_OBJECT_UID), item, 11, position).reason, "uid-exhausted");
  assert.deepEqual(source, before);
  for (const count of [0, 201, NaN]) assert.equal(stageMergedDroppedObject(source, item, count, position).accepted, false);
  assert.equal(stageMergedDroppedObject(source, item, 10, { x: -9, y: 70 }).accepted, false);
});

test("merging respects per-item capacity and conserves every unit across varied batches", () => {
  for (const maximum of [10, 100, 200]) {
    for (const counts of [[1, 1, 1], [maximum - 1, maximum, 2], [maximum, maximum], [1, maximum - 1, 1]]) {
      const source = world(counts.map((count, index) => object(index + 1, count)));
      for (const count of [1, maximum - 1, maximum]) {
        const result = stageMergedDroppedObject(source, { ...item, maxAmount: maximum }, count, position);
        assert.equal(result.accepted, true);
        assert.equal(result.droppedObjects.reduce((sum, value) => sum + value.count, 0), counts.reduce((a, b) => a + b, 0) + count);
        assert.ok(result.droppedObjects.every((value) => value.count >= 1 && value.count <= maximum));
        assert.equal(new Set(result.droppedObjects.map(({ uid }) => uid)).size, result.droppedObjects.length);
        assert.deepEqual(source.droppedObjects.map(({ count }) => count), counts);
      }
    }
  }
});

test("a newly spawned non-stacking object cannot be absorbed by existing ordinary stacks", () => {
  const source = world([object(7, 10)]);
  const result = stageMergedDroppedObject(source, item, 20, { ...position, flags: 4 });
  assert.equal(result.accepted, true);
  assert.deepEqual(result.droppedObjects, [object(7, 10), object(8, 20, { flags: 4 })]);
  assert.deepEqual(result.modifiedObjects, []);
  assert.deepEqual(result.removedObjects, []);
  assert.deepEqual(source.droppedObjects, [object(7, 10)]);
});
