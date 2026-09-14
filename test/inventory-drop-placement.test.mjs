import assert from "node:assert/strict";
import test from "node:test";
import { inventoryDropPosition, inventoryDropPlacementMessage } from "../src/inventory-drop-placement.mjs";
import { stageLocalInventoryDrop } from "../src/inventory-actions.mjs";

function fixture() {
  const tiles = Array.from({ length: 100 }, () => ({ fg: 0, bg: 0, flags: 0 }));
  return {
    width: 10, height: 10, lastDroppedObjectUID: 0, droppedObjects: [], tiles,
    tileAt(x, y) { return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < 10 && y < 10 ? tiles[y * 10 + x] : null; },
    itemLookup: { byID: new Map([[0, { id: 0, collisionType: 0 }], [6, { id: 6, collisionType: 0 }]]) },
  };
}

const noScatter = { rollInteger: () => 0 };

test("native drop uses avatar center, facing and inclusive scatter, then clamps within the destination tile", () => {
  const world = fixture();
  assert.deepEqual(inventoryDropPosition(world, 100, 80, noScatter).position, { x: 126, y: 85 });
  assert.deepEqual(inventoryDropPosition(world, 100, 80, { ...noScatter, tankState: 0x10 }).position, { x: 78, y: 85 });
  const bounds = [];
  assert.deepEqual(inventoryDropPosition(world, 100, 64, { rollInteger(min, max) { bounds.push([min, max]); return min; } }).position, { x: 117, y: 68 });
  assert.deepEqual(bounds, [[-7, 7], [-3, 3]]);
  assert.deepEqual(inventoryDropPosition(world, 100, 64, { rollInteger: (_, max) => max - 1 }).position, { x: 132, y: 73 });
  assert.deepEqual(inventoryDropPosition(world, 94, 81, noScatter).position, { x: 122, y: 90 });
  assert.equal(inventoryDropPosition(world, 0, 64, { ...noScatter, tankState: 0x10 }).reason, "drop-blocked");
  assert.equal(inventoryDropPosition(world, 300, 64, noScatter).reason, "drop-blocked");
  for (const x of [NaN, Infinity, -Infinity]) assert.equal(inventoryDropPosition(world, x, 64).accepted, false);
});

test("drop collision follows displayed foreground/background and switched tile state", () => {
  const world = fixture();
  const tile = world.tileAt(4, 2);
  for (let collisionType = 0; collisionType <= 13; collisionType += 1) {
    world.itemLookup.byID.set(100, { id: 100, collisionType });
    for (const flags of [0, 0x40]) {
      Object.assign(tile, { fg: 100, bg: 0, flags });
      const expected = collisionType === 0 || collisionType === 5 || collisionType === 4 && flags !== 0 || collisionType === 9 && flags === 0;
      assert.equal(inventoryDropPosition(world, 100, 64, noScatter).accepted, expected, `collision=${collisionType}, flags=${flags}`);
    }
  }
  world.itemLookup.byID.set(100, { id: 100, collisionType: 1 });
  Object.assign(tile, { fg: 0, bg: 100, flags: 0 });
  assert.equal(inventoryDropPosition(world, 100, 64, noScatter).reason, "drop-blocked");
  world.itemLookup.byID.set(101, { id: 101, collisionType: 0 });
  tile.fg = 101;
  assert.equal(inventoryDropPosition(world, 100, 64, noScatter).accepted, true, "foreground is the displayed item when present");
  tile.fg = 999;
  assert.equal(inventoryDropPosition(world, 100, 64, noScatter).reason, "drop-blocked");
  tile.fg = 6;
  assert.equal(inventoryDropPosition(world, 100, 64, noScatter).reason, "drop-main-door");
  assert.match(inventoryDropPlacementMessage("drop-main-door"), /white door/);
});

test("twenty stacks fill a tile regardless of type or count; freeing one allows a conserved drop", () => {
  const world = fixture();
  const inventory = new Map([[2, 50]]);
  const item = { id: 2, name: "Dirt", maxAmount: 200 };
  world.droppedObjects = Array.from({ length: 19 }, (_, index) => ({ uid: index + 1, itemID: index % 2 ? 2 : 112, count: index % 2 ? 200 : 1, x: 130, y: 76, flags: 0 }));
  world.droppedObjects.push({ uid: 20, itemID: 2, count: 200, x: 160, y: 76, flags: 0 });
  world.lastDroppedObjectUID = 20;
  const placement = inventoryDropPosition(world, 110, 64, noScatter);
  assert.equal(placement.accepted, true, "an adjacent tile's objects do not count");
  const stage = stageLocalInventoryDrop(world, inventory, item, 7, placement.position);
  assert.equal(stage.inventory.get(2), 43);
  assert.equal(world.droppedObjects.length, 20);
  assert.equal(inventory.get(2), 50);
  const afterWorld = { ...world, ...stage };
  assert.equal(inventoryDropPosition(afterWorld, 100, 64, noScatter).reason, "drop-tile-full");
  assert.match(inventoryDropPlacementMessage("drop-tile-full"), /emptier/);
  afterWorld.droppedObjects = afterWorld.droppedObjects.filter(({ uid }) => uid !== 1);
  assert.equal(inventoryDropPosition(afterWorld, 100, 64, noScatter).accepted, true);
});
