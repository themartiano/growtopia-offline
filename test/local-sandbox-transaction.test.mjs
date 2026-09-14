import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { createCreativeControls } from "../src/creative-controls.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { createStorageExtra } from "../src/storage-extra.mjs";
import { createClothingSlots } from "../src/wearable-effects.mjs";
import { stageLocalInventoryDrop } from "../src/inventory-actions.mjs";

const TRANSACTION_ID = "12345678-1234-4123-8123-123456789abc";
const droppedItemLookup = {
  byID: new Map([[2, { id: 2, name: "Dirt", maxAmount: 200 }]]),
};

function writeJSON(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value)}\n`, { mode: 0o600 });
}

function playerJSON(inventory, overrides = {}) {
  return {
    schema: 3,
    inventory: [...inventory],
    clothing: createClothingSlots(overrides.clothing),
    controls: createCreativeControls(overrides.controls),
    respawn: overrides.respawn ?? null,
  };
}

function transactionJSON(world, inventory, overrides = {}) {
  return {
    schema: 1,
    transactionID: TRANSACTION_ID,
    world: {
      name: world.name,
      value: world.toJSON(),
    },
    player: playerJSON(inventory, overrides),
  };
}

function cloneWorld(world, itemLookup = null) {
  return LocalWorld.fromJSON(
    JSON.parse(JSON.stringify(world.toJSON())),
    { itemLookup },
  );
}

function readJSON(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

test("world/player transactions commit both after-images and remove the journal", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-transaction-commit-"));
  try {
    const store = new LocalSandboxStore(directory);
    const world = store.loadWorld("commit");
    world.tileAt(1, 1).fg = 10;
    const inventory = new Map([
      [2, 13],
      [10, 7],
    ]);
    store.saveWorldAndPlayerState(world, {
      inventory,
      clothing: { back: 156 },
      controls: { cameraZoom: 1_750 },
      respawn: { worldName: "commit", x: 1, y: 1 },
      profile: {
        displayName: "Transaction Lab",
        level: 64,
        skinColor: 0x123456ff,
      },
    });

    assert.equal(existsSync(store.transactionJournalPath()), false);
    const restored = new LocalSandboxStore(directory);
    assert.equal(restored.loadWorld("COMMIT").tileAt(1, 1).fg, 10);
    const player = restored.loadPlayerState([]);
    assert.deepEqual([...player.inventory], [...inventory]);
    assert.equal(player.clothing.back, 156);
    assert.equal(player.controls.cameraZoom, 1_750);
    assert.deepEqual(player.respawn, { worldName: "COMMIT", x: 1, y: 1 });
    assert.deepEqual(player.profile, {
      displayName: "Transaction Lab",
      level: 64,
      skinColor: 0x123456ff,
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a committed isolated world after-image updates the shared cached identity", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-transaction-publish-"));
  try {
    const store = new LocalSandboxStore(directory);
    const cached = store.loadWorld("publish");
    const afterWorld = cloneWorld(cached);
    afterWorld.tileAt(1, 1).fg = 10;
    assert.equal(cached.tileAt(1, 1).fg, 0);

    const committed = store.saveWorldAndPlayerState(afterWorld, {
      inventory: new Map([[2, 13]]),
    });
    assert.equal(committed.world, cached);
    assert.equal(cached.tileAt(1, 1).fg, 10);
    assert.equal(store.loadWorld("PUBLISH"), cached);
    assert.equal(existsSync(store.transactionJournalPath()), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("recovery idempotently rolls forward every reachable crash phase", async (t) => {
  for (const phase of ["journal-published", "world-written", "player-written"]) {
    await t.test(phase, () => {
      const directory = mkdtempSync(join(tmpdir(), `growtopia-${phase}-`));
      try {
        const initialStore = new LocalSandboxStore(directory);
        const initialWorld = initialStore.loadWorld("crashlab");
        initialWorld.tileAt(1, 1).fg = 2;
        initialStore.saveWorld(initialWorld);
        initialStore.savePlayerState(new Map([[2, 20]]));

        const afterWorld = cloneWorld(initialWorld);
        afterWorld.tileAt(1, 1).fg = 10;
        const afterInventory = new Map([
          [2, 13],
          [10, 7],
        ]);
        const journal = transactionJSON(afterWorld, afterInventory);
        writeJSON(initialStore.transactionJournalPath(), journal);
        if (phase === "world-written" || phase === "player-written") {
          writeJSON(initialStore.worldPath(afterWorld.name), journal.world.value);
        }
        if (phase === "player-written") {
          writeJSON(join(directory, "player.json"), journal.player);
        }

        const recoveryStore = new LocalSandboxStore(directory);
        assert.deepEqual(recoveryStore.recoverPendingTransaction(), {
          recovered: true,
          transactionID: TRANSACTION_ID,
          worldName: "CRASHLAB",
        });
        assert.equal(existsSync(recoveryStore.transactionJournalPath()), false);
        assert.equal(recoveryStore.loadWorld("CRASHLAB").tileAt(1, 1).fg, 10);
        assert.deepEqual(
          [...recoveryStore.loadPlayerState([]).inventory],
          [...afterInventory],
        );
        assert.deepEqual(recoveryStore.recoverPendingTransaction(), {
          recovered: false,
        });
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });
  }
});

test("recovery safely migrates an exact in-flight schema-3 world after-image", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-legacy-journal-"));
  try {
    const initialStore = new LocalSandboxStore(directory);
    const world = initialStore.loadWorld("legacytxn");
    world.tileAt(1, 1).fg = 10;
    const journal = transactionJSON(world, new Map([[2, 17]]));
    journal.world.value.schema = 3;
    delete journal.world.value.lastDroppedObjectUID;
    delete journal.world.value.droppedObjects;
    journal.player.controls.instantBreak = true;
    writeJSON(initialStore.transactionJournalPath(), journal);

    const recoveryStore = new LocalSandboxStore(directory);
    assert.deepEqual(recoveryStore.recoverPendingTransaction(), {
      recovered: true,
      transactionID: TRANSACTION_ID,
      worldName: "LEGACYTXN",
    });
    const recoveredWorldJSON = readJSON(
      recoveryStore.worldPath("LEGACYTXN"),
    );
    assert.equal(recoveredWorldJSON.schema, 4);
    assert.equal(recoveredWorldJSON.lastDroppedObjectUID, 0);
    assert.deepEqual(recoveredWorldJSON.droppedObjects, []);
    assert.equal(recoveryStore.loadWorld("LEGACYTXN").tileAt(1, 1).fg, 10);
    assert.equal(recoveryStore.loadPlayerState([]).inventory.get(2), 17);
    assert.equal(recoveryStore.loadPlayerState([]).controls.instantBreak, false);
    assert.deepEqual(recoveryStore.loadPlayerState([]).profile, {
      displayName: "OfflineScientist",
      level: 125,
      skinColor: 0x8295c3ff,
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("legacy journal migration rejects extra object fields instead of discarding them", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-legacy-journal-strict-"));
  try {
    const initialStore = new LocalSandboxStore(directory);
    const world = initialStore.loadWorld("legacystrict");
    const journal = transactionJSON(world, new Map([[2, 17]]));
    journal.world.value.schema = 3;
    journal.world.value.lastDroppedObjectUID = 1;
    journal.world.value.droppedObjects = [
      { uid: 1, itemID: 2, count: 1, x: 64, y: 64, flags: 0 },
    ];
    writeJSON(initialStore.transactionJournalPath(), journal);

    const recoveryStore = new LocalSandboxStore(directory);
    assert.throws(
      () => recoveryStore.recoverPendingTransaction(),
      /legacy pending transaction world payload/i,
    );
    assert.equal(existsSync(recoveryStore.transactionJournalPath()), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("pending schema-4 player profiles fail closed before either target changes", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-profile-journal-strict-"));
  try {
    const initialStore = new LocalSandboxStore(directory);
    const world = initialStore.loadWorld("profilestable");
    initialStore.savePlayerState(new Map([[2, 20]]));
    const worldBefore = readFileSync(initialStore.worldPath("PROFILESTABLE"), "utf8");
    const playerPath = join(directory, "player.json");
    const playerBefore = readFileSync(playerPath, "utf8");
    const journal = transactionJSON(world, new Map([[2, 19]]));
    journal.player = {
      ...journal.player,
      schema: 4,
      profile: {
        displayName: "bad|name",
        level: 42,
        skinColor: 0x8295c3ff,
      },
    };
    writeJSON(initialStore.transactionJournalPath(), journal);

    const recoveryStore = new LocalSandboxStore(directory);
    assert.throws(
      () => recoveryStore.recoverPendingTransaction(),
      /pending transaction player payload/i,
    );
    assert.equal(readFileSync(initialStore.worldPath("PROFILESTABLE"), "utf8"), worldBefore);
    assert.equal(readFileSync(playerPath, "utf8"), playerBefore);
    assert.equal(existsSync(initialStore.transactionJournalPath()), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("malformed journals fail closed without changing either target", async (t) => {
  for (const [name, journal] of [
    ["invalid JSON", "{not-json"],
    [
      "unsupported schema",
      JSON.stringify({
        schema: 2,
        transactionID: TRANSACTION_ID,
        world: {},
        player: {},
      }),
    ],
  ]) {
    await t.test(name, () => {
      const directory = mkdtempSync(join(tmpdir(), "growtopia-bad-journal-"));
      try {
        const initialStore = new LocalSandboxStore(directory);
        const world = initialStore.loadWorld("stable");
        world.tileAt(1, 1).fg = 2;
        initialStore.saveWorld(world);
        initialStore.savePlayerState(new Map([[2, 20]]));
        const worldBefore = readFileSync(initialStore.worldPath("STABLE"), "utf8");
        const playerPath = join(directory, "player.json");
        const playerBefore = readFileSync(playerPath, "utf8");
        writeFileSync(initialStore.transactionJournalPath(), journal);

        const recoveryStore = new LocalSandboxStore(directory);
        assert.throws(
          () => recoveryStore.recoverPendingTransaction(),
          /pending world\/player transaction|pending world\/player transaction journal/i,
        );
        assert.equal(existsSync(recoveryStore.transactionJournalPath()), true);
        assert.equal(readFileSync(initialStore.worldPath("STABLE"), "utf8"), worldBefore);
        assert.equal(readFileSync(playerPath, "utf8"), playerBefore);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });
  }
});

test("journal world targets are logical names and cannot escape the worlds directory", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-journal-path-"));
  const escapedPath = join(dirname(directory), `ESCAPED-${TRANSACTION_ID}.json`);
  try {
    const initialStore = new LocalSandboxStore(directory);
    const world = initialStore.loadWorld("pathsafe");
    initialStore.savePlayerState(new Map([[2, 20]]));
    const journal = transactionJSON(world, new Map([[2, 13]]));
    journal.world.name = `../../ESCAPED-${TRANSACTION_ID}`;
    journal.world.value.name = journal.world.name;
    writeJSON(initialStore.transactionJournalPath(), journal);

    const recoveryStore = new LocalSandboxStore(directory);
    assert.throws(
      () => recoveryStore.recoverPendingTransaction(),
      /invalid pending transaction world target/i,
    );
    assert.equal(existsSync(recoveryStore.transactionJournalPath()), true);
    assert.equal(existsSync(escapedPath), false);
    assert.deepEqual([...recoveryStore.loadPlayerState([]).inventory], [[2, 20]]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
    rmSync(escapedPath, { force: true });
  }
});

test("pending recovery is rejected after a world has entered the in-memory cache", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-journal-cache-"));
  try {
    const initialStore = new LocalSandboxStore(directory);
    const world = initialStore.loadWorld("cached");
    initialStore.savePlayerState(new Map([[2, 20]]));
    writeJSON(
      initialStore.transactionJournalPath(),
      transactionJSON(world, new Map([[2, 13]])),
    );

    const recoveryStore = new LocalSandboxStore(directory);
    recoveryStore.loadWorld("CACHED");
    assert.throws(
      () => recoveryStore.recoverPendingTransaction(),
      /before loading worlds/i,
    );
    assert.equal(existsSync(recoveryStore.transactionJournalPath()), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("roll-forward recovery preserves storage plus inventory conservation", async (t) => {
  const scenarios = [
    {
      name: "deposit crash after world write",
      beforeInventory: 20,
      beforeStored: 0,
      afterInventory: 13,
      afterStored: 7,
    },
    {
      name: "withdrawal crash after world write",
      beforeInventory: 13,
      beforeStored: 7,
      afterInventory: 16,
      afterStored: 4,
    },
  ];
  for (const scenario of scenarios) {
    await t.test(scenario.name, () => {
      const directory = mkdtempSync(join(tmpdir(), "growtopia-storage-journal-"));
      try {
        const initialStore = new LocalSandboxStore(directory);
        const initialWorld = initialStore.loadWorld("storage");
        Object.assign(initialWorld.tileAt(2, 2), {
          fg: 6286,
          extra: createStorageExtra({
            contents: scenario.beforeStored > 0
              ? [{ itemID: 2, amount: scenario.beforeStored }]
              : [],
          }),
        });
        initialStore.saveWorld(initialWorld);
        initialStore.savePlayerState(
          new Map([[2, scenario.beforeInventory]]),
        );

        const afterWorld = cloneWorld(initialWorld);
        afterWorld.tileAt(2, 2).extra = createStorageExtra({
          contents: scenario.afterStored > 0
            ? [{ itemID: 2, amount: scenario.afterStored }]
            : [],
        });
        const afterInventory = new Map([[2, scenario.afterInventory]]);
        const journal = transactionJSON(afterWorld, afterInventory);
        writeJSON(initialStore.transactionJournalPath(), journal);
        // This is the dangerous old save order: the world moved first while
        // player.json still contains the pre-transfer stack.
        writeJSON(initialStore.worldPath("STORAGE"), journal.world.value);

        const inconsistentWorld = readJSON(initialStore.worldPath("STORAGE"));
        const inconsistentPlayer = readJSON(join(directory, "player.json"));
        const inconsistentTotal =
          inconsistentWorld.tiles[2 + 2 * inconsistentWorld.width].extra.contents
            .reduce((sum, entry) => sum + entry.amount, 0) +
          inconsistentPlayer.inventory.find(([itemID]) => itemID === 2)[1];
        assert.notEqual(inconsistentTotal, 20);

        const recoveryStore = new LocalSandboxStore(directory);
        recoveryStore.recoverPendingTransaction();
        const recoveredWorld = recoveryStore.loadWorld("STORAGE");
        const recoveredPlayer = recoveryStore.loadPlayerState([]);
        const stored = recoveredWorld.tileAt(2, 2).extra.contents.reduce(
          (sum, entry) => sum + entry.amount,
          0,
        );
        assert.equal(stored + recoveredPlayer.inventory.get(2), 20);
        assert.equal(stored, scenario.afterStored);
        assert.equal(
          recoveredPlayer.inventory.get(2),
          scenario.afterInventory,
        );
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });
  }
});

test("merged native drops recover modifications, deletions and overflow exactly once at every crash phase", async (t) => {
  for (const phase of ["journal-published", "world-written", "player-written"]) {
    await t.test(phase, () => {
      const directory = mkdtempSync(join(tmpdir(), `growtopia-merge-${phase}-`));
      try {
        const store = new LocalSandboxStore(directory, { itemLookup: droppedItemLookup });
        const world = store.loadWorld("merge");
        world.droppedObjects = [100, 50, 100].map((count, index) => ({ uid: index + 1, itemID: 2, count, x: 100, y: 70, flags: 0 }));
        world.lastDroppedObjectUID = 3;
        store.saveWorld(world);
        store.savePlayerState(new Map([[2, 200]]));
        const staged = stageLocalInventoryDrop(world, new Map([[2, 200]]), droppedItemLookup.byID.get(2), 200, { x: 100, y: 70 });
        assert.equal(staged.accepted, true);
        assert.deepEqual(staged.removedObjects.map(({ uid }) => uid), [2]);
        assert.equal(staged.object.uid, 4);
        const after = cloneWorld(world, droppedItemLookup);
        after.droppedObjects = staged.droppedObjects;
        after.lastDroppedObjectUID = staged.lastDroppedObjectUID;
        const journal = transactionJSON(after, staged.inventory);
        writeJSON(store.transactionJournalPath(), journal);
        if (phase !== "journal-published") writeJSON(store.worldPath("MERGE"), journal.world.value);
        if (phase === "player-written") writeJSON(join(directory, "player.json"), journal.player);
        const recovery = new LocalSandboxStore(directory, { itemLookup: droppedItemLookup });
        assert.equal(recovery.recoverPendingTransaction().recovered, true);
        const restored = recovery.loadWorld("MERGE");
        assert.deepEqual(restored.droppedObjects, staged.droppedObjects);
        assert.deepEqual(restored.droppedObjects.map(({ uid, count }) => [uid, count]), [[1, 200], [3, 200], [4, 50]]);
        assert.equal(restored.lastDroppedObjectUID, 4);
        assert.equal(recovery.loadPlayerState([]).inventory.has(2), false);
        assert.equal(restored.droppedObjects.reduce((sum, object) => sum + object.count, 0), 450);
        assert.deepEqual(recovery.recoverPendingTransaction(), { recovered: false });
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });
  }
});

test("roll-forward recovery conserves a picked-up object stack at every crash phase", async (t) => {
  for (const phase of ["journal-published", "world-written", "player-written"]) {
    await t.test(phase, () => {
      const directory = mkdtempSync(join(tmpdir(), `growtopia-drop-${phase}-`));
      try {
        const initialStore = new LocalSandboxStore(directory, {
          itemLookup: droppedItemLookup,
        });
        const initialWorld = initialStore.loadWorld("objecttxn");
        initialWorld.lastDroppedObjectUID = 9;
        initialWorld.droppedObjects = [
          { uid: 9, itemID: 2, count: 7, x: 96, y: 128, flags: 0 },
        ];
        initialStore.saveWorld(initialWorld);
        initialStore.savePlayerState(new Map([[2, 13]]));

        const afterWorld = cloneWorld(initialWorld, droppedItemLookup);
        afterWorld.droppedObjects = [];
        const afterInventory = new Map([[2, 20]]);
        const journal = transactionJSON(afterWorld, afterInventory);
        writeJSON(initialStore.transactionJournalPath(), journal);
        if (phase === "world-written" || phase === "player-written") {
          writeJSON(initialStore.worldPath("OBJECTTXN"), journal.world.value);
        }
        if (phase === "player-written") {
          writeJSON(join(directory, "player.json"), journal.player);
        }

        const recoveryStore = new LocalSandboxStore(directory, {
          itemLookup: droppedItemLookup,
        });
        recoveryStore.recoverPendingTransaction();
        const recoveredWorld = recoveryStore.loadWorld("OBJECTTXN");
        const recoveredInventory = recoveryStore.loadPlayerState([]).inventory;
        const objectAmount = recoveredWorld.droppedObjects.reduce(
          (sum, object) => sum + (object.itemID === 2 ? object.count : 0),
          0,
        );
        assert.equal(objectAmount + (recoveredInventory.get(2) ?? 0), 20);
        assert.deepEqual(recoveredWorld.droppedObjects, []);
        assert.equal(recoveredInventory.get(2), 20);
        assert.equal(recoveredWorld.lastDroppedObjectUID, 9);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });
  }
});
