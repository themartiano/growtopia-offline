import assert from "node:assert/strict";
import test from "node:test";
import { TankPacket } from "growtopia.js";

import {
  buildDroppedObjectCollectedPacket,
  buildDroppedObjectDeletePacket,
  buildDroppedObjectSpawnPacket,
  creativeDroppedObjectPosition,
  DROPPED_OBJECT_FOOTER_BASE_SIZE,
  DROPPED_OBJECT_RECORD_SIZE,
  droppedObjectPickupToken,
  isExactDroppedObjectPickupPacket,
  isSafeDroppedObjectItem,
  MAX_DROPPED_OBJECTS,
  normalizeDroppedObjectState,
  serializeDroppedObjectFooter,
  stageCreativeDroppedObject,
  stageDroppedObjectPickup,
  validateDroppedObjectPickup,
} from "../src/dropped-objects.mjs";
import { creditCreativeStack } from "../src/sandbox-protocol.mjs";

const dirt = Object.freeze({ id: 2, name: "Dirt", maxAmount: 200 });
const door = Object.freeze({ id: 12, name: "Door", maxAmount: 200 });
const fist = Object.freeze({ id: 18, name: "Fist", maxAmount: 0 });
const carriedFlag = Object.freeze({
  id: 1_626,
  name: "Carried Game Flag",
  maxAmount: 1,
});
const guildLock = Object.freeze({ id: 5_814, name: "Guild Lock", maxAmount: 1 });
const itemLookup = {
  byID: new Map(
    [dirt, door, fist, carriedFlag, guildLock].map((item) => [item.id, item]),
  ),
};

function emptyWorld() {
  return {
    width: 40,
    height: 24,
    lastDroppedObjectUID: 0,
    droppedObjects: [],
  };
}

test("validates a strictly ordered, client-safe persistent object list", () => {
  const result = normalizeDroppedObjectState(
    {
      lastDroppedObjectUID: 7,
      droppedObjects: [
        { uid: 3, itemID: 2, count: 200, x: 64.25, y: 96.5, flags: 0 },
        { uid: 7, itemID: 12, count: 1, x: 128, y: 160, flags: 0 },
      ],
    },
    { itemLookup, width: 40, height: 24 },
  );
  assert.deepEqual(result, {
    lastDroppedObjectUID: 7,
    droppedObjects: [
      { uid: 3, itemID: 2, count: 200, x: 64.25, y: 96.5, flags: 0 },
      { uid: 7, itemID: 12, count: 1, x: 128, y: 160, flags: 0 },
    ],
  });
});

test("rejects unsafe, duplicate, malformed, and out-of-world object records", () => {
  const base = {
    lastDroppedObjectUID: 2,
    droppedObjects: [
      { uid: 1, itemID: 2, count: 1, x: 64, y: 96, flags: 0 },
      { uid: 2, itemID: 12, count: 1, x: 96, y: 96, flags: 0 },
    ],
  };
  const invalidStates = [
    { ...base, lastDroppedObjectUID: 1 },
    { ...base, droppedObjects: [base.droppedObjects[0], { ...base.droppedObjects[1], uid: 1 }] },
    { ...base, droppedObjects: [{ ...base.droppedObjects[0], itemID: 1_626 }] },
    { ...base, droppedObjects: [{ ...base.droppedObjects[0], itemID: 5_814 }] },
    { ...base, droppedObjects: [{ ...base.droppedObjects[0], count: 201 }] },
    { ...base, droppedObjects: [{ ...base.droppedObjects[0], x: 40 * 32 }] },
    { ...base, droppedObjects: [{ ...base.droppedObjects[0], x: 1_279.99999 }] },
    { ...base, droppedObjects: [{ ...base.droppedObjects[0], y: Number.NaN }] },
    { ...base, droppedObjects: [{ ...base.droppedObjects[0], flags: 1 }] },
    { ...base, droppedObjects: [{ ...base.droppedObjects[0], extra: true }] },
    { ...base, droppedObjects: Array(MAX_DROPPED_OBJECTS + 1).fill(base.droppedObjects[0]) },
  ];
  for (const value of invalidStates) {
    assert.throws(() =>
      normalizeDroppedObjectState(value, {
        itemLookup,
        width: 40,
        height: 24,
      }));
  }
  assert.equal(isSafeDroppedObjectItem(dirt), true);
  assert.equal(isSafeDroppedObjectItem(fist), true);
  assert.equal(isSafeDroppedObjectItem(carriedFlag), false);
  assert.equal(isSafeDroppedObjectItem(guildLock), false);
});

test("serializes exact empty and multi-record v27 object footers", () => {
  const empty = serializeDroppedObjectFooter([], 0);
  assert.equal(empty.length, DROPPED_OBJECT_FOOTER_BASE_SIZE);
  assert.deepEqual(empty, Buffer.alloc(36));

  const records = [
    { uid: 2, itemID: 2, count: 17, x: 64.5, y: 96.25, flags: 0 },
    { uid: 9, itemID: 12, count: 1, x: 128, y: 160, flags: 0 },
  ];
  const footer = serializeDroppedObjectFooter(records, 12);
  assert.equal(
    footer.length,
    DROPPED_OBJECT_FOOTER_BASE_SIZE + 2 * DROPPED_OBJECT_RECORD_SIZE,
  );
  assert.deepEqual(footer.subarray(0, 12), Buffer.alloc(12));
  assert.equal(footer.readUInt32LE(12), 2);
  assert.equal(footer.readUInt32LE(16), 12);
  assert.equal(footer.readUInt16LE(20), 2);
  assert.equal(footer.readFloatLE(22), 64.5);
  assert.equal(footer.readFloatLE(26), 96.25);
  assert.equal(footer.readUInt8(30), 17);
  assert.equal(footer.readUInt8(31), 0);
  assert.equal(footer.readUInt32LE(32), 2);
  assert.equal(footer.readUInt16LE(36), 12);
  assert.equal(footer.readUInt32LE(48), 9);
  assert.deepEqual(footer.subarray(-16), Buffer.alloc(16));
});

test("stages creative objects without mutating the world and advances UIDs", () => {
  const world = emptyWorld();
  const first = stageCreativeDroppedObject(world, dirt, 12, { x: 96, y: 128 });
  assert.equal(first.accepted, true);
  assert.equal(first.object.uid, 1);
  assert.equal(first.object.itemID, 2);
  assert.equal(world.lastDroppedObjectUID, 0);
  assert.deepEqual(world.droppedObjects, []);

  world.lastDroppedObjectUID = first.lastDroppedObjectUID;
  world.droppedObjects = first.droppedObjects;
  const second = stageCreativeDroppedObject(world, door, 1, { x: 160, y: 128 });
  assert.equal(second.object.uid, 2);
  assert.deepEqual(second.droppedObjects.map((object) => object.uid), [1, 2]);

  assert.equal(
    stageCreativeDroppedObject(world, dirt, 201, { x: 64, y: 64 }).reason,
    "invalid-count",
  );
  assert.equal(
    stageCreativeDroppedObject(world, carriedFlag, 1, { x: 64, y: 64 }).reason,
    "invalid-count",
  );
  assert.equal(
    stageCreativeDroppedObject(world, dirt, 1, { x: -9, y: 64 }).reason,
    "invalid-position",
  );
  assert.equal(
    stageCreativeDroppedObject(world, dirt, 1, {
      x: 1_279.99999,
      y: 64,
    }).reason,
    "invalid-position",
  );
});

test("builds exact 60-byte subtype-14 spawn and delete packets", () => {
  const object = { uid: 27, itemID: 12, count: 37, x: 123.5, y: 456.25, flags: 0 };
  const spawn = buildDroppedObjectSpawnPacket(object);
  assert.equal(spawn.length, 60);
  assert.equal(spawn.readUInt32LE(0), 4);
  assert.equal(spawn.readUInt8(4), 14);
  assert.equal(spawn.readUInt8(5), 0);
  assert.equal(spawn.readInt32LE(8), -1);
  assert.equal(spawn.readUInt32LE(16), 0);
  assert.equal(spawn.readFloatLE(20), 37);
  assert.equal(spawn.readInt32LE(24), 12);
  assert.equal(spawn.readFloatLE(28), 123.5);
  assert.equal(spawn.readFloatLE(32), 456.25);
  assert.deepEqual(spawn.subarray(36), Buffer.alloc(24));

  const deletion = buildDroppedObjectDeletePacket(27);
  assert.equal(deletion.length, 60);
  assert.equal(deletion.readUInt32LE(0), 4);
  assert.equal(deletion.readUInt8(4), 14);
  assert.equal(deletion.readInt32LE(8), 0);
  assert.equal(deletion.readInt32LE(24), 27);
});

test("authorizes exact subtype-11 pickup tokens near authoritative movement", () => {
  const world = {
    ...emptyWorld(),
    lastDroppedObjectUID: 4,
    droppedObjects: [
      { uid: 4, itemID: 2, count: 5, x: 132, y: 96, flags: 0 },
    ],
  };
  const request = {
    type: 11,
    info: 4,
    xPos: 128.75,
    yPos: 96.5,
    xPunch: droppedObjectPickupToken(128.75, 96.5),
  };
  const accepted = validateDroppedObjectPickup(world, request, {
    sessionX: 128,
    sessionY: 96,
  });
  assert.equal(accepted.accepted, true);
  assert.equal(accepted.index, 0);
  assert.equal(accepted.object.uid, 4);

  assert.equal(
    validateDroppedObjectPickup(world, { ...request, xPunch: request.xPunch + 1 }, {
      sessionX: 128,
      sessionY: 96,
    }).reason,
    "pickup-token-mismatch",
  );
  assert.equal(
    validateDroppedObjectPickup(world, request, { sessionX: 400, sessionY: 400 }).reason,
    "stale-position",
  );
  assert.equal(
    validateDroppedObjectPickup(
      world,
      {
        ...request,
        xPos: 300,
        yPos: 96,
        xPunch: droppedObjectPickupToken(300, 96),
      },
      { sessionX: 300, sessionY: 96 },
    ).reason,
    "object-too-far",
  );
  assert.equal(
    validateDroppedObjectPickup(world, { ...request, info: 5 }, {
      sessionX: 128,
      sessionY: 96,
    }).reason,
    "object-missing",
  );

  const bridgedWorld = {
    ...emptyWorld(),
    lastDroppedObjectUID: 4,
    droppedObjects: [
      { uid: 4, itemID: 2, count: 5, x: 292, y: 96, flags: 0 },
    ],
  };
  const bridgedRequest = {
    ...request,
    xPos: 196,
    yPos: 96,
    xPunch: droppedObjectPickupToken(196, 96),
  };
  assert.equal(
    validateDroppedObjectPickup(bridgedWorld, bridgedRequest, {
      sessionX: 100,
      sessionY: 96,
    }).reason,
    "object-too-far",
    "two individually valid 96px hops cannot bridge a 192px pickup",
  );
});

test("parses the pinned subtype-11 wire fields and stages a full-stack pickup", () => {
  const packet = Buffer.alloc(60);
  packet.writeUInt32LE(4, 0);
  packet.writeUInt8(11, 4);
  packet.writeInt32LE(4, 24);
  packet.writeFloatLE(128.75, 28);
  packet.writeFloatLE(96.5, 32);
  packet.writeInt32LE(droppedObjectPickupToken(128.75, 96.5), 48);
  assert.equal(isExactDroppedObjectPickupPacket(packet), true);
  assert.equal(
    isExactDroppedObjectPickupPacket(Buffer.concat([packet, Buffer.from([0])])),
    true,
    "the live ENet wrapper appends one zero transport byte",
  );
  assert.equal(
    isExactDroppedObjectPickupPacket(Buffer.concat([packet, Buffer.from([1])])),
    false,
  );
  assert.equal(
    isExactDroppedObjectPickupPacket(Buffer.concat([packet, Buffer.alloc(2)])),
    false,
  );
  const nonzeroReserved = Buffer.from(packet);
  nonzeroReserved.writeUInt8(1, 44);
  assert.equal(isExactDroppedObjectPickupPacket(nonzeroReserved), false);
  const badToken = Buffer.from(packet);
  badToken.writeInt32LE(packet.readInt32LE(48) + 1, 48);
  assert.equal(isExactDroppedObjectPickupPacket(badToken), false);
  const request = TankPacket.fromBuffer(packet).data;
  assert.deepEqual(
    {
      packetType: request.packetType,
      type: request.type,
      info: request.info,
      xPos: request.xPos,
      yPos: request.yPos,
      xPunch: request.xPunch,
    },
    {
      packetType: 4,
      type: 11,
      info: 4,
      xPos: 128.75,
      yPos: 96.5,
      xPunch: 228,
    },
  );

  const world = {
    ...emptyWorld(),
    lastDroppedObjectUID: 4,
    droppedObjects: [
      { uid: 4, itemID: 2, count: 5, x: 132, y: 96, flags: 0 },
    ],
  };
  const inventory = new Map([[2, 190]]);
  const staged = stageDroppedObjectPickup(world, inventory, request, {
    itemLookup,
    creditStack: creditCreativeStack,
    sessionX: 128,
    sessionY: 96,
  });
  assert.equal(staged.accepted, true);
  assert.equal(staged.inventory.get(2), 195);
  assert.deepEqual(staged.droppedObjects, []);
  assert.equal(staged.lastDroppedObjectUID, 4);
  assert.equal(inventory.get(2), 190, "authoritative inventory is not mutated early");
  assert.equal(world.droppedObjects.length, 1, "authoritative world is not mutated early");

  const partial = stageDroppedObjectPickup(
    world,
    new Map([[2, 198]]),
    request,
    {
      itemLookup,
      creditStack: creditCreativeStack,
      sessionX: 128,
      sessionY: 96,
    },
  );
  assert.equal(partial.accepted, true);
  assert.equal(partial.collected, 2);
  assert.equal(partial.inventory.get(2), 200);
  assert.deepEqual(partial.remainderObject, { uid: 5, itemID: 2, count: 3, x: 136, y: 104, flags: 0 });
  assert.deepEqual(partial.droppedObjects, [partial.remainderObject]);
  assert.equal(world.droppedObjects.length, 1);
});

test("partial pickup retires the old UID, preserves the remainder and rejects stale requests", () => {
  const world = { ...emptyWorld(), lastDroppedObjectUID: 8, droppedObjects: [{ uid: 8, itemID: 2, count: 37, x: 91, y: 70, flags: 0 }] };
  const request = { type: 11, info: 8, xPos: 91, yPos: 70, xPunch: droppedObjectPickupToken(91, 70) };
  const options = { itemLookup, creditStack: creditCreativeStack, sessionX: 91, sessionY: 70 };
  const inventory = new Map([[2, 190]]);
  const staged = stageDroppedObjectPickup(world, inventory, request, options);
  assert.equal(staged.collected, 10);
  assert.equal(staged.inventory.get(2), 200);
  assert.deepEqual(staged.remainderObject, { uid: 9, itemID: 2, count: 27, x: 104, y: 72, flags: 0 });
  assert.equal(staged.inventory.get(2) + staged.remainderObject.count, 227);
  const afterWorld = { ...world, droppedObjects: staged.droppedObjects, lastDroppedObjectUID: staged.lastDroppedObjectUID };
  assert.equal(stageDroppedObjectPickup(afterWorld, new Map([[2, 100]]), request, options).accepted, false, "even after freeing space the retired UID cannot be replayed");
  const retry = { type: 11, info: 9, xPos: 104, yPos: 72, xPunch: droppedObjectPickupToken(104, 72) };
  assert.equal(stageDroppedObjectPickup(afterWorld, staged.inventory, retry, options).reason, "stack-full");
  const collected = stageDroppedObjectPickup(afterWorld, new Map([[2, 173]]), retry, options);
  assert.equal(collected.inventory.get(2), 200);
  assert.equal(collected.remainderObject, null);
  assert.deepEqual(collected.droppedObjects, []);
  assert.equal(inventory.get(2), 190);
  assert.equal(world.droppedObjects[0].count, 37);
});

test("partial pickup replaces an object at world capacity but rejects exhausted UID space without mutation", () => {
  const object = { uid: 1, itemID: 2, count: 20, x: 96, y: 70, flags: 0 };
  const world = { ...emptyWorld(), lastDroppedObjectUID: MAX_DROPPED_OBJECTS, droppedObjects: Array.from({ length: MAX_DROPPED_OBJECTS }, (_, index) => ({ ...object, uid: index + 1 })) };
  const inventory = new Map([[2, 195]]);
  const request = { type: 11, info: 1, xPos: 96, yPos: 70, xPunch: droppedObjectPickupToken(96, 70) };
  const options = { itemLookup, creditStack: creditCreativeStack, sessionX: 96, sessionY: 70 };
  const staged = stageDroppedObjectPickup(world, inventory, request, options);
  assert.equal(staged.accepted, true);
  assert.equal(staged.droppedObjects.length, MAX_DROPPED_OBJECTS);
  assert.equal(staged.remainderObject.uid, MAX_DROPPED_OBJECTS + 1);
  assert.equal(staged.remainderObject.count, 15);
  const exhausted = stageDroppedObjectPickup({ ...world, lastDroppedObjectUID: 0x7ffffffe }, inventory, request, options);
  assert.equal(exhausted.reason, "uid-exhausted");
  assert.equal(inventory.get(2), 195);
  assert.equal(world.droppedObjects[0].count, 20);
});

test("collector-aware removal uses the native collector and auxiliary fields without altering ordinary deletion", () => {
  const ordinary = buildDroppedObjectDeletePacket(17);
  const collected = buildDroppedObjectCollectedPacket(17);
  assert.equal(collected.length, 60);
  assert.equal(collected[4], 14);
  assert.equal(collected.readInt32LE(8), 1);
  assert.equal(collected.readInt32LE(12), -1);
  assert.equal(collected.readInt32LE(24), 17);
  assert.equal(ordinary.readInt32LE(8), 0);
  assert.equal(ordinary.readInt32LE(12), 0);
  const reset = Buffer.from(collected);
  reset.writeInt32LE(0, 8);
  reset.writeInt32LE(0, 12);
  assert.deepEqual(reset, ordinary);
  for (const netID of [0, -1, 1.5, 0x80000000]) assert.throws(() => buildDroppedObjectCollectedPacket(17, netID));
});

test("fish pickup preserves individual weight and rejects a second fish of the same species", () => {
  const fish = { id: 3000, name: "Goldfish", type: 64, maxAmount: 200 };
  const otherFish = { ...fish, id: 3026, name: "Catfish" };
  const lookup = { byID: new Map([[fish.id, fish], [otherFish.id, otherFish]]) };
  const world = { ...emptyWorld(), lastDroppedObjectUID: 1, droppedObjects: [{ uid: 1, itemID: fish.id, count: 21, x: 100, y: 70, flags: 0 }] };
  const request = { type: 11, info: 1, xPos: 100, yPos: 70, xPunch: droppedObjectPickupToken(100, 70) };
  const options = { itemLookup: lookup, creditStack: creditCreativeStack, sessionX: 100, sessionY: 70 };
  const before = structuredClone(world);
  for (const weight of [1, 21, 37, 200]) {
    const inventory = new Map([[fish.id, weight]]);
    const rejected = stageDroppedObjectPickup(world, inventory, request, options);
    assert.equal(rejected.accepted, false);
    assert.equal(rejected.reason, "fish-already-held");
    assert.deepEqual([...inventory], [[fish.id, weight]]);
    assert.deepEqual(world, before);
  }
  const picked = stageDroppedObjectPickup(world, new Map([[otherFish.id, 37]]), request, options);
  assert.equal(picked.accepted, true);
  assert.deepEqual([...picked.inventory], [[otherFish.id, 37], [fish.id, 21]]);
  assert.deepEqual(picked.droppedObjects, []);
  assert.equal(picked.lastDroppedObjectUID, 1);
  assert.deepEqual(world, before);
  assert.equal(stageDroppedObjectPickup({ ...world, droppedObjects: [] }, picked.inventory, request, options).accepted, false, "collected UID cannot be replayed");
});

test("fish reward credit rejects addition even below the ordinary stack limit and honors backpack capacity", () => {
  const fish = { id: 3000, type: 64, maxAmount: 200 };
  const inventory = new Map([[3000, 37], [2, 200]]);
  assert.equal(creditCreativeStack(inventory, fish, 21).reason, "fish-already-held");
  assert.equal(creditCreativeStack(inventory, { ...fish, id: 3026 }, 21, { maximumEntries: 2 }).reason, "inventory-full");
  assert.deepEqual([...inventory], [[3000, 37], [2, 200]]);
  inventory.delete(3000);
  assert.equal(creditCreativeStack(inventory, fish, 21, { maximumEntries: 2 }).credited, 21);
  assert.equal(inventory.get(3000), 21);
});

test("chooses a finite in-world creative drop position on either map edge", () => {
  assert.deepEqual(creativeDroppedObjectPosition(emptyWorld(), 64, 96), {
    x: 128,
    y: 96,
  });
  assert.deepEqual(creativeDroppedObjectPosition(emptyWorld(), 1_279, 900), {
    x: 1_215,
    y: 767,
  });
  assert.equal(creativeDroppedObjectPosition(emptyWorld(), Number.NaN, 0), null);
});

test("non-stacking flags survive normalization and both native object encodings", () => {
  const staged = stageCreativeDroppedObject(emptyWorld(), dirt, 20, { x: 100, y: 70, flags: 4 });
  assert.equal(staged.accepted, true);
  const normalized = normalizeDroppedObjectState(JSON.parse(JSON.stringify(staged)), { itemLookup, width: 40, height: 24 });
  assert.equal(normalized.droppedObjects[0].flags, 4);
  assert.equal(serializeDroppedObjectFooter(normalized.droppedObjects, normalized.lastDroppedObjectUID)[31], 4);
  assert.equal(buildDroppedObjectSpawnPacket(normalized.droppedObjects[0])[5], 4);
  for (const flags of [1, 2, 3, 5, 255, -1, 256, 4.5, "4", null]) {
    assert.equal(stageCreativeDroppedObject(emptyWorld(), dirt, 20, { x: 100, y: 70, flags }).reason, "invalid-flags");
    const object = { ...staged.object, flags };
    assert.throws(() => normalizeDroppedObjectState({ ...normalized, droppedObjects: [object] }, { itemLookup, width: 40, height: 24 }));
    assert.throws(() => serializeDroppedObjectFooter([object], 1));
    assert.throws(() => buildDroppedObjectSpawnPacket(object));
  }
});
