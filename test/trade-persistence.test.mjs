import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { planTradeExchange } from "../src/trade-exchange.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-trade-recovery-"));
  const store = new LocalSandboxStore(directory, { itemLookup });
  const world = LocalWorld.create("TRADE", 40, 24, { itemLookup });
  store.saveWorld(world);
  for (const id of [1, 2, 3]) store.forPlayer(id).savePlayerState(new Map([[18, 1], [32, 1], [156, 1], [242, 10 * id]]),
    { back: 156 }, { instantBreak: id === 2 }, null, { displayName: `Trader${id}`, level: id + 20 }, id * 1000, id * 10);
  const before = [1, 2, 3].map(id => store.forPlayer(id).loadPlayerState());
  const plan = planTradeExchange({ ...before[0], userID: 1, offer: new Map([[156, 1]]) },
    { ...before[1], userID: 2, offer: new Map([[242, 5]]) }, { itemLookup });
  assert.equal(plan.accepted, true);
  const players = [plan.left, plan.right].map(({ userID, inventory, clothing }) => ({ userID, inventory, clothing }));
  const afterWorld = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup }); afterWorld.tileAt(2, 2).fg = 4;
  const reopen = () => new LocalSandboxStore(directory, { itemLookup });
  const verify = () => {
    for (const [index, id] of [1, 2].entries()) {
      assert.deepEqual(store.forPlayer(id).loadPlayerState(), { ...before[index],
        inventory: players[index].inventory, clothing: players[index].clothing });
    }
    assert.deepEqual(store.forPlayer(3).loadPlayerState(), before[2]);
    assert.equal(reopen().loadWorld("TRADE").tileAt(2, 2).fg, 4);
  };
  return { directory, store, world, afterWorld, before, players, reopen, verify };
}

test("two-player commit saves both exchange after-images and preserves participant-specific fields", () => {
  const f = fixture();
  try {
    const result = f.store.forPlayer(3).saveWorldAndPlayersState(f.afterWorld, f.players);
    assert.deepEqual(result.playerUserIDs, [1, 2]);
    assert.equal(result.world, f.world);
    assert.equal(f.world.tileAt(2, 2).fg, 4);
    f.verify();
    assert.equal(existsSync(f.store.transactionJournalPath()), false);
    assert.deepEqual(f.reopen().recoverPendingTransaction(), { recovered: false });
  } finally { rmSync(f.directory, { recursive: true, force: true }); }
});

test("interruption at each durable target rolls the complete exchange forward once", () => {
  for (const target of ["world", "first", "second"]) {
    const f = fixture();
    try {
      const path = target === "world" ? f.store.worldPath("TRADE") : f.store.playerPath("player.json", target === "first" ? 1 : 2);
      const blocked = `${path}.tmp`; mkdirSync(blocked);
      assert.throws(() => f.store.saveWorldAndPlayersState(f.afterWorld, f.players), /EISDIR/);
      assert.equal(f.world.tileAt(2, 2).fg, 0, "failed commit must not publish the staged world");
      assert.equal(existsSync(f.store.transactionJournalPath()), true);
      assert.throws(() => f.store.saveWorldAndPlayersState(f.afterWorld, f.players), /recovery is pending/);
      assert.throws(() => f.store.saveWorldAndPlayerState(f.afterWorld, f.before[0]), /recovery is pending/);
      assert.throws(() => f.store.recoverPendingTransaction(), /before loading worlds/);
      assert.throws(() => f.reopen().recoverPendingTransaction(), /EISDIR/);
      assert.throws(() => f.reopen().recoverCheckpointSelections([1, 2]), /transaction recovery/);
      assert.deepEqual(f.store.forPlayer(2).loadPlayerState(), f.before[1]);
      rmSync(blocked, { recursive: true });
      assert.equal(f.reopen().recoverPendingTransaction().recovered, true);
      f.verify();
      assert.deepEqual(f.reopen().recoverPendingTransaction(), { recovered: false });
      f.verify();
    } finally { rmSync(f.directory, { recursive: true, force: true }); }
  }
});

test("journal write failure leaves world and both players unchanged", () => {
  const f = fixture();
  try {
    mkdirSync(`${f.store.transactionJournalPath()}.tmp`);
    assert.throws(() => f.store.saveWorldAndPlayersState(f.afterWorld, f.players), /EISDIR/);
    assert.equal(existsSync(f.store.transactionJournalPath()), false);
    for (const [index, id] of [1, 2, 3].entries()) assert.deepEqual(f.store.forPlayer(id).loadPlayerState(), f.before[index]);
    assert.equal(f.reopen().loadWorld("TRADE").tileAt(2, 2).fg, 0);
  } finally { rmSync(f.directory, { recursive: true, force: true }); }
});

test("malformed second payload or participant list prevents any recovery target being written", () => {
  const f = fixture();
  try {
    const blocked = `${f.store.worldPath("TRADE")}.tmp`; mkdirSync(blocked);
    assert.throws(() => f.store.saveWorldAndPlayersState(f.afterWorld, f.players), /EISDIR/);
    rmSync(blocked, { recursive: true });
    const journal = JSON.parse(readFileSync(f.store.transactionJournalPath(), "utf8"));
    const mutations = [
      value => { value.players[1].value.gems = -1; },
      value => { value.players[1].value.inventory.push(value.players[1].value.inventory[0]); },
      value => { value.players[1].userID = value.players[0].userID; },
      value => { value.players[1].userID = "../../outside"; },
      value => { value.players[1].extra = true; },
      value => { value.players.pop(); },
      value => { value.players.push(value.players[0]); },
      value => { value.player = value.players[0].value; },
      value => { value.transactionID = "invalid"; },
    ];
    for (const mutate of mutations) {
      const damaged = structuredClone(journal); mutate(damaged);
      writeFileSync(f.store.transactionJournalPath(), JSON.stringify(damaged));
      assert.throws(() => f.reopen().recoverPendingTransaction(), /Invalid|requires repair/);
      for (const [index, id] of [1, 2, 3].entries()) assert.deepEqual(f.store.forPlayer(id).loadPlayerState(), f.before[index]);
      assert.equal(f.reopen().loadWorld("TRADE").tileAt(2, 2).fg, 0);
      assert.equal(existsSync(f.store.transactionJournalPath()), true);
    }
    writeFileSync(f.store.transactionJournalPath(), JSON.stringify(journal));
    assert.equal(f.reopen().recoverPendingTransaction().recovered, true); f.verify();
  } finally { rmSync(f.directory, { recursive: true, force: true }); }
});

test("invalid participants and malformed after-images are rejected before a journal is published", () => {
  const f = fixture();
  try {
    for (const players of [[], [f.players[0]], [...f.players, f.players[0]], [f.players[0], f.players[0]],
      [f.players[0], { ...f.players[1], userID: 0 }],
      [f.players[0], { ...f.players[1], inventory: new Map([[2, -1]]) }]]) {
      assert.throws(() => f.store.saveWorldAndPlayersState(f.afterWorld, players), /Invalid/);
      assert.equal(existsSync(f.store.transactionJournalPath()), false);
      for (const [index, id] of [1, 2, 3].entries()) assert.deepEqual(f.store.forPlayer(id).loadPlayerState(), f.before[index]);
    }
  } finally { rmSync(f.directory, { recursive: true, force: true }); }
});
