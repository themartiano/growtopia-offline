import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { stageDroppedObjectPickup, droppedObjectPickupToken } from "../src/dropped-objects.mjs";
import { creditCreativeStack, toggleClassicChest } from "../src/sandbox-protocol.mjs";
const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function fixture(id, objectID = 2, x = 64, y = 64) {
  const world = LocalWorld.create("CHESTS", 40, 24, { itemLookup: lookup });
  Object.assign(world.tileAt(2, 2), { fg: id, bg: 14, flags: lookup.byID.get(id).flags & 1 ? 0x20 : 0 });
  world.droppedObjects = [{ uid: 1, itemID: objectID, count: 3, x, y, flags: 0 }];
  world.lastDroppedObjectUID = 1;
  return world;
}
function pickup(world, inventory = new Map()) {
  return stageDroppedObjectPickup(world, inventory, {
    type: 11, info: 1, xPos: 64, yPos: 64, xPunch: droppedObjectPickupToken(64, 64),
  }, { itemLookup: lookup, creditStack: creditCreativeStack, gems: 10, sessionX: 64, sessionY: 64 });
}
test("all eight chest families protect closed item and gem contents without altering balances", () => {
  const chests = [...lookup.byID.values()].filter(i => i.type === 32);
  assert.equal(chests.length, 8);
  for (const chest of chests) for (const objectID of [2, 112]) {
    const world = fixture(chest.id, objectID), inventory = new Map([[2, 199]]);
    const before = world.toJSON();
    assert.equal(pickup(world, inventory).reason, "chest-closed");
    assert.deepEqual(world.toJSON(), before); assert.equal(inventory.get(2), 199);
    toggleClassicChest(world.tileAt(2, 2), chest);
    const open = pickup(world, inventory);
    assert.equal(open.accepted, true);
    assert.equal(world.tileAt(2, 2).flags, (chest.flags & 1 ? 0x20 : 0) | 0x40);
    if (objectID === 112) assert.equal(open.gems, 13);
    else { assert.equal(open.inventory.get(2), 200); assert.equal(open.remainderObject.count, 2); }
    toggleClassicChest(world.tileAt(2, 2), chest);
    assert.equal(pickup(world).reason, "chest-closed");
  }
});
test("closed chest checks use the object's center at all four tile edges", () => {
  for (const [x, y, blocked] of [[56, 64, true], [55.99, 64, false], [87.99, 64, true], [88, 64, false], [64, 56, true], [64, 55.99, false], [64, 87.99, true], [64, 88, false]]) {
    const result = pickup(fixture(596, 2, x, y));
    assert.equal(result.accepted, !blocked, `${x},${y}`);
  }
});
test("opening preserves full-stack rejection and removing the chest exposes existing contents", () => {
  const world = fixture(824);
  toggleClassicChest(world.tileAt(2, 2), lookup.byID.get(824));
  assert.equal(pickup(world, new Map([[2, 200]])).accepted, false);
  toggleClassicChest(world.tileAt(2, 2), lookup.byID.get(824));
  world.tileAt(2, 2).fg = 0;
  assert.equal(pickup(world).accepted, true);
});
