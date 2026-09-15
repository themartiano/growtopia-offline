import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { validateWorldObjectAccess } from "../src/object-pickup-access.mjs";
import { droppedObjectPickupToken, stageDroppedObjectPickup } from "../src/dropped-objects.mjs";
import { applyBasicTileAction, creditCreativeStack } from "../src/sandbox-protocol.mjs";
const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const item = id => lookup.byID.get(id);
function fresh(id = 0) {
  const world = LocalWorld.create("PICKUPPATH", 40, 24, { itemLookup: lookup });
  Object.assign(world.tileAt(4, 2), { fg: id, bg: 14, flags: 0 });
  world.lastDroppedObjectUID = 1;
  world.droppedObjects = [{ uid: 1, itemID: 2, count: 5, x: 128, y: 64, flags: 0 }];
  return world;
}
const access = (world, options = {}) => validateWorldObjectAccess(world, world.droppedObjects[0], { itemLookup: lookup, sessionX: 64, sessionY: 64, ...options });
function lock(world, role = "owner") {
  applyBasicTileAction(world.tileAt(30, 0), item(242), { world });
  Object.assign(world.tileAt(30, 0).extra, { ownerUserID: role === "owner" ? 1 : 2, accessIDs: role === "listed" ? [1] : [] });
  world.tileAt(30, 0).flags = role === "public" ? 0x80 : 0;
}
const pickup = (world, overrides = {}) => stageDroppedObjectPickup(world, new Map([[2, 198]]), {
  type: 11, info: 1, xPos: 64, yPos: 64, xPunch: droppedObjectPickupToken(64, 64),
}, { itemLookup: lookup, creditStack: creditCreativeStack, sessionX: 64, sessionY: 64, gems: 10, requireWorldGeometry: true, ...overrides });

test("solid destinations and dynamic on/off states govern items and gems before credit", () => {
  for (const [id, flags, accepted] of [[2,0,false],[0,0,true],[596,0,false],[596,0x40,true],[1226,0,true],[1226,0x40,false]]) {
    for (const objectID of [2,112]) {
      const world = fresh(id); world.tileAt(4,2).flags = flags; world.droppedObjects[0].itemID = objectID;
      const before = world.toJSON(), result = pickup(world);
      assert.equal(result.accepted, accepted, `${id}/${flags}/${objectID}`);
      assert.deepEqual(world.toJSON(), before);
      if (accepted) {
        if (objectID === 112) assert.equal(result.gems, 15);
        else { assert.equal(result.inventory.get(2), 200); assert.equal(result.remainderObject.count, 3); }
      }
    }
  }
});

test("pickup finds cardinal detours but cannot cross sealed walls or cut diagonal corners", () => {
  const world = fresh(); world.tileAt(3, 2).fg = 2;
  assert.equal(access(world).accepted, true, "walk around the wall");
  for (const [x,y] of [[3,2],[5,2],[4,1],[4,3]]) world.tileAt(x,y).fg = 2;
  assert.equal(access(world).reason, "pickup-path-blocked");
  assert.equal(access(world, { sessionX: 128, sessionY: 64 }).accepted, true, "already inside the open destination");
  world.tileAt(4,1).fg = 0;
  assert.equal(access(world).accepted, true, "opening one side restores reachability");
});

test("platforms and one-way blocks have separate route and destination semantics", () => {
  for (const type of [2,7,5]) {
    const block = [...lookup.byID.values()].find(i => i.collisionType === type);
    const world = fresh(block.id);
    assert.equal(access(world).accepted, type === 5, `destination collision ${type}`);
    world.tileAt(4,2).fg = 0;
    for (const [x,y] of [[3,2],[5,2],[4,1],[4,3]]) world.tileAt(x,y).fg = block.id;
    assert.equal(access(world).accepted, true, `route crosses collision ${type}`);
  }
});

test("gateway destinations and paths honor owner, listed, public, and covering-area access", () => {
  for (const role of ["owner","listed","public","private"]) {
    const world = fresh(224); lock(world, role);
    assert.equal(access(world).accepted, role !== "private");
    world.tileAt(4,2).flags = 0x80;
    assert.equal(access(world).accepted, true, "public gateway");
    world.tileAt(4,2).flags = 0;
    applyBasicTileAction(world.tileAt(20,0), item(202), { world });
    Object.assign(world.tileAt(20,0).extra, { ownerUserID: 2, accessIDs: [] });
    world.tileAt(4,2).parent = 20;
    assert.equal(access(world).accepted, false, "private area takes precedence");
    world.tileAt(20,0).extra.accessIDs = [1];
    assert.equal(access(world).accepted, true);
  }
  const world = fresh(); lock(world,"private");
  for (const [x,y] of [[3,2],[5,2],[4,1],[4,3]]) world.tileAt(x,y).fg = 224;
  assert.equal(access(world).reason, "pickup-path-blocked");
  world.tileAt(3,2).flags = 0x80;
  assert.equal(access(world).accepted, true);
});

test("Display Box and Transmatter Field require direct access even in a public world", () => {
  for (const id of [1422,2488]) for (const role of ["owner","listed","public","private","unlocked"]) {
    const world = fresh(id); if (role !== "unlocked") lock(world,role);
    const expected = ["owner","listed","unlocked"].includes(role);
    assert.equal(pickup(world).accepted, expected, `${id}/${role}`);
    world.droppedObjects[0].itemID = 112;
    assert.equal(pickup(world).accepted, expected);
  }
});

test("object centers, authoritative avatar position and strict world geometry cannot be forged", () => {
  const world = fresh(2);
  world.droppedObjects[0].x = 120;
  assert.equal(access(world).accepted, false, "center is in solid tile 4");
  world.droppedObjects[0].x = 119.9;
  assert.equal(access(world).accepted, true, "center is in open tile 3");
  world.droppedObjects[0].x = -8; world.droppedObjects[0].y = -8;
  assert.equal(access(world, { sessionX: 0, sessionY: 0 }).accepted, true);
  assert.equal(access(world, { playerUserID: 0 }).reason, "invalid-pickup-geometry");
  const objectOnly = { width: 40, height: 24, droppedObjects: fresh().droppedObjects, lastDroppedObjectUID: 1 };
  assert.equal(pickup(objectOnly).reason, "invalid-pickup-geometry");
  assert.equal(validateWorldObjectAccess({ ...objectOnly, width: 201, tileAt: () => ({ fg: 0 }) }, objectOnly.droppedObjects[0], { itemLookup: lookup, sessionX: 64, sessionY: 64 }).reason, "invalid-pickup-geometry");
});

test("large gateway searches scan the world lock once and refresh access for each request", () => {
  const world = LocalWorld.create("GATEWAYLOAD", 200, 100, { itemLookup: lookup });
  for (const tile of world.tiles) Object.assign(tile, { fg: 224, bg: 0, flags: 0, parent: 0 });
  world.tileAt(4,2).fg = 0;
  world.droppedObjects = [{ uid: 1, itemID: 2, count: 5, x: 128, y: 64, flags: 0 }];
  for (const [x,y] of [[3,2],[5,2],[4,1],[4,3]]) world.tileAt(x,y).fg = 2;
  let scans = 0;
  world.tiles.findIndex = function(predicate) { scans++; return Array.prototype.findIndex.call(this, predicate); };
  assert.equal(access(world).reason, "pickup-path-blocked");
  assert.equal(scans, 1);
  world.tileAt(3,2).fg = 224;
  assert.equal(access(world).accepted, true);
  Object.assign(world.tileAt(30,0), { fg: 242, extra: { ownerUserID: 2, accessIDs: [] } });
  assert.equal(access(world).accepted, false);
  world.tileAt(30,0).extra.accessIDs = [1];
  assert.equal(access(world).accepted, true);
});
