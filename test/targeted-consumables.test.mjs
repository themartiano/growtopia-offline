import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import { stageTargetedTileConsumable } from "../src/targeted-consumables.mjs";

const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const item = (id) => lookup.byID.get(id);
const fixture = () => LocalWorld.create("TARGETED", 20, 20, { itemLookup: lookup });
const use = (world, inventory, id) => stageTargetedTileConsumable(world, inventory, item(id), 3, 3);

test("Love Potion transforms only Rock, preserves tile finishes and consumes exactly one potion", () => {
  assert.equal(item(3400).name, "Love Potion #8");
  assert.match(item(3400).description, /spray a rock/u);
  assert.equal(item(10).name, "Rock");
  assert.equal(item(392).name, "Heartstone");
  const world = fixture();
  const tile = world.tileAt(3, 3);
  Object.assign(tile, { fg: 10, bg: 14, flags: 0xec00 });
  const inventory = new Map([[3400, 2], [2, 100]]);
  const before = structuredClone(world.toJSON());
  const staged = use(world, inventory, 3400);
  assert.equal(staged.accepted, true);
  assert.deepEqual(staged.world.tileAt(3, 3), { ...tile, fg: 392 });
  assert.deepEqual([...staged.inventory], [[3400, 1], [2, 100]]);
  assert.deepEqual(world.toJSON(), before);
  assert.equal(inventory.get(3400), 2);
  assert.equal(sanitizeBasicWorld(staged.world, lookup), 0);
  assert.equal(staged.world.serializeTile(3, 3).toString("hex"), "88010e00000000ec");
  assert.equal(use(staged.world, staged.inventory, 3400).reason, "love-potion-needs-rock");
  assert.equal(staged.inventory.get(3400), 1);
});

test("Spatula flips native shared facing without changing contents, water, ownership or other flags", () => {
  assert.match(item(2966).description, /shatters when used/u);
  for (const id of [218, 886, 3232, 1872]) {
    const world = fixture();
    const tile = world.tileAt(3, 3);
    applyBasicTileAction(tile, item(id), { world });
    tile.flags |= 0xc400;
    if (id === 886) tile.extra.destination = "HOME:ENTRY";
    const before = structuredClone(world.toJSON());
    const inventory = new Map([[2966, 2]]);
    const first = use(world, inventory, 2966);
    assert.equal(first.accepted, true);
    assert.deepEqual(first.world.tileAt(3, 3), { ...tile, flags: tile.flags ^ 0x20 });
    assert.equal(first.inventory.get(2966), 1);
    assert.equal(sanitizeBasicWorld(first.world, lookup), 0);
    const second = use(first.world, first.inventory, 2966);
    assert.equal(second.accepted, true);
    assert.deepEqual(second.world.toJSON(), before);
    assert.equal(second.inventory.has(2966), false);
    assert.deepEqual(world.toJSON(), before);
    assert.equal(inventory.get(2966), 2);
    if (tile.extra) {
      first.world.tileAt(3, 3).extra.destination = "OTHER";
      assert.equal(tile.extra.destination, "HOME:ENTRY");
    }
  }
});

test("invalid targets and missing supplies preserve both inputs", () => {
  for (const [id, fg, bg, amount] of [[3400, 0, 0, 1], [3400, 2, 0, 1], [3400, 11, 0, 1], [2966, 10, 14, 1], [2966, 0, 0, 1], [2966, 218, 0, 0], [3400, 10, 0, 201]]) {
    const world = fixture();
    Object.assign(world.tileAt(3, 3), { fg, bg });
    const inventory = new Map([[id, amount]]);
    const before = structuredClone(world.toJSON());
    assert.equal(use(world, inventory, id).accepted, false);
    assert.deepEqual(world.toJSON(), before);
    assert.equal(inventory.get(id), amount);
  }
  const world = fixture();
  assert.equal(stageTargetedTileConsumable(world, new Map([[2966, 1]]), item(2966), -1, 0).reason, "invalid-target");
});

test("world/inventory journal failures preserve live state and recovery completes exactly one consumption", () => {
  for (const blockedName of [".pending-world-player.json.tmp", "player.json.tmp"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-targeted-"));
    try {
      const store = new LocalSandboxStore(directory, { itemLookup: lookup });
      const world = fixture();
      applyBasicTileAction(world.tileAt(3, 3), item(10), { world });
      store.saveWorld(world);
      store.saveInventory(new Map([[3400, 1]]));
      const player = store.loadPlayerState();
      const staged = use(world, player.inventory, 3400);
      const blocked = join(directory, blockedName);
      mkdirSync(blocked);
      assert.throws(() => store.saveWorldAndPlayerState(staged.world, { ...player, inventory: staged.inventory }));
      assert.equal(world.tileAt(3, 3).fg, 10);
      assert.equal(player.inventory.get(3400), 1);
      rmSync(blocked, { recursive: true });
      const recovered = new LocalSandboxStore(directory, { itemLookup: lookup });
      const committed = blockedName === "player.json.tmp";
      assert.equal(recovered.recoverPendingTransaction().recovered, committed);
      assert.equal(recovered.loadWorld(world.name).tileAt(3, 3).fg, committed ? 392 : 10);
      assert.equal(recovered.loadPlayerState().inventory.has(3400), !committed);
      if (!committed) recovered.saveWorldAndPlayerState(staged.world, { ...player, inventory: staged.inventory });
      const restarted = new LocalSandboxStore(directory, { itemLookup: lookup });
      assert.equal(restarted.recoverPendingTransaction().recovered, false);
      assert.equal(restarted.loadWorld(world.name).tileAt(3, 3).fg, 392);
      assert.equal(restarted.loadPlayerState().inventory.has(3400), false);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});
