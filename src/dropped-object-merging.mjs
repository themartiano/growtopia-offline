import {
  MAX_DROPPED_OBJECT_UID,
  DROPPED_OBJECT_NO_STACK,
  maximumDroppedObjectCount,
  stageCreativeDroppedObject,
} from "./dropped-objects.mjs";

// GTopia caaddd843efc5e8b295979a7dd3eb5eb9f005202 World::DropObjectOnTile:
// compact same-item objects whose sprite centers fall in the destination tile.
// Keep surviving IDs/positions; only an unabsorbed remainder allocates a new ID.
export function stageMergedDroppedObject(world, item, count, position) {
  if (!Array.isArray(world?.droppedObjects) || !Number.isInteger(world.lastDroppedObjectUID) ||
      world.lastDroppedObjectUID < 0 || world.lastDroppedObjectUID > MAX_DROPPED_OBJECT_UID) {
    return { accepted: false, changed: false, reason: "invalid-world" };
  }
  // Validate count/coordinates without requiring a free object slot or UID:
  // a complete merge does not allocate either resource.
  const validated = stageCreativeDroppedObject({ ...world, droppedObjects: [], lastDroppedObjectUID: 0 }, item, count, position);
  if (!validated.accepted) return validated;
  const tileX = Math.floor((position.x + 8) / 32);
  const tileY = Math.floor((position.y + 8) / 32);
  // PETFISH counts represent one fish's weight. Keep each catch separate,
  // consistent with the one-per-species pickup rule in GTOSLatest case 11.
  const candidates = item.type === 64 || validated.object.flags === DROPPED_OBJECT_NO_STACK ? [] : world.droppedObjects.filter((object) =>
    object.itemID === item.id && !(object.flags & DROPPED_OBJECT_NO_STACK) &&
    Math.floor((object.x + 8) / 32) === tileX && Math.floor((object.y + 8) / 32) === tileY);
  if (candidates.length === 0) {
    const spawn = stageCreativeDroppedObject(world, item, count, position);
    return spawn.accepted ? { ...spawn, modifiedObjects: [], removedObjects: [] } : spawn;
  }
  const maximum = maximumDroppedObjectCount(item);
  if (candidates.some((object) => !Number.isInteger(object.count) || object.count < 1 || object.count > maximum)) {
    return { accepted: false, changed: false, reason: "invalid-count", maximum };
  }
  const pending = { ...validated.object, uid: 0 };
  const merged = [...candidates.map((object) => ({ ...object })), pending];
  let base = null;
  for (const object of merged) {
    if (!base || base.count >= maximum) {
      base = object;
      continue;
    }
    const transfer = Math.min(maximum - base.count, object.count);
    base.count += transfer;
    object.count -= transfer;
    if (base.count >= maximum) base = object;
  }
  const updates = new Map(merged.filter(({ uid }) => uid !== 0).map((object) => [object.uid, object]));
  const removedObjects = candidates.filter((object) => updates.get(object.uid).count === 0);
  const modifiedObjects = candidates.flatMap((object) => {
    const updated = updates.get(object.uid);
    return updated.count > 0 && updated.count !== object.count ? [updated] : [];
  });
  const droppedObjects = world.droppedObjects.flatMap((object) => {
    const updated = updates.get(object.uid);
    return !updated ? [object] : updated.count > 0 ? [updated] : [];
  });
  let result = { object: null, droppedObjects, lastDroppedObjectUID: world.lastDroppedObjectUID };
  if (pending.count > 0) {
    // The reference centers overflow in the tile, even if no units fit in
    // existing full stacks. This differs from a first drop's scatter.
    const spawn = stageCreativeDroppedObject({ ...world, droppedObjects }, item, pending.count, {
      x: tileX * 32 + 8, y: tileY * 32 + 8,
    });
    if (!spawn.accepted) return spawn;
    result = spawn;
  }
  return { ...result, accepted: true, changed: true, reason: "objects-merged", modifiedObjects, removedObjects };
}

// Summarize a fully staged transaction, excluding intermediate object updates.
export function droppedObjectChanges(before, after) {
  const oldByID = new Map(before.map(object => [object.uid, object]));
  const newByID = new Map(after.map(object => [object.uid, object]));
  return {
    objects: after.filter(object => !oldByID.has(object.uid)),
    removedObjects: before.filter(object => !newByID.has(object.uid)),
    modifiedObjects: after.filter(object => {
      const old = oldByID.get(object.uid);
      return old && ["itemID", "count", "x", "y", "flags"].some(key => old[key] !== object[key]);
    }),
  };
}
