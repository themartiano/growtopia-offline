import assert from "node:assert/strict";
import test from "node:test";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { MAIN_DOOR_ITEM_ID } from "../src/tile-extra.mjs";
import {
  applyInteractiveDialogReturn,
  buildBulletinDialog,
  buildDisplayBlockDialog,
  buildDoorDialog,
  buildSignDialog,
  buildMannequinDialog,
  buildWorldLockDialog,
  buildXenoniteDialog,
  doorActivationFailureMessage,
  findDoorArrival,
  parseDoorDestination,
  resolveDoorActivation,
} from "../src/interactive-tiles.mjs";

function placeDoor(world, x, y, extra = {}) {
  Object.assign(world.tileAt(x, y), { fg: 12, extra: { flags: 0, ...extra } });
}

function removeGeneratedMainDoor(world) {
  const spawn = world.defaultSpawn();
  Object.assign(world.tileAt(spawn.x, spawn.y), {
    fg: 0,
    bg: 0,
    parent: 0,
    flags: 0,
  });
  delete world.tileAt(spawn.x, spawn.y).extra;
}

test("fresh worlds arrive at one canonical Main Door whose activation exits", () => {
  const world = LocalWorld.create("ARRIVAL", 10, 10);
  const spawn = world.defaultSpawn();
  assert.deepEqual(spawn, { x: 2, y: 4 });
  assert.equal(
    world.tiles.filter((tile) => tile.fg === MAIN_DOOR_ITEM_ID).length,
    1,
  );
  assert.deepEqual(findDoorArrival(world), {
    x: 2,
    y: 4,
    source: "main-door",
  });
  assert.deepEqual(resolveDoorActivation(world, 2, 4, () => null), {
    kind: "exit",
  });
});

test("builds injection-safe Door and World Lock dialogs", () => {
  const world = LocalWorld.create("LAB", 10, 10);
  placeDoor(world, 2, 3, { label: "A|B\né", destination: "LAB:ENTRY", id: "HOME" });
  const doorDialog = buildDoorDialog(world.tileAt(2, 3), 2, 3, "Door");
  assert.match(doorDialog, /embed_data\|tilex\|2(?:\n|$)/);
  assert.match(doorDialog, /add_text_input\|door_name\|Label\|A B \?\|100\|/);
  assert.doesNotMatch(doorDialog, /A\|B/);

  Object.assign(world.tileAt(4, 5), { fg: 242, extra: { ownerUserID: 1 } });
  assert.match(
    buildWorldLockDialog(world.tileAt(4, 5), 4, 5),
    /checkbox_public\|Allow anyone to build or break\|0\|/,
  );
});

test("revalidates Door dialog coordinates and persists normalized fields", () => {
  const world = LocalWorld.create("LAB", 10, 10);
  placeDoor(world, 2, 3);
  const applied = applyInteractiveDialogReturn(world, {
    dialog_name: "door_edit",
    tilex: "2|",
    tiley: "3|",
    door_name: "Lab Door",
    door_target: ":entry",
    door_id: "home",
    checkbox_locked: "0",
  });
  assert.equal(applied.accepted, true);
  assert.deepEqual(world.tileAt(2, 3).extra, {
    label: "Lab Door",
    destination: ":ENTRY",
    id: "HOME",
    flags: 8,
  });

  assert.equal(
    applyInteractiveDialogReturn(world, {
      dialog_name: "door_edit",
      tilex: "2|embed_data|tilex|9",
      tiley: "3|",
    }).reason,
    "door-gone",
  );

  world.tileAt(2, 3).fg = 0;
  assert.equal(
    applyInteractiveDialogReturn(world, {
      dialog_name: "door_edit",
      tilex: "2",
      tiley: "3",
      door_target: "LAB",
      door_id: "X",
      checkbox_locked: "1",
    }).reason,
    "door-gone",
  );
});

test("rejects duplicate Door IDs and injected destination fields", () => {
  const world = LocalWorld.create("LAB", 10, 10);
  placeDoor(world, 1, 1, { id: "ENTRY" });
  placeDoor(world, 2, 2);
  const fields = {
    dialog_name: "door_edit",
    tilex: "2",
    tiley: "2",
    door_name: "Door",
    door_target: "LAB",
    door_id: "ENTRY",
    checkbox_locked: "1",
  };
  assert.equal(applyInteractiveDialogReturn(world, fields).reason, "duplicate-door-id");
  assert.equal(
    applyInteractiveDialogReturn(world, {
      ...fields,
      door_id: "OTHER",
      door_target: "LAB|embed_data|tilex|9",
    }).reason,
    "invalid-door-fields",
  );
});

test("updates World Lock public state without changing its owner metadata", () => {
  const world = LocalWorld.create("LAB", 10, 10);
  Object.assign(world.tileAt(3, 4), {
    fg: 242,
    flags: 0,
    extra: { ownerUserID: 1, accessIDs: [] },
  });
  const result = applyInteractiveDialogReturn(world, {
    dialog_name: "lock_edit",
    tilex: "3",
    tiley: "4",
    checkbox_public: "1",
  });
  assert.equal(result.accepted, true);
  assert.equal(world.tileAt(3, 4).flags, 0x80);
  assert.equal(world.tileAt(3, 4).extra.ownerUserID, 1);
});

test("edits Sign text and clears Display Blocks through revalidated dialogs", () => {
  const world = LocalWorld.create("LAB", 10, 10);
  Object.assign(world.tileAt(2, 2), { fg: 20, extra: { text: "A|B" } });
  const signDialog = buildSignDialog(world.tileAt(2, 2), 2, 2, "Sign");
  assert.match(signDialog, /add_text_input\|sign_text\|Text\|A B\|128\|/);
  assert.equal(
    applyInteractiveDialogReturn(world, {
      dialog_name: "sign_edit",
      tilex: "2|",
      tiley: "2|",
      sign_text: "LOCAL|LAB\nONLY",
    }).accepted,
    true,
  );
  assert.deepEqual(world.tileAt(2, 2).extra, { text: "LOCAL LAB ONLY" });

  Object.assign(world.tileAt(3, 3), {
    fg: 2946,
    extra: { displayedItemID: 2 },
  });
  assert.match(
    buildDisplayBlockDialog(world.tileAt(3, 3), 3, 3, "Dirt"),
    /Currently displaying: `wDirt/,
  );
  const cleared = applyInteractiveDialogReturn(world, {
    dialog_name: "displayblock_edit",
    tilex: "3|",
    tiley: "3|",
    buttonClicked: "Pick it up",
  }, { inventory: new Map(), itemLookup: { byID: new Map([[2, { id: 2, type: 0, maxAmount: 200, name: "Dirt", flags: 0 }]]) } });
  assert.equal(cleared.changed, true);
  assert.deepEqual(world.tileAt(3, 3).extra, { displayedItemID: 0 });
});

test("keeps Bulletin posts in local metadata and renders them in its dialog", () => {
  const world = LocalWorld.create("LAB", 10, 10);
  Object.assign(world.tileAt(4, 4), { fg: 658, extra: { posts: [] } });
  const posted = applyInteractiveDialogReturn(world, {
    dialog_name: "bulletin_edit",
    tilex: "4|",
    tiley: "4|",
    bulletin_message: "Remember|the lab\nlocally",
    checkbox_clear: "0",
  });
  assert.equal(posted.accepted, true);
  assert.deepEqual(world.tileAt(4, 4).extra, {
    posts: [
      {
        author: "OfflineScientist",
        message: "Remember the lab locally",
      },
    ],
  });
  assert.match(
    buildBulletinDialog(world.tileAt(4, 4), 4, 4),
    /OfflineScientist:.*Remember the lab locally/,
  );

  assert.equal(
    applyInteractiveDialogReturn(world, {
      dialog_name: "bulletin_edit",
      tilex: "4|",
      tiley: "4|",
      checkbox_clear: "1",
    }).changed,
    true,
  );
  assert.deepEqual(world.tileAt(4, 4).extra, { posts: [] });
});

test("edits empty Mannequin labels and exposes safe dressing controls", () => {
  const world = LocalWorld.create("LAB", 10, 10);
  Object.assign(world.tileAt(5, 5), { fg: 1420, extra: {} });
  assert.match(
    buildMannequinDialog(world.tileAt(5, 5), 5, 5),
    /Use a clothing item on this Mannequin/,
  );
  const result = applyInteractiveDialogReturn(world, {
    dialog_name: "mannequin_edit",
    tilex: "5|",
    tiley: "5|",
    mannequin_label: "LAB|MODEL\nONE",
  });
  assert.equal(result.accepted, true);
  assert.deepEqual(world.tileAt(5, 5).extra, {
    label: "LAB MODEL ONE",
    flags: 0,
    hairColor: 0xffff_ffff,
    clothing: Array(9).fill(0),
  });
});

test("edits Xenonite force/block policy with force taking precedence", () => {
  const world = LocalWorld.create("LAB", 10, 10);
  Object.assign(world.tileAt(5, 4), {
    fg: 2072,
    extra: { flags: 0, flags2: 0x100 },
  });
  assert.match(
    buildXenoniteDialog(world.tileAt(5, 4), 5, 4),
    /checkbox_force_dbl\|Force Double Jump\|0\|/,
  );
  const result = applyInteractiveDialogReturn(world, {
    dialog_name: "xenonite_edit",
    buttonClicked: "Update",
    tilex: "5|",
    tiley: "4|",
    checkbox_force_dbl: "1",
    checkbox_block_dbl: "1",
    checkbox_force_hig: "0",
    checkbox_block_hig: "0",
    checkbox_force_pun: "0",
    checkbox_block_pun: "1",
    checkbox_force_spd: "0",
    checkbox_block_spd: "0",
    checkbox_force_asb: "0",
    checkbox_block_asb: "0",
    checkbox_force_lng: "1",
    checkbox_block_lng: "0",
    checkbox_force_lngb: "0",
    checkbox_block_lngb: "1",
    checkbox_block_pwr: "1",
  });
  assert.equal(result.accepted, true);
  assert.deepEqual(world.tileAt(5, 4).extra, {
    flags: 0x21,
    flags2: 0x154,
  });
});

test("resolves same-world, cross-world, main-door, and fallback arrivals", () => {
  const lab = LocalWorld.create("LAB", 10, 10);
  const other = LocalWorld.create("OTHER", 10, 10);
  placeDoor(lab, 0, 0);
  assert.deepEqual(resolveDoorActivation(lab, 0, 0, () => null), {
    kind: "ignored",
    reason: "empty-destination",
  });
  placeDoor(lab, 1, 1, { destination: ":ENTRY" });
  placeDoor(lab, 7, 6, { id: "ENTRY" });
  assert.deepEqual(parseDoorDestination(":entry", "LAB"), {
    worldName: "LAB",
    targetID: "ENTRY",
    exitsWorld: false,
  });
  assert.deepEqual(findDoorArrival(lab, "ENTRY"), { x: 7, y: 6, source: "id" });
  assert.deepEqual(resolveDoorActivation(lab, 1, 1, () => null), {
    kind: "teleport",
    world: lab,
    worldName: "LAB",
    sameWorld: true,
    targetID: "ENTRY",
    x: 7,
    y: 6,
    source: "id",
  });

  lab.tileAt(1, 1).extra.destination = "OTHER:ARRIVE";
  placeDoor(other, 4, 5, { id: "ARRIVE" });
  assert.equal(resolveDoorActivation(lab, 1, 1, () => other).world, other);

  other.tileAt(4, 5).fg = 0;
  removeGeneratedMainDoor(other);
  Object.assign(other.tileAt(6, 7), { fg: 6, extra: { destination: "EXIT" } });
  assert.deepEqual(findDoorArrival(other, "MISSING"), {
    x: 6,
    y: 7,
    source: "main-door",
  });
  other.tileAt(6, 7).fg = 0;
  assert.deepEqual(findDoorArrival(other, "MISSING"), {
    x: 2,
    y: 4,
    source: "fallback",
  });
});

test("explains rejected Door activations with bounded local guidance", () => {
  assert.equal(
    doorActivationFailureMessage("empty-destination"),
    "Wrench this Door to set its local destination.",
  );
  assert.match(
    doorActivationFailureMessage("invalid-destination"),
    /WORLD:ID or :ID/u,
  );
  assert.match(
    doorActivationFailureMessage("world-unavailable"),
    /unavailable locally/u,
  );
  assert.match(doorActivationFailureMessage("not-a-door"), /no longer/u);
  assert.match(doorActivationFailureMessage("future-reason"), /could not/u);
});

test("empty portals fall back safely and locked destination IDs are skipped", () => {
  const world = LocalWorld.create("PORTALS", 10, 10);
  removeGeneratedMainDoor(world);
  Object.assign(world.tileAt(1, 1), {
    fg: 544,
    extra: { label: "", destination: "", id: "", flags: 0 },
  });
  Object.assign(world.tileAt(6, 7), {
    fg: 6,
    extra: { label: "", destination: "EXIT", id: "", flags: 0 },
  });
  assert.deepEqual(resolveDoorActivation(world, 1, 1, () => null), {
    kind: "teleport",
    world,
    worldName: "PORTALS",
    sameWorld: true,
    targetID: "",
    x: 6,
    y: 7,
    source: "main-door",
  });

  placeDoor(world, 4, 4, { id: "TARGET", flags: 8 });
  assert.deepEqual(findDoorArrival(world, "TARGET"), {
    x: 6,
    y: 7,
    source: "main-door",
  });
});
