import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { droppedObjectPickupToken, stageDroppedObjectPickup } from "../src/dropped-objects.mjs";
import { creditCreativeStack } from "../src/sandbox-protocol.mjs";
import { REFERENCE_APP } from "./fixtures.mjs";

const itemLookup = { byID: new Map([[2, { id: 2, name: "Dirt", maxAmount: 200 }]]) };

test("partial pickup survives actual journal/world/player write failures without losing or duplicating its remainder", async (t) => {
  for (const phase of ["journal", "world", "player"]) await t.test(phase, () => {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-partial-pickup-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup });
      const world = store.loadWorld("PARTIAL");
      world.lastDroppedObjectUID = 7;
      world.droppedObjects = [{ uid: 7, itemID: 2, count: 37, x: 91, y: 70, flags: 0 }];
      store.saveWorld(world);
      const inventory = new Map([[2, 190]]);
      store.savePlayerState(inventory, {}, {}, null, {}, 123);
      const staged = stageDroppedObjectPickup(world, inventory, { type: 11, info: 7, xPos: 91, yPos: 70, xPunch: droppedObjectPickupToken(91, 70) }, { itemLookup, creditStack: creditCreativeStack, sessionX: 91, sessionY: 70 });
      assert.equal(staged.collected, 10);
      const after = LocalWorld.fromJSON(world.toJSON(), { itemLookup });
      after.droppedObjects = staged.droppedObjects;
      after.lastDroppedObjectUID = staged.lastDroppedObjectUID;
      const blocked = `${phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath("PARTIAL") : join(directory, "player.json")}.tmp`;
      mkdirSync(blocked);
      assert.throws(() => store.saveWorldAndPlayerState(after, { inventory: staged.inventory }));
      assert.equal(world.droppedObjects[0].count, 37);
      assert.equal(inventory.get(2), 190);
      rmSync(blocked, { recursive: true });
      const restored = new LocalSandboxStore(directory, { itemLookup });
      assert.equal(restored.recoverPendingTransaction().recovered, phase !== "journal");
      const restoredWorld = restored.loadWorld("PARTIAL");
      const player = restored.loadPlayerState();
      assert.equal(player.gems, 123);
      assert.equal(player.inventory.get(2), phase === "journal" ? 190 : 200);
      assert.equal(restoredWorld.droppedObjects.length, 1);
      assert.equal(restoredWorld.droppedObjects[0].uid, phase === "journal" ? 7 : 8);
      assert.equal(restoredWorld.lastDroppedObjectUID, phase === "journal" ? 7 : 8);
      assert.equal(player.inventory.get(2) + restoredWorld.droppedObjects[0].count, 227);
      assert.equal(restored.recoverPendingTransaction().recovered, false);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
});

const EXECUTABLE = `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test("pinned native collector handling credits local item/gem contents before authoritative reconciliation", { skip: !existsSync(EXECUTABLE) }, () => {
  const binary = readFileSync(EXECUTABLE);
  assert.equal(createHash("sha256").update(binary).digest("hex"), "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4");
  let arm;
  for (let index = 0; index < binary.readUInt32BE(4); index += 1) {
    const offset = 8 + index * 20;
    if (binary.readUInt32BE(offset) === 0x0100000c) arm = binary.subarray(binary.readUInt32BE(offset + 8), binary.readUInt32BE(offset + 8) + binary.readUInt32BE(offset + 12));
  }
  assert.ok(arm);
  for (const [offset, instruction] of [
    [0x7f9800, 0xb9400689], // Collector NetID at packet-relative +4 (wire +8).
    [0x7f981c, 0x39402aa2], // Read original object's count for collection feedback.
    [0x7f9854, 0x39402aaa], // Read gem object value.
    [0x7f9860, 0xb902a12b], // Store locally incremented gem balance.
    [0x7fa4ac, 0x39402aa2], // Read object count for local inventory credit.
    [0x7fa4b8, 0x940a116c], // Call inventory credit at 0x100a7ea68.
  ]) assert.equal(arm.readUInt32LE(offset), instruction, offset.toString(16));
});
