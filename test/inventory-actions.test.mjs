import assert from "node:assert/strict";
import test from "node:test";
import {
  buildLocalInventoryDropDialog,
  buildLocalInventoryTrashDialog,
  buildLocalInventoryTrashConfirmationDialog,
  buildLocalItemInfoDialog,
  parseInventoryActionItemID,
  parseLocalInventoryAmount,
  stageLocalInventoryDrop,
  stageLocalInventoryTrash,
} from "../src/inventory-actions.mjs";
import {
  droppedObjectPickupToken,
  stageDroppedObjectPickup,
} from "../src/dropped-objects.mjs";
import { creditCreativeStack } from "../src/sandbox-protocol.mjs";

const dirt = Object.freeze({
  id: 2,
  name: "Dirt",
  description: "It's dirt. How exciting!",
  type: 0,
  material: 0,
  rarity: 1,
  growTime: 0,
  maxAmount: 200,
});

test("parses only bounded exact inventory action IDs and amounts", () => {
  assert.equal(parseInventoryActionItemID("2"), 2);
  assert.equal(parseInventoryActionItemID("65535||"), 65_535);
  for (const value of ["", "-1", "65536", "2x", " 2", 2, null]) {
    assert.equal(parseInventoryActionItemID(value), null);
  }
  assert.equal(parseLocalInventoryAmount("1", 200), 1);
  assert.equal(parseLocalInventoryAmount("200|", 200), 200);
  for (const value of ["0", "201", "1x", "-1", "", 1]) {
    assert.equal(parseLocalInventoryAmount(value, 200), null);
  }
  assert.equal(parseLocalInventoryAmount("1", 0), null);
});

test("builds readable local Info from canonical catalogue fields", () => {
  const dialog = buildLocalItemInfoDialog(dirt, 200);
  assert.match(dialog, /add_label_with_icon\|big\|`wDirt``\|left\|2\|/);
  assert.match(dialog, /It's dirt\. How exciting!/);
  assert.match(dialog, /Backpack: 200 - Item ID: 2/);
  assert.match(dialog, /Type: 0 - Material: 0 - Rarity: 1/);
  assert.match(dialog, /end_dialog\|local_inventory_info\|Close\|\|/);

  const sanitized = buildLocalItemInfoDialog(
    { ...dirt, name: "Pipe|Name\nBad", description: "a|b\nc" },
    1,
  );
  assert.doesNotMatch(sanitized, /Pipe\|Name|a\|b/);
  assert.equal(buildLocalItemInfoDialog(dirt, 0), null);
});

test("builds bounded local Drop and Trash confirmation dialogs", () => {
  const drop = buildLocalInventoryDropDialog(dirt, 200);
  assert.match(drop, /Drop items beside your player/);
  assert.match(drop, /Use the \/drop command/);
  assert.match(drop, /add_text_input\|inventory_amount\|Amount\|1\|3\|/);
  assert.match(drop, /inventory_drop_confirm/);
  assert.match(drop, /end_dialog\|local_inventory_drop\|Cancel\|\|/);

  const trash = buildLocalInventoryTrashDialog(dirt, 200);
  assert.match(trash, /currently have 200/);
  assert.match(trash, /add_text_input\|inventory_amount\|Amount\|200\|3\|/);
  assert.match(trash, /inventory_trash_confirm/);
  assert.match(trash, /end_dialog\|local_inventory_trash\|Cancel\|\|/);
});

test("untradeable inventory items cannot drop and require an explicit trash warning", () => {
  const token = { ...dirt, id: 1486, name: "Growtoken", flags: 0x8014 };
  const inventory = new Map([[1486, 20]]);
  const world = { width: 40, height: 24, lastDroppedObjectUID: 0, droppedObjects: [] };
  assert.equal(stageLocalInventoryDrop(world, inventory, token, 1, { x: 96, y: 96 }).reason, "untradeable-item");
  assert.equal(inventory.get(1486), 20);
  assert.deepEqual(world.droppedObjects, []);
  const warning = buildLocalInventoryTrashConfirmationDialog(token, 7);
  assert.match(warning, /permanently trash 7 Growtoken/);
  assert.match(warning, /inventory_trash_final_confirm/);
  assert.doesNotMatch(warning, /add_text_input/);
  assert.equal(buildLocalInventoryTrashConfirmationDialog(dirt, 7), null);
});

test("fish weight cannot be partially dropped or trashed", () => {
  const fish = { ...dirt, id: 3000, name: "Goldfish", type: 64 };
  const inventory = new Map([[3000, 37]]);
  const world = { width: 40, height: 24, lastDroppedObjectUID: 0, droppedObjects: [] };
  assert.equal(stageLocalInventoryDrop(world, inventory, fish, 36, { x: 96, y: 96 }).reason, "whole-fish-required");
  assert.equal(stageLocalInventoryTrash(inventory, 3000, 36, { item: fish }).reason, "whole-fish-required");
  assert.equal(stageLocalInventoryTrash(inventory, 3000, 37, { item: fish }).inventory.has(3000), false);
  const dropped = stageLocalInventoryDrop(world, inventory, fish, 37, { x: 96, y: 96 });
  assert.equal(dropped.inventory.has(3000), false);
  assert.equal(dropped.object.count, 37);
  assert.equal(inventory.get(3000), 37);
  assert.deepEqual(world.droppedObjects, []);
  assert.match(buildLocalInventoryDropDialog(fish, 37), /Amount\|37\|2\|/);
  assert.match(buildLocalItemInfoDialog(fish, 37), /Backpack: 1 fish - Weight: 37 lb/);
});

test("stages partial and complete Trash removals without early mutation", () => {
  const inventory = new Map([[2, 200], [18, 1], [156, 1]]);
  const partial = stageLocalInventoryTrash(inventory, 2, 20);
  assert.equal(partial.accepted, true);
  assert.equal(partial.remaining, 180);
  assert.equal(partial.inventory.get(2), 180);
  assert.equal(inventory.get(2), 200);

  const complete = stageLocalInventoryTrash(inventory, 2, 200);
  assert.equal(complete.inventory.has(2), false);
  assert.equal(inventory.get(2), 200);

  for (const rejected of [
    stageLocalInventoryTrash(inventory, 18, 1),
    stageLocalInventoryTrash(inventory, 156, 1, {
      protectedItemIDs: new Set([156]),
    }),
    stageLocalInventoryTrash(inventory, 2, 201),
    stageLocalInventoryTrash(inventory, 999, 1),
  ]) {
    assert.equal(rejected.accepted, false);
    assert.equal(rejected.changed, false);
  }
  assert.deepEqual([...inventory], [[2, 200], [18, 1], [156, 1]]);
});

test("native Drop conserves a maxed stack and its complete object remains collectible", () => {
  const world = {
    width: 40,
    height: 24,
    lastDroppedObjectUID: 7,
    droppedObjects: [],
  };
  const inventory = new Map([[2, 200], [18, 1], [32, 1]]);
  const dropped = stageLocalInventoryDrop(
    world,
    inventory,
    dirt,
    37,
    { x: 160, y: 96 },
  );
  assert.equal(dropped.accepted, true);
  assert.equal(dropped.inventory.get(2), 163);
  assert.equal(dropped.object.count, 37);
  assert.equal(inventory.get(2), 200, "the authoritative stack is not consumed early");
  assert.deepEqual(world.droppedObjects, [], "the authoritative world is not changed early");
  assert.equal(
    dropped.inventory.get(2) + dropped.droppedObjects[0].count,
    200,
    "the staged backpack and world after-images conserve the complete stack",
  );

  const pickupWorld = {
    ...world,
    lastDroppedObjectUID: dropped.lastDroppedObjectUID,
    droppedObjects: dropped.droppedObjects,
  };
  const pickup = stageDroppedObjectPickup(
    pickupWorld,
    dropped.inventory,
    {
      type: 11,
      info: dropped.object.uid,
      xPos: dropped.object.x,
      yPos: dropped.object.y,
      xPunch: droppedObjectPickupToken(dropped.object.x, dropped.object.y),
    },
    {
      itemLookup: { byID: new Map([[2, dirt]]) },
      creditStack: creditCreativeStack,
      sessionX: dropped.object.x,
      sessionY: dropped.object.y,
    },
  );
  assert.equal(pickup.accepted, true);
  assert.equal(pickup.inventory.get(2), 200);
  assert.deepEqual(pickup.droppedObjects, []);
});

test("rejected native Drop leaves both authoritative inputs untouched", () => {
  const world = {
    width: 40,
    height: 24,
    lastDroppedObjectUID: 9,
    droppedObjects: [
      { uid: 9, itemID: 2, count: 3, x: 64, y: 64, flags: 0 },
    ],
  };
  const inventory = new Map([[2, 200], [18, 1], [32, 1]]);
  const beforeWorld = structuredClone(world);
  const beforeInventory = [...inventory];

  for (const rejected of [
    stageLocalInventoryDrop(world, inventory, dirt, 201, { x: 96, y: 96 }),
    stageLocalInventoryDrop(world, inventory, dirt, 1, { x: -9, y: 96 }),
    stageLocalInventoryDrop(
      world,
      inventory,
      dirt,
      1,
      { x: 96, y: 96 },
      { protectedItemIDs: new Set([2, 18, 32]) },
    ),
    stageLocalInventoryDrop(
      world,
      inventory,
      { id: 18, name: "Fist" },
      1,
      { x: 96, y: 96 },
    ),
    stageLocalInventoryDrop(
      world,
      inventory,
      { id: 32, name: "Wrench" },
      1,
      { x: 96, y: 96 },
    ),
  ]) {
    assert.equal(rejected.accepted, false);
    assert.equal(rejected.changed, false);
  }
  assert.deepEqual(world, beforeWorld);
  assert.deepEqual([...inventory], beforeInventory);
});
