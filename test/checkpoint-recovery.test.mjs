import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-checkpoint-recovery-"));
  const store = new LocalSandboxStore(directory, { itemLookup });
  const world = LocalWorld.create("RECOVER", 40, 24, { itemLookup });
  world.tileAt(2, 2).fg = 410;
  store.saveWorld(world);
  for (const id of [1, 2, 3]) store.forPlayer(id).savePlayerState(new Map([[18, 1], [32, 1], [2, 20]]), {}, {},
    { worldName: "RECOVER", x: 2, y: 2 }, { displayName: `Player${id}` }, 1000 + id, 20 + id);
  return { directory, store, world, reopen: () => new LocalSandboxStore(directory, { itemLookup }) };
}

test("checkpoint startup recovery resumes partial profile writes and preserves all other state", () => {
  const { directory, store, world, reopen } = fixture();
  try {
    const before = [1, 2, 3].map(id => store.forPlayer(id).loadPlayerState());
    world.tileAt(2, 2).fg = 0; store.saveWorld(world);
    const blocked = `${store.playerPath("player.json", 3)}.tmp`; mkdirSync(blocked);
    assert.throws(() => reopen().recoverCheckpointSelections([1, 2, 3]), /EISDIR/);
    assert.equal(store.forPlayer(1).loadPlayerState().respawn, null);
    assert.equal(store.forPlayer(2).loadPlayerState().respawn, null);
    assert.deepEqual(store.forPlayer(3).loadPlayerState(), before[2]);
    rmSync(blocked, { recursive: true });
    assert.deepEqual(reopen().recoverCheckpointSelections([1, 2, 3]).recoveredUserIDs, [3]);
    for (const [index, id] of [1, 2, 3].entries()) assert.deepEqual(store.forPlayer(id).loadPlayerState(), { ...before[index], respawn: null });
    assert.deepEqual(reopen().recoverCheckpointSelections([1, 2, 3]).recoveredUserIDs, []);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("world/player journal recovery precedes stale checkpoint cleanup", () => {
  const { directory, store, world, reopen } = fixture();
  try {
    const after = LocalWorld.fromJSON(world.toJSON(), { itemLookup }); after.tileAt(2, 2).fg = 0;
    const blocked = `${store.worldPath("RECOVER")}.tmp`; mkdirSync(blocked);
    assert.throws(() => store.saveWorldAndPlayerState(after, { ...store.loadPlayerState(), respawn: null }), /EISDIR/);
    const recovered = reopen();
    assert.throws(() => recovered.recoverCheckpointSelections([1, 2, 3]), /transaction recovery/);
    rmSync(blocked, { recursive: true });
    assert.equal(recovered.recoverPendingTransaction().recovered, true);
    assert.deepEqual(recovered.recoverCheckpointSelections([1, 2, 3]).recoveredUserIDs, [2, 3]);
    assert.equal(recovered.loadWorld("RECOVER").tileAt(2, 2).fg, 0);
    assert.throws(() => recovered.recoverCheckpointSelections([1]), /before loading worlds/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("valid checkpoints survive recovery and missing worlds are not generated", () => {
  const { directory, store, reopen } = fixture();
  try {
    const valid = store.forPlayer(2).loadPlayerState();
    store.forPlayer(3).savePlayerState(valid.inventory, valid.clothing, valid.controls,
      { worldName: "MISSING", x: 2, y: 2 }, valid.profile, valid.gems, valid.firesExtinguished);
    assert.deepEqual(reopen().recoverCheckpointSelections([1, 2, 3, 4]).recoveredUserIDs, [3]);
    assert.deepEqual(store.forPlayer(2).loadPlayerState(), valid);
    assert.equal(existsSync(store.worldPath("MISSING")), false);
    assert.equal(existsSync(store.playerPath("player.json", 4)), false);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
