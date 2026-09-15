import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { stageFireExtinguish } from "../src/firefighting.mjs";

const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
function fixture() {
  const world = LocalWorld.create("FIREFIGHTER", 20, 20, { itemLookup: lookup });
  Object.assign(world.tileAt(3, 3), { fg: 2, bg: 14, flags: 0x3800 });
  return world;
}
const stage = (world, inventory, count, options) => stageFireExtinguish(world, inventory, count, 3, 3, options);

test("each 100th extinguished fire awards one box, and repeated requests earn nothing", () => {
  const world = fixture();
  const before = structuredClone(world.toJSON());
  const inventory = new Map([[3066, 1], [3090, 12]]);
  for (const count of [0, 98, 99, 100, 198, 199, 200]) {
    const result = stage(world, inventory, count);
    const milestone = (count + 1) % 100 === 0;
    assert.equal(result.accepted, true);
    assert.equal(result.firesExtinguished, count + 1);
    assert.equal(result.milestone, milestone);
    assert.equal(result.inventory.get(3090), milestone ? 13 : 12);
    assert.equal(result.inventory.get(3066), 1);
    assert.deepEqual(result.world.tileAt(3, 3), { ...world.tileAt(3, 3), flags: 0x2800 });
    assert.equal(stage(result.world, result.inventory, result.firesExtinguished).reason, "not-burning");
  }
  assert.deepEqual(world.toJSON(), before);
  assert.equal(inventory.get(3090), 12);
  const newStack = stage(world, new Map([[3066, 1]]), 99);
  assert.equal(newStack.inventory.get(3090), 1);
});

test("full reward stacks and backpacks drop the earned box without inventory overflow", () => {
  const world = fixture();
  for (const [inventory, options, reason] of [[new Map([[3090, 200]]), {}, "stack-full"], [new Map([[3066, 1]]), { maximumEntries: 1 }, "inventory-full"]]) {
    const result = stage(world, inventory, 99, options);
    assert.equal(result.accepted, true);
    assert.equal(result.firesExtinguished, 100);
    assert.equal(result.reward.accepted, false);
    assert.equal(result.reward.reason, reason);
    assert.deepEqual(result.inventory, inventory);
    assert.equal(result.world.tileAt(3, 3).flags, 0x2800);
    assert.deepEqual(result.rewardDrop, { uid: 1, itemID: 3090, count: 1, x: 112, y: 112, flags: 0 });
    assert.deepEqual(result.world.droppedObjects, [result.rewardDrop]);
    assert.equal(world.droppedObjects.length, 0);
  }
  const lastSpace = stage(world, new Map([[3090, 199]]), 199);
  assert.equal(lastSpace.inventory.get(3090), 200);
  for (const count of [-1, 1.5, NaN, Infinity, "99", Number.MAX_SAFE_INTEGER]) assert.equal(stage(world, new Map(), count).accepted, false);
  assert.equal(stage(world, new Map(), 99, { itemLookup: { byID: new Map() } }).reason, "fire-reward-catalogue-mismatch");
});

test("fire, milestone count and reward roll forward together after journal/world/player interruptions", () => {
  for (const phase of ["journal", "world", "player"]) for (const initialBoxes of [12, 200]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-fire-reward-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup: lookup });
      const world = fixture();
      store.saveWorld(world);
      store.savePlayerState(new Map([[3090, initialBoxes]]), {}, {}, null, { displayName: "Fire Keeper" }, 45, 99);
      const player = store.loadPlayerState();
      const result = stage(world, player.inventory, player.firesExtinguished);
      const blocked = `${phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath(world.name) : join(directory, "player.json")}.tmp`;
      mkdirSync(blocked);
      assert.throws(() => store.saveWorldAndPlayerState(result.world, { ...player, inventory: result.inventory, firesExtinguished: result.firesExtinguished }));
      assert.equal(world.tileAt(3, 3).flags, 0x3800);
      assert.equal(player.firesExtinguished, 99);
      assert.equal(player.inventory.get(3090), initialBoxes);
      rmSync(blocked, { recursive: true });
      const restored = new LocalSandboxStore(directory, { itemLookup: lookup });
      assert.equal(restored.recoverPendingTransaction().recovered, phase !== "journal");
      const recovered = restored.loadPlayerState();
      const completed = phase !== "journal";
      assert.equal(recovered.firesExtinguished, completed ? 100 : 99);
      assert.equal(recovered.inventory.get(3090), completed ? Math.min(200, initialBoxes + 1) : initialBoxes);
      assert.equal(restored.loadWorld(world.name).droppedObjects.length, completed && initialBoxes === 200 ? 1 : 0);
      assert.equal(recovered.gems, 45);
      assert.equal(recovered.profile.displayName, "Fire Keeper");
      assert.equal(restored.loadWorld(world.name).tileAt(3, 3).flags, completed ? 0x2800 : 0x3800);
      if (completed) assert.equal(stage(restored.loadWorld(world.name), recovered.inventory, recovered.firesExtinguished).reason, "not-burning");
      const again = new LocalSandboxStore(directory, { itemLookup: lookup });
      assert.equal(again.recoverPendingTransaction().recovered, false);
      assert.equal(again.loadPlayerState().firesExtinguished, recovered.firesExtinguished);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});

test("schema-5 saves and pending journals migrate with zero fire progress and retain gem balances", () => {
  for (const pending of [false, true]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-fire-migrate-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup: lookup });
      const world = fixture();
      store.saveWorld(world);
      store.savePlayerState(new Map([[3090, 12]]), {}, {}, null, { displayName: "Fire Keeper" }, 45, 99);
      const path = join(directory, "player.json");
      const legacy = JSON.parse(readFileSync(path));
      legacy.schema = 5;
      delete legacy.firesExtinguished;
      delete legacy.progression;
      writeFileSync(path, JSON.stringify(legacy));
      if (pending) writeFileSync(store.transactionJournalPath(), JSON.stringify({ schema: 1, transactionID: "12345678-1234-4123-8123-123456789abc", world: { name: world.name, value: world.toJSON() }, player: legacy }));
      const migrated = new LocalSandboxStore(directory, { itemLookup: lookup });
      assert.equal(migrated.recoverPendingTransaction().recovered, pending);
      const player = migrated.loadPlayerState();
      assert.equal(player.firesExtinguished, 0);
      assert.equal(player.gems, 45);
      assert.equal(player.inventory.get(3090), 12);
      if (!pending) assert.deepEqual(JSON.parse(readFileSync(`${path}.pre-schema6.json`)), legacy);
      migrated.savePlayerState(player.inventory, player.clothing, player.controls, player.respawn, player.profile, player.gems, 101);
      migrated.saveInventory(new Map([[3090, 13]]));
      migrated.saveWorldAndPlayerState(migrated.loadWorld(world.name), { inventory: migrated.loadInventory(), profile: player.profile });
      assert.equal(migrated.loadPlayerState().firesExtinguished, 101);
      assert.equal(migrated.loadPlayerState().gems, 45);
      const saved = JSON.parse(readFileSync(path));
      assert.equal(saved.schema, 7);
      for (const invalid of [undefined, -1, 1.5, "100", Number.MAX_SAFE_INTEGER + 1]) {
        writeFileSync(path, JSON.stringify({ ...saved, firesExtinguished: invalid }));
        assert.throws(() => migrated.loadPlayerState(), /fire count/u);
      }
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
