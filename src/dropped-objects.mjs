import { validateWorldObjectAccess } from "./object-pickup-access.mjs";
import { creditGems, GEM_ITEM_ID } from "./gems.mjs";

export const MAX_DROPPED_OBJECTS = 4_096;
export const MAX_DROPPED_OBJECT_UID = 0x7fff_fffe;
export const DROPPED_OBJECT_RECORD_SIZE = 16;
export const DROPPED_OBJECT_FOOTER_BASE_SIZE = 36;
// Object coordinates are sprite origins, eight pixels before their centers.
// Native edge drops can have a negative origin while their center is in-world.
export const MIN_DROPPED_OBJECT_COORDINATE = -8;
// GTopia WorldObjectManager.h: OBJECT_FLAG_NO_STACK = 1 << 2.
// DIRTY (1 << 1) is an internal update marker, not persistent gameplay state.
export const DROPPED_OBJECT_NO_STACK = 4;
export function validDroppedObjectFlags(flags) {
  return flags === 0 || flags === DROPPED_OBJECT_NO_STACK;
}
export const TRANSIENT_DROPPED_ITEM_IDS = new Set([1_626, 5_996]);

const ITEM_CHANGE_OBJECT_PACKET_TYPE = 14;
const ITEM_ACTIVATE_OBJECT_REQUEST_PACKET_TYPE = 11;
const TANK_PACKET_SIZE = 60;
const WORLD_TRAILING_STATE_SIZE = 16;
const GUILD_LOCK_ITEM_ID = 5_814;

function exactObjectKeys(value, expected) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length &&
    actual.every((key, index) => key === wanted[index]);
}

function squaredDistance(x1, y1, x2, y2) {
  const dx = x1 - x2;
  const dy = y1 - y2;
  return dx * dx + dy * dy;
}

function validWorldDimensions(width, height) {
  return Number.isInteger(width) &&
    Number.isInteger(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= 200 &&
    height <= 100;
}

export function isSafeDroppedObjectItem(item) {
  return Boolean(
    item &&
    Number.isInteger(item.id) &&
    item.id >= 1 &&
    item.id <= 0xffff &&
    item.id !== GUILD_LOCK_ITEM_ID &&
    !TRANSIENT_DROPPED_ITEM_IDS.has(item.id) &&
    (item.id === 18 || item.id === 32 ||
      (Number.isInteger(item.maxAmount) && item.maxAmount > 0)),
  );
}

export function maximumDroppedObjectCount(item) {
  if (!isSafeDroppedObjectItem(item)) return 0;
  if (item.id === 18 || item.id === 32) return 1;
  return Math.max(1, Math.min(200, item.maxAmount, 0xff));
}

function validateObjectRecord(
  value,
  previousUID,
  { itemLookup, width, height },
) {
  if (
    !exactObjectKeys(value, ["uid", "itemID", "count", "x", "y", "flags"]) ||
    !Number.isInteger(value.uid) ||
    value.uid <= previousUID ||
    value.uid > MAX_DROPPED_OBJECT_UID ||
    !Number.isInteger(value.itemID) ||
    !Number.isInteger(value.count) ||
    !Number.isFinite(value.x) ||
    !Number.isFinite(value.y) ||
    value.x < MIN_DROPPED_OBJECT_COORDINATE ||
    value.y < MIN_DROPPED_OBJECT_COORDINATE ||
    value.x >= width * 32 ||
    value.y >= height * 32 ||
    !validDroppedObjectFlags(value.flags)
  ) {
    throw new Error("Invalid local dropped-object record");
  }
  const item = itemLookup?.byID instanceof Map
    ? itemLookup.byID.get(value.itemID)
    : null;
  const maximum = maximumDroppedObjectCount(item);
  if (item?.id !== value.itemID || maximum === 0 || value.count < 1 || value.count > maximum) {
    throw new Error("Invalid local dropped-object item or count");
  }
  const x = Math.fround(value.x);
  const y = Math.fround(value.y);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x < MIN_DROPPED_OBJECT_COORDINATE ||
    y < MIN_DROPPED_OBJECT_COORDINATE ||
    x >= width * 32 ||
    y >= height * 32
  ) {
    throw new Error("Invalid local dropped-object coordinates");
  }
  return {
    uid: value.uid,
    itemID: value.itemID,
    count: value.count,
    x,
    y,
    flags: value.flags,
  };
}

/** Validate and normalize the persistent object-list after-image. */
export function normalizeDroppedObjectState(
  value = {},
  { itemLookup = null, width, height } = {},
) {
  if (!validWorldDimensions(width, height)) {
    throw new Error("Invalid local world dimensions for dropped objects");
  }
  const source = value && typeof value === "object" ? value : {};
  if (
    !Number.isInteger(source.lastDroppedObjectUID) ||
    source.lastDroppedObjectUID < 0 ||
    source.lastDroppedObjectUID > MAX_DROPPED_OBJECT_UID ||
    !Array.isArray(source.droppedObjects) ||
    source.droppedObjects.length > MAX_DROPPED_OBJECTS
  ) {
    throw new Error("Invalid local dropped-object state");
  }
  const droppedObjects = [];
  let previousUID = 0;
  for (const value of source.droppedObjects) {
    const object = validateObjectRecord(value, previousUID, {
      itemLookup,
      width,
      height,
    });
    droppedObjects.push(object);
    previousUID = object.uid;
  }
  if (source.lastDroppedObjectUID < previousUID) {
    throw new Error("Dropped-object UID counter is behind the object list");
  }
  return {
    lastDroppedObjectUID: source.lastDroppedObjectUID,
    droppedObjects,
  };
}

/** Build the exact v27 network footer: 12 reserved bytes, counters, records, 16 trailing bytes. */
export function serializeDroppedObjectFooter(
  droppedObjects,
  lastDroppedObjectUID,
) {
  if (
    !Array.isArray(droppedObjects) ||
    droppedObjects.length > MAX_DROPPED_OBJECTS ||
    !Number.isInteger(lastDroppedObjectUID) ||
    lastDroppedObjectUID < 0 ||
    lastDroppedObjectUID > MAX_DROPPED_OBJECT_UID
  ) {
    throw new Error("Invalid dropped-object footer state");
  }
  const footer = Buffer.alloc(
    DROPPED_OBJECT_FOOTER_BASE_SIZE +
      droppedObjects.length * DROPPED_OBJECT_RECORD_SIZE,
  );
  footer.writeUInt32LE(droppedObjects.length, 12);
  footer.writeUInt32LE(lastDroppedObjectUID, 16);
  let offset = 20;
  let previousUID = 0;
  for (const object of droppedObjects) {
    if (
      !object ||
      !Number.isInteger(object.itemID) ||
      object.itemID < 1 ||
      object.itemID > 0xffff ||
      !Number.isInteger(object.count) ||
      object.count < 1 ||
      object.count > 0xff ||
      !Number.isFinite(object.x) ||
      !Number.isFinite(object.y) ||
      !validDroppedObjectFlags(object.flags) ||
      !Number.isInteger(object.uid) ||
      object.uid <= previousUID ||
      object.uid > lastDroppedObjectUID
    ) {
      throw new Error("Invalid dropped-object footer record");
    }
    footer.writeUInt16LE(object.itemID, offset);
    footer.writeFloatLE(object.x, offset + 2);
    footer.writeFloatLE(object.y, offset + 6);
    footer.writeUInt8(object.count, offset + 10);
    footer.writeUInt8(object.flags, offset + 11);
    footer.writeUInt32LE(object.uid, offset + 12);
    previousUID = object.uid;
    offset += DROPPED_OBJECT_RECORD_SIZE;
  }
  if (offset + WORLD_TRAILING_STATE_SIZE !== footer.length) {
    throw new Error("Dropped-object footer length mismatch");
  }
  return footer;
}

/** Return an immutable after-image for one creative `/drop` spawn. */
export function stageCreativeDroppedObject(
  world,
  item,
  count,
  { x, y, flags = 0 } = {},
) {
  if (
    !world ||
    !validWorldDimensions(world.width, world.height) ||
    !Array.isArray(world.droppedObjects) ||
    !Number.isInteger(world.lastDroppedObjectUID)
  ) {
    return { accepted: false, changed: false, reason: "invalid-world" };
  }
  if (!validDroppedObjectFlags(flags)) {
    return { accepted: false, changed: false, reason: "invalid-flags" };
  }
  const maximum = maximumDroppedObjectCount(item);
  if (!Number.isInteger(count) || count < 1 || count > maximum) {
    return { accepted: false, changed: false, reason: "invalid-count", maximum };
  }
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x < MIN_DROPPED_OBJECT_COORDINATE ||
    y < MIN_DROPPED_OBJECT_COORDINATE ||
    x >= world.width * 32 ||
    y >= world.height * 32
  ) {
    return { accepted: false, changed: false, reason: "invalid-position" };
  }
  const normalizedX = Math.fround(x);
  const normalizedY = Math.fround(y);
  if (
    !Number.isFinite(normalizedX) ||
    !Number.isFinite(normalizedY) ||
    normalizedX < MIN_DROPPED_OBJECT_COORDINATE ||
    normalizedY < MIN_DROPPED_OBJECT_COORDINATE ||
    normalizedX >= world.width * 32 ||
    normalizedY >= world.height * 32
  ) {
    return { accepted: false, changed: false, reason: "invalid-position" };
  }
  if (world.droppedObjects.length >= MAX_DROPPED_OBJECTS) {
    return { accepted: false, changed: false, reason: "object-limit" };
  }
  if (
    world.lastDroppedObjectUID < 0 ||
    world.lastDroppedObjectUID >= MAX_DROPPED_OBJECT_UID
  ) {
    return { accepted: false, changed: false, reason: "uid-exhausted" };
  }
  const object = Object.freeze({
    uid: world.lastDroppedObjectUID + 1,
    itemID: item.id,
    count,
    x: normalizedX,
    y: normalizedY,
    flags,
  });
  return {
    accepted: true,
    changed: true,
    reason: "object-staged",
    object,
    lastDroppedObjectUID: object.uid,
    droppedObjects: [...world.droppedObjects, object],
  };
}

export function droppedObjectPickupToken(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return (Math.trunc(x) + Math.trunc(y) + 4) | 0;
}

/** Match the exact zero-filled 60-byte request constructed by v5.55. */
export function isExactDroppedObjectPickupPacket(packet) {
  // ENet/growtopia.js exposes the v5.55 client frame with one transport NUL
  // after the 60-byte Tank payload. Accept that observed representation only
  // when the extra byte is exactly zero; all field validation remains over
  // the native 60-byte frame.
  const frame = Buffer.isBuffer(packet) && packet.length === TANK_PACKET_SIZE + 1
    && packet[TANK_PACKET_SIZE] === 0
    ? packet.subarray(0, TANK_PACKET_SIZE)
    : packet;
  if (
    !Buffer.isBuffer(frame) ||
    frame.length !== TANK_PACKET_SIZE ||
    frame.readUInt32LE(0) !== 4 ||
    frame.readUInt8(4) !== ITEM_ACTIVATE_OBJECT_REQUEST_PACKET_TYPE ||
    !frame.subarray(5, 24).equals(Buffer.alloc(19)) ||
    !frame.subarray(36, 48).equals(Buffer.alloc(12)) ||
    !frame.subarray(52, 60).equals(Buffer.alloc(8))
  ) {
    return false;
  }
  const uid = frame.readInt32LE(24);
  const x = frame.readFloatLE(28);
  const y = frame.readFloatLE(32);
  return uid > 0 &&
    uid <= MAX_DROPPED_OBJECT_UID &&
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    frame.readInt32LE(48) === droppedObjectPickupToken(x, y);
}

/** Resolve a subtype-11 request against authoritative movement and object state. */
export function validateDroppedObjectPickup(
  world,
  request,
  {
    sessionX,
    sessionY,
    maximumPositionDrift = 96,
    maximumPickupDistance = 96,
  } = {},
) {
  if (
    request?.type !== ITEM_ACTIVATE_OBJECT_REQUEST_PACKET_TYPE ||
    !Number.isInteger(request.info) ||
    request.info <= 0 ||
    !Number.isFinite(request.xPos) ||
    !Number.isFinite(request.yPos) ||
    !Number.isInteger(request.xPunch) ||
    !Number.isFinite(sessionX) ||
    !Number.isFinite(sessionY) ||
    !Number.isFinite(maximumPositionDrift) ||
    maximumPositionDrift < 0 ||
    !Number.isFinite(maximumPickupDistance) ||
    maximumPickupDistance < 0 ||
    !Array.isArray(world?.droppedObjects) ||
    !validWorldDimensions(world?.width, world?.height)
  ) {
    return { accepted: false, reason: "invalid-request" };
  }
  if (
    request.xPos < 0 ||
    request.yPos < 0 ||
    request.xPos >= world.width * 32 ||
    request.yPos >= world.height * 32
  ) {
    return { accepted: false, reason: "request-out-of-world" };
  }
  if (droppedObjectPickupToken(request.xPos, request.yPos) !== request.xPunch) {
    return { accepted: false, reason: "pickup-token-mismatch" };
  }
  if (
    squaredDistance(request.xPos, request.yPos, sessionX, sessionY) >
      maximumPositionDrift * maximumPositionDrift
  ) {
    return { accepted: false, reason: "stale-position" };
  }
  const index = world.droppedObjects.findIndex(
    (object) => object?.uid === request.info,
  );
  if (index < 0) return { accepted: false, reason: "object-missing" };
  const object = world.droppedObjects[index];
  if (
    squaredDistance(request.xPos, request.yPos, object.x, object.y) >
      maximumPickupDistance * maximumPickupDistance ||
    squaredDistance(sessionX, sessionY, object.x, object.y) >
      maximumPickupDistance * maximumPickupDistance
  ) {
    return { accepted: false, reason: "object-too-far" };
  }
  return { accepted: true, reason: "pickup-authorized", index, object };
}

/**
 * Build a pickup after-image without mutating either authoritative input.
 * Ordinary stacks fill available backpack space. Partial pickup consumes the
 * old UID and creates a centered remainder with a fresh UID (GTopia's
 * ObjectActivateRequest), so a replay cannot collect the remainder again.
 */
export function stageDroppedObjectPickup(
  world,
  inventory,
  request,
  {
    itemLookup,
    creditStack,
    gems = 0,
    playerUserID = 1,
    requireWorldGeometry = false,
    adventure = null,
    sessionX,
    sessionY,
    maximumPositionDrift = 96,
    maximumPickupDistance = 96,
  } = {},
) {
  if (!(inventory instanceof Map) || typeof creditStack !== "function") {
    return { accepted: false, changed: false, reason: "invalid-inventory" };
  }
  const authorized = validateDroppedObjectPickup(world, request, {
    sessionX,
    sessionY,
    maximumPositionDrift,
    maximumPickupDistance,
  });
  if (!authorized.accepted) {
    return { ...authorized, changed: false };
  }
  // Object-only transaction models may omit geometry. The live server always
  // requires it, and any supplied tile geometry is checked automatically.
  if (requireWorldGeometry || typeof world.tileAt === "function" || Array.isArray(world.tiles)) {
    const access = validateWorldObjectAccess(world, authorized.object, {
      itemLookup, sessionX, sessionY, playerUserID, adventure,
    });
    if (!access.accepted) return { ...access, changed: false, object: authorized.object };
  }
  const item = itemLookup?.byID instanceof Map
    ? itemLookup.byID.get(authorized.object.itemID)
    : null;
  if (!isSafeDroppedObjectItem(item) ||
    !Number.isInteger(authorized.object.count) || authorized.object.count < 1 ||
    authorized.object.count > maximumDroppedObjectCount(item)) {
    return {
      accepted: false,
      changed: false,
      reason: "object-item-rejected",
      object: authorized.object,
    };
  }
  const stagedInventory = new Map(inventory);
  const isGem = item.id === GEM_ITEM_ID;
  let collected = authorized.object.count;
  const held = inventory.get(item.id) ?? 0;
  const maximum = maximumDroppedObjectCount(item);
  if (!isGem && item.type !== 64 && Number.isInteger(held) && held >= 0 && held < maximum) {
    collected = Math.min(collected, maximum - held);
  }
  const credit = isGem
    ? creditGems(gems, authorized.object.count)
    : creditStack(stagedInventory, item, collected);
  if (!credit?.accepted || credit.changed !== true) {
    return {
      accepted: false,
      changed: false,
      reason: credit?.reason ?? "inventory-rejected",
      object: authorized.object,
      credit,
    };
  }
  const remaining = authorized.object.count - collected;
  let objects = {
    droppedObjects: world.droppedObjects.filter((_object, index) => index !== authorized.index),
    lastDroppedObjectUID: world.lastDroppedObjectUID,
  };
  let remainderObject = null;
  if (remaining > 0) {
    const remainder = stageCreativeDroppedObject({ ...world, ...objects }, item, remaining, {
      x: Math.floor((authorized.object.x + 8) / 32) * 32 + 8,
      y: Math.floor((authorized.object.y + 8) / 32) * 32 + 8,
    });
    if (!remainder.accepted) return { ...remainder, object: authorized.object };
    objects = remainder;
    remainderObject = remainder.object;
  }
  return {
    accepted: true,
    changed: true,
    reason: "pickup-staged",
    object: authorized.object,
    collected,
    remainderObject,
    inventory: stagedInventory,
    ...(isGem ? { gems: credit.balance } : {}),
    droppedObjects: objects.droppedObjects,
    lastDroppedObjectUID: objects.lastDroppedObjectUID,
    credit,
  };
}

/** Place a creative object 64 pixels beside the player and inside the map. */
export function creativeDroppedObjectPosition(world, playerX, playerY) {
  if (
    !validWorldDimensions(world?.width, world?.height) ||
    !Number.isFinite(playerX) ||
    !Number.isFinite(playerY)
  ) {
    return null;
  }
  const maximumX = world.width * 32 - 1;
  const maximumY = world.height * 32 - 1;
  const clampedX = Math.max(0, Math.min(maximumX, playerX));
  const x = clampedX + 64 <= maximumX
    ? clampedX + 64
    : Math.max(0, clampedX - 64);
  return {
    x: Math.fround(x),
    y: Math.fround(Math.max(0, Math.min(maximumY, playerY))),
  };
}

function baseItemChangeObjectPacket() {
  const packet = Buffer.alloc(TANK_PACKET_SIZE);
  packet.writeUInt32LE(4, 0);
  packet.writeUInt8(ITEM_CHANGE_OBJECT_PACKET_TYPE, 4);
  return packet;
}

export function buildDroppedObjectSpawnPacket(object) {
  if (
    !object ||
    !Number.isInteger(object.itemID) ||
    object.itemID < 1 ||
    object.itemID > 0xffff ||
    !Number.isInteger(object.count) ||
    object.count < 1 ||
    object.count > 0xff ||
    !Number.isFinite(object.x) ||
    !Number.isFinite(object.y) ||
    !validDroppedObjectFlags(object.flags)
  ) {
    throw new Error("Invalid dropped-object spawn packet");
  }
  const packet = baseItemChangeObjectPacket();
  packet.writeUInt8(object.flags, 5);
  packet.writeInt32LE(-1, 8);
  packet.writeFloatLE(object.count, 20);
  packet.writeInt32LE(object.itemID, 24);
  packet.writeFloatLE(object.x, 28);
  packet.writeFloatLE(object.y, 32);
  return packet;
}

// Native v5.55 0x100acbb14 selects netID -3, then 0x100acbb48
// looks up the existing UID at packet+12. Object ID/count/position/flags
// are updated in place. The client owns object_spawn2.wav feedback.
export function buildDroppedObjectModifyPacket(object) {
  if (!Number.isInteger(object?.uid) || object.uid < 1 || object.uid > MAX_DROPPED_OBJECT_UID) throw new Error("Invalid dropped-object modify UID");
  const packet = buildDroppedObjectSpawnPacket(object);
  packet.writeInt32LE(-3, 8);
  packet.writeInt32LE(object.uid, 12);
  return packet;
}

export function buildDroppedObjectDeletePacket(uid) {
  if (!Number.isInteger(uid) || uid < 1 || uid > MAX_DROPPED_OBJECT_UID) {
    throw new Error("Invalid dropped-object delete UID");
  }
  const packet = baseItemChangeObjectPacket();
  packet.writeInt32LE(uid, 24);
  return packet;
}

// Collector-aware subtype-14 removal used by the reference pickup handler.
// Ordinary deletion (merging, cleanup) must keep the collector field unset.
export function buildDroppedObjectCollectedPacket(uid, collectorNetID = 1) {
  if (!Number.isInteger(collectorNetID) || collectorNetID < 1 || collectorNetID > 0x7fff_ffff) {
    throw new Error("Invalid object collector NetID");
  }
  const packet = buildDroppedObjectDeletePacket(uid);
  packet.writeInt32LE(collectorNetID, 8);
  packet.writeInt32LE(-1, 12);
  return packet;
}
