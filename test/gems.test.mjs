import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { TankPacket } from "growtopia.js";
import { decodeVariantList } from "../src/variant-list.mjs";
import { creditGems, encodeGemBalanceVariant, MAX_GEM_BALANCE } from "../src/gems.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { droppedObjectPickupToken, stageCreativeDroppedObject, stageDroppedObjectPickup } from "../src/dropped-objects.mjs";
import { creditCreativeStack } from "../src/sandbox-protocol.mjs";
import { REFERENCE_APP } from "./fixtures.mjs";

const gems = { id: 112, name: "Gems", type: 4, maxAmount: 200 };
const itemLookup = { byID: new Map([[112, gems]]) };

function fixture(store) {
  const world = store.loadWorld("GEMS");
  const drop = stageCreativeDroppedObject(world, gems, 50, { x: 64, y: 64 });
  world.droppedObjects = drop.droppedObjects;
  world.lastDroppedObjectUID = drop.lastDroppedObjectUID;
  store.saveWorld(world);
  return world;
}

function pickup(world, balance, inventory = new Map([[2, 200]])) {
  return stageDroppedObjectPickup(world, inventory, {
    type: 11, info: 1, xPos: 64, yPos: 64, xPunch: droppedObjectPickupToken(64, 64),
  }, { itemLookup, gems: balance, creditStack: creditCreativeStack, sessionX: 64, sessionY: 64 });
}

test("gem balance uses exact 64-bit and signed int Variants and rejects overflow instead of wrapping", () => {
  const data = encodeGemBalanceVariant(1234);
  assert.equal(data.toString("hex"), "050002080000004f6e536574427578010ad2040000000000000209000000000309000000000404000000000000000000000000");
  const packet = TankPacket.from({ type: 1, netID: -1, state: 8, data: () => data }).parse();
  assert.deepEqual(decodeVariantList(packet).map(({ type, value }) => [type, value]), [[2, "OnSetBux"], [10, 1234], [9, 0], [9, 0], [4, [0, 0, 0]]]);
  assert.equal(creditGems(MAX_GEM_BALANCE - 1, 1).balance, MAX_GEM_BALANCE);
  assert.equal(creditGems(MAX_GEM_BALANCE, 1).reason, "gem-balance-full");
  for (const value of [-1, 1.5, NaN, Infinity, "1", MAX_GEM_BALANCE + 1]) {
    assert.throws(() => encodeGemBalanceVariant(value));
    assert.equal(creditGems(value, 1).accepted, false);
  }
});

test("gem collection bypasses backpack capacity, preserves inventory, and rejects replay or balance overflow", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-gems-pickup-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup });
    const world = fixture(store);
    const inventory = new Map(Array.from({ length: 255 }, (_, i) => [200 + i, 200]));
    const rejected = pickup(world, MAX_GEM_BALANCE - 49, inventory);
    assert.equal(rejected.reason, "gem-balance-full");
    assert.equal(world.droppedObjects.length, 1);
    for (const count of [0, 201, 1.5, NaN]) {
      const malformed = { ...world, droppedObjects: [{ ...world.droppedObjects[0], count }] };
      assert.equal(pickup(malformed, 7, inventory).reason, "object-item-rejected");
    }
    const staged = pickup(world, 7, inventory);
    assert.equal(staged.gems, 57);
    assert.deepEqual(staged.inventory, inventory);
    assert.equal(staged.inventory.has(112), false);
    assert.equal(world.droppedObjects.length, 1);
    const after = LocalWorld.fromJSON(world.toJSON(), { itemLookup });
    after.droppedObjects = staged.droppedObjects;
    store.saveWorldAndPlayerState(after, { inventory: staged.inventory, gems: staged.gems });
    assert.equal(pickup(after, staged.gems, staged.inventory).reason, "object-missing");
    assert.equal(new LocalSandboxStore(directory, { itemLookup }).loadPlayerState().gems, 57);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("gem pickup recovers once after actual journal, world, and player write failures", async (t) => {
  for (const phase of ["journal", "world", "player"]) await t.test(phase, () => {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-gems-crash-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup });
      const world = fixture(store);
      store.savePlayerState(new Map([[2, 1]]), {}, {}, null, {}, 7);
      const staged = pickup(world, 7, new Map([[2, 1]]));
      const after = LocalWorld.fromJSON(world.toJSON(), { itemLookup });
      after.droppedObjects = staged.droppedObjects;
      const blocked = `${phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath("GEMS") : join(directory, "player.json")}.tmp`;
      mkdirSync(blocked);
      assert.throws(() => store.saveWorldAndPlayerState(after, { inventory: staged.inventory, gems: staged.gems }));
      assert.equal(world.droppedObjects.length, 1);
      rmSync(blocked, { recursive: true });
      const restored = new LocalSandboxStore(directory, { itemLookup });
      const recovery = restored.recoverPendingTransaction();
      assert.equal(recovery.recovered, phase !== "journal");
      assert.equal(restored.loadPlayerState().gems, phase === "journal" ? 7 : 57);
      assert.equal(restored.loadWorld("GEMS").droppedObjects.length, phase === "journal" ? 1 : 0);
      assert.equal(restored.recoverPendingTransaction().recovered, false);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
});

test("schema-4 migration preserves profile, defaults gems to zero, and later ordinary saves retain balance", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-gems-migration-"));
  try {
    const store = new LocalSandboxStore(directory);
    store.savePlayerState(new Map([[2, 5]]), {}, {}, null, { displayName: "Gem Keeper" }, 321);
    const path = join(directory, "player.json");
    const legacy = JSON.parse(readFileSync(path));
    legacy.schema = 4;
    delete legacy.gems;
    delete legacy.firesExtinguished;
    writeFileSync(path, JSON.stringify(legacy));
    const migrated = store.loadPlayerState();
    assert.equal(migrated.gems, 0);
    assert.equal(migrated.profile.displayName, "Gem Keeper");
    assert.deepEqual(JSON.parse(readFileSync(`${path}.pre-schema5.json`)), legacy);
    store.savePlayerState(migrated.inventory, migrated.clothing, migrated.controls, migrated.respawn, migrated.profile, 321);
    store.saveInventory(new Map([[2, 9]]));
    store.saveWorldAndPlayerState(store.loadWorld("PRESERVE"), { ...store.loadPlayerState(), inventory: new Map([[2, 8]]) });
    const saved = store.loadPlayerState();
    assert.equal(saved.gems, 321);
    assert.equal(saved.inventory.get(2), 8);
    for (const invalid of [undefined, -1, 1.5, MAX_GEM_BALANCE + 1, "20"]) {
      const malformed = { ...JSON.parse(readFileSync(path)), gems: invalid };
      writeFileSync(path, JSON.stringify(malformed));
      assert.throws(() => store.loadPlayerState(), /gem balance/u);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

const EXECUTABLE = `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test("private client pins OnSetBux balance storage and signed-int default initializer", { skip: !existsSync(EXECUTABLE) }, () => {
  const binary = readFileSync(EXECUTABLE);
  assert.equal(createHash("sha256").update(binary).digest("hex"), "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4");
  let arm;
  for (let index = 0; index < binary.readUInt32BE(4); index += 1) {
    const offset = 8 + index * 20;
    if (binary.readUInt32BE(offset) === 0x0100000c) arm = binary.subarray(binary.readUInt32BE(offset + 8), binary.readUInt32BE(offset + 8) + binary.readUInt32BE(offset + 12));
  }
  assert.ok(arm);
  assert.equal(arm.subarray(0x134c8b3, 0x134c8bc).toString("ascii"), "OnSetBux\0");
  assert.equal(arm.subarray(0x7ee9e4, 0x7ee9ec).toString("hex"), "280000f008610191");
  assert.equal(arm.subarray(0x7f5078, 0x7f509c).toString("hex"), "280040b988000035e00314aa01008052a8c30d94e00314aa088c44b809805cb869a202b9");
  assert.equal(arm.subarray(0xb65f28, 0xb65f34).toString("hex"), "29018052090000b9011000b9");
  assert.equal(arm.subarray(0xb65de4, 0xb65dec).toString("hex"), "89008052090000b9");
  // Third int is loaded into w23, then selects TRASH versus RECYCLE.
  assert.equal(arm.subarray(0x7f50c0, 0x7f50cc).toString("hex"), "f50314aaa88e4db8b7825cb8");
  assert.equal(arm.subarray(0x7f51a0, 0x7f51b4).toString("hex"), "68824b391f050071a1000054215b00b021200e91");
});

test("private client gem pickup creates a flight effect and the modern HUD directly credits its count", { skip: !existsSync(EXECUTABLE) }, () => {
  const binary=readFileSync(EXECUTABLE);
  assert.equal(createHash("sha256").update(binary).digest("hex"),"f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4");
  let arm;
  for(let i=0;i<binary.readUInt32BE(4);i++) {
    const offset=8+i*20;
    if(binary.readUInt32BE(offset)===0x0100000c) arm=binary.subarray(binary.readUInt32BE(offset+8),binary.readUInt32BE(offset+8)+binary.readUInt32BE(offset+12));
  }
  for(const [offset,word] of [
    [0x7f982c,0x94025444], // Create native item/gem flight before credit.
    [0x7f98cc,0x97ebb27e], // Emit local OnGemsCountChange signal.
    [0x40fe44,0x140cc3b2], // Modern HUD callback forwards the amount.
    [0x740d20,0xb9403008], // Load current UI gem count.
    [0x740d24,0x0b010108], // Add the complete collected amount.
    [0x740d28,0xb9003008], // Store it directly (no count-up timer here).
    [0x740d58,0x941c3761], // Invalidate PlayerInfo for rendering.
  ]) assert.equal(arm.readUInt32LE(offset),word,offset.toString(16));
  // Validate the named original cue without loading an audio engine or playing it.
  const cue=readFileSync(`${REFERENCE_APP}/Contents/Resources/audio/gem_pickup.wav`);
  assert.equal(cue.toString("ascii",0,4),"RIFF");
  assert.equal(cue.toString("ascii",8,12),"WAVE");
});

test("an in-flight schema-4 journal upgrades the profile and world with a zero initial balance", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-gems-legacy-journal-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup });
    const world = fixture(store);
    store.savePlayerState(new Map([[2, 8]]), {}, {}, null, { displayName: "Old Journal" });
    const player = JSON.parse(readFileSync(join(directory, "player.json")));
    player.schema = 4;
    delete player.gems;
    delete player.firesExtinguished;
    delete player.progression;
    const journal = { schema: 1, transactionID: "12345678-1234-4123-8123-123456789abc", world: { name: world.name, value: world.toJSON() }, player };
    writeFileSync(store.transactionJournalPath(), JSON.stringify(journal));
    const restored = new LocalSandboxStore(directory, { itemLookup });
    assert.equal(restored.recoverPendingTransaction().recovered, true);
    assert.equal(restored.loadPlayerState().gems, 0);
    assert.equal(restored.loadPlayerState().profile.displayName, "Old Journal");
    assert.equal(restored.loadWorld("GEMS").droppedObjects[0].count, 50);
    assert.equal(JSON.parse(readFileSync(join(directory, "player.json"))).schema, 7);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
