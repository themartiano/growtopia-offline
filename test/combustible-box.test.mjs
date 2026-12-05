import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { stageTargetedTileConsumable } from "../src/targeted-consumables.mjs";
import { COMBUSTION_RECIPES } from "../src/combustible-box.mjs";
import { buildDroppedObjectModifyPacket, stageCreativeDroppedObject, MAX_DROPPED_OBJECT_UID, MAX_DROPPED_OBJECTS } from "../src/dropped-objects.mjs";
import { REFERENCE_APP } from "./fixtures.mjs";

const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function fixture() {
  const world = LocalWorld.create("COMBUSTION", 20, 20, { itemLookup: lookup });
  Object.assign(world.tileAt(3, 3), { fg: 3090, bg: 14, flags: 0x2860 });
  return world;
}
function drop(world, id, count, x = 100, y = 100) {
  const result = stageCreativeDroppedObject(world, lookup.byID.get(id), count, { x, y });
  assert.equal(result.accepted, true);
  world.droppedObjects = result.droppedObjects;
  world.lastDroppedObjectUID = result.lastDroppedObjectUID;
  return result.object;
}
const burn = (world, inventory = new Map([[3062, 1]])) => stageTargetedTileConsumable(world, inventory, lookup.byID.get(3062), 3, 3);

test("all 33 documented combustion recipes transform exact catalogue items and preserve object identity", () => {
  const expected = [
    ["Blade Fragment", "Tempered Steel Fragment"], ["Axe Fragment", "Tempered Axe Fragment"],
    ["Steel Spike", "Tempered Steel Spike"], ["Deep Iron Ore", "Deep Iron Ingot"],
    ["Lazy Cobra", "Roasted Cobra"], ["Star Iron", "Star Iron Ingot"], ["Amber Block", "Amber Resin"],
    ["Magic Ore", "Magic Ingot"], ["Party Tunes", "Tempered Party Tunes"], ["Howling Wolf Emblem", "Charbroiled Wolf Emblem"],
    ["Vampire Cape", "Flaming Cape"], ["Firefighter Jacket - Yellow", "Firefighter Jacket - Red"],
    ["Firefighter Helmet - Yellow", "Firefighter Helmet - Red"], ["Firefighter Pants - Yellow", "Firefighter Pants - Red"],
    ["Pickaxe", "Fire Ax"], ["Pet Slime", "Strawberry Slime"], ["Flame Tee", "Ultra Flame Tee"],
    ["Super Utility Helmet - Yellow", "Super Utility Helmet - Red"], ["Super Utility Shirt - Yellow", "Super Utility Shirt - Red"],
    ["Super Utility Tights - Yellow", "Super Utility Tights - Red"], ["Super Utility Boots - Yellow", "Super Utility Boots - Red"],
    ["Fedora", "Flare Fedora"], ["Highly Combustible Box", "Combusted Box"], ["Aqua Cave Crystal", "Purple Cave Crystal"],
    ["Cow", "Burnt Leather"], ["Surgical Pins", "Limb Connector"], ["Stick Horse", "Flaming Horse Chunk"],
    ["Tiny Horsie", "Flaming Horse Chunk"], ["Tiny Appaloosa", "Flaming Horse Chunk"], ["Irish Sport Horsie", "Flaming Horse Chunk"],
    ["Chocolate Block", "Dark Chocolate Block"], ["Dead Thanksgiving Turkey", "Roasted Turkey"], ["Obsidian", "Dragon Glass"],
  ];
  assert.equal(COMBUSTION_RECIPES.length, 33);
  for (const [index, recipe] of COMBUSTION_RECIPES.entries()) {
    assert.deepEqual([lookup.byID.get(recipe.sourceID).name, lookup.byID.get(recipe.targetID).name], expected[index]);
    const world = fixture();
    const object = drop(world, recipe.sourceID, 200);
    const before = structuredClone(world.toJSON());
    const result = burn(world);
    assert.equal(result.accepted, true);
    assert.deepEqual(result.combustion.changedObjects, [{ ...object, itemID: recipe.targetID, count: 200 / recipe.inputCount }]);
    assert.equal(result.combustion.spawnedObjects.length, 0);
    assert.equal(result.world.lastDroppedObjectUID, 1);
    assert.equal(result.world.tileAt(3, 3).fg, 3128);
    assert.equal(result.world.tileAt(3, 3).flags, 0x3820);
    assert.equal(result.inventory.has(3062), false);
    assert.deepEqual(world.toJSON(), before);
  }
});

test("partial batches keep remainders, incomplete stacks and unknown or neighboring items", () => {
  const world = fixture();
  const obsidian = drop(world, 5042, 47);
  const untouched = [drop(world, 462, 199), drop(world, 2, 200), drop(world, 98, 1, 128, 100), drop(world, 98, 1, 100, 128), drop(world, 5042, 19)];
  const pickaxe = drop(world, 98, 5, 127.5, 127.5);
  const before = structuredClone(world.toJSON());
  const result = burn(world);
  assert.equal(result.accepted, true);
  assert.deepEqual(result.combustion.changedObjects, [{ ...obsidian, itemID: 7702, count: 2 }, { ...pickaxe, itemID: 3070 }]);
  for (const object of untouched) assert.deepEqual(result.world.droppedObjects.find((entry) => entry.uid === object.uid), object);
  assert.deepEqual(result.combustion.spawnedObjects, [{ uid: 8, itemID: 5042, count: 7, x: 112, y: 112, flags: 0 }]);
  assert.deepEqual(world.toJSON(), before);
  assert.equal(burn(result.world, new Map([[3062, 1]])).reason, "already-burning");
});

test("remainder capacity and UID exhaustion reject the complete transformation without spending a lighter", () => {
  for (const exhausted of ["uid", "objects"]) {
    const world = fixture();
    drop(world, 5042, 47);
    if (exhausted === "uid") world.lastDroppedObjectUID = MAX_DROPPED_OBJECT_UID;
    else while (world.droppedObjects.length < MAX_DROPPED_OBJECTS) drop(world, 2, 1, 64, 64);
    const before = structuredClone(world.toJSON());
    const inventory = new Map([[3062, 1]]);
    assert.equal(burn(world, inventory).reason, exhausted === "uid" ? "uid-exhausted" : "object-limit");
    assert.deepEqual(world.toJSON(), before);
    assert.equal(inventory.get(3062), 1);
  }
});

test("combustion modification frames carry existing UID, replacement item, quantity and position", () => {
  const object = { uid: 27, itemID: 7702, count: 2, x: 100.5, y: 101.25, flags: 0 };
  const packet = buildDroppedObjectModifyPacket(object);
  assert.equal(packet.length, 60);
  assert.equal(packet.readUInt32LE(0), 4);
  assert.equal(packet[4], 14);
  assert.equal(packet.readInt32LE(8), -3);
  assert.equal(packet.readInt32LE(12), 27);
  assert.equal(packet.readFloatLE(20), 2);
  assert.equal(packet.readInt32LE(24), 7702);
  assert.equal(packet.readFloatLE(28), 100.5);
  assert.equal(packet.readFloatLE(32), 101.25);
  for (const uid of [0, -1, 1.5, MAX_DROPPED_OBJECT_UID + 1]) assert.throws(() => buildDroppedObjectModifyPacket({ ...object, uid }));
});

test("combustion recovery commits contents, remainder, tile and lighter exactly once", () => {
  for (const phase of ["journal", "world", "player"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-combustion-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup: lookup });
      const world = fixture();
      drop(world, 5042, 47);
      store.saveWorld(world);
      store.saveInventory(new Map([[3062, 1]]));
      const player = store.loadPlayerState();
      const result = burn(world, player.inventory);
      const blocked = `${phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath(world.name) : join(directory, "player.json")}.tmp`;
      mkdirSync(blocked);
      assert.throws(() => store.saveWorldAndPlayerState(result.world, { ...player, inventory: result.inventory }));
      assert.equal(world.tileAt(3, 3).fg, 3090);
      assert.equal(world.droppedObjects[0].itemID, 5042);
      rmSync(blocked, { recursive: true });
      const restored = new LocalSandboxStore(directory, { itemLookup: lookup });
      const completed = phase !== "journal";
      assert.equal(restored.recoverPendingTransaction().recovered, completed);
      const saved = restored.loadWorld(world.name);
      assert.equal(saved.tileAt(3, 3).fg, completed ? 3128 : 3090);
      assert.equal(saved.droppedObjects[0].itemID, completed ? 7702 : 5042);
      assert.equal(saved.droppedObjects[0].count, completed ? 2 : 47);
      assert.equal(saved.lastDroppedObjectUID, completed ? 2 : 1);
      assert.equal(saved.droppedObjects.length, completed ? 2 : 1);
      if (completed) assert.equal(saved.droppedObjects[1].count, 7);
      assert.equal(restored.loadPlayerState().inventory.has(3062), !completed);
      assert.equal(new LocalSandboxStore(directory, { itemLookup: lookup }).recoverPendingTransaction().recovered, false);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});

const EXECUTABLE = `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test("private client modifies objects by UID and owns the throttled spawn/modify sound", { skip: !existsSync(EXECUTABLE) }, () => {
  const binary = readFileSync(EXECUTABLE);
  assert.equal(createHash("sha256").update(binary).digest("hex"), "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4");
  let arm;
  for (let i = 0; i < binary.readUInt32BE(4); i++) {
    const offset = 8 + i * 20;
    if (binary.readUInt32BE(offset) === 0x0100000c) arm = binary.subarray(binary.readUInt32BE(offset + 8), binary.readUInt32BE(offset + 8) + binary.readUInt32BE(offset + 12));
  }
  assert.ok(arm);
  // subtype 14 selects world object handling, then -3 selects modification.
  assert.equal(0x7f8334 + arm.readUInt16LE(0x12b8f8c + 14 * 2) * 4, 0x7f85f4);
  assert.equal(arm.subarray(0xacbb10, 0xacbb1c).toString("hex"), "280440b91f0d003180010054");
  // Payload+8 (outer packet+12) is looked up as the existing object UID.
  assert.equal(arm.subarray(0xacbb48, 0xacbb60).toString("hex"), "680a40b9e80f00b980e20191e13300910872d997c00200b4");
  assert.equal(arm.subarray(0xacbb64, 0xacbb68).toString("hex"), "761640b9");
  assert.equal(arm.subarray(0xacbb80, 0xacbb84).toString("hex"), "b6320079");
  // Count is float-to-int at payload+16; coordinates at +24; flags at +1.
  assert.equal(arm.subarray(0xacbb90, 0xacbbb4).toString("hex"), "601240bd0800381ea86a0039a142009162620091e00314aa43feff9768064039a86e0039");
  // The native (-1 or -3) branch owns object_spawn2.wav; do not double-play it.
  assert.equal(arm.subarray(0x7f9f0c, 0x7f9f1c).toString("hex"), "880640b908011f321f05003161030054");
  const sound = "audio/object_spawn2.wav";
  assert.equal(arm.subarray(0x1359c18, 0x1359c18 + sound.length + 1).toString("ascii"), `${sound}\0`);
  assert.equal(arm.subarray(0x7f9f7c, 0x7f9f80).toString("hex"), "08580211");
});
