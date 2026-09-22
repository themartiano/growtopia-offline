import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
import {
  TEMPORARY_EFFECTS_BY_ITEM_ID,
  TEMPORARY_EFFECT_ITEM_TYPE,
  TEMPORARY_POWER,
  activateTemporaryEffect,
  formatTemporaryEffectDuration,
  activeTemporaryPowers,
  nextTemporaryEffectExpiry,
  pruneTemporaryEffects,
  stageTemporaryConsumable,
  temporaryEffectForItem,
  temporaryEffectsFromJSON,
  temporaryEffectsToJSON,
} from "../src/temporary-effects.mjs";

const catalogue = decodeItemCatalog(
  readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)),
);
const byID = new Map(catalogue.items.map((item) => [item.id, item]));

test("documented Bunny, Janeway and Biscuit durations retain exact deadlines across reload", () => {
  const nowMs=1700000000000;
  for(const [id,minutes,power] of [[5984,30,"highJump"],[12152,10,"speedy"],[12156,10,"punchDamage"]]) {
    const inventory=new Map([[id,2]]);
    const activated=stageTemporaryConsumable(inventory,new Map(),byID.get(id),{nowMs});
    const expectedEnd=nowMs+minutes*60000;
    assert.equal(activated.accepted,true);
    assert.equal(activated.expiresAt,expectedEnd);
    assert.equal(activated.inventory.get(id),1);
    assert.equal(inventory.get(id),2);
    const saved=JSON.parse(JSON.stringify(temporaryEffectsToJSON(activated.effects)));
    const reloaded=temporaryEffectsFromJSON(saved,{nowMs:expectedEnd-1});
    assert.equal(reloaded.get(power).expiresAt,expectedEnd);
    assert.deepEqual(activeTemporaryPowers(reloaded,{nowMs:expectedEnd-1}),[power]);
    assert.equal(nextTemporaryEffectExpiry(reloaded,{nowMs:expectedEnd-1}),expectedEnd);
    assert.deepEqual(pruneTemporaryEffects(reloaded,{nowMs:expectedEnd}).expiredPowers,[power]);
    assert.equal(temporaryEffectsFromJSON(saved,{nowMs:expectedEnd}).size,0);
  }
});

test("the strict consumable allowlist is pinned by catalogue descriptions", () => {
  assert.deepEqual(Object.keys(TEMPORARY_EFFECTS_BY_ITEM_ID).map(Number), [
    196,
    528,
    676,
    1662,
    2002,
    4348,
    5984,
    12152,
    12156,
  ]);
  for (const itemID of [196, 528, 676, 1662, 2002, 4348, 5984, 12152, 12156]) {
    assert.equal(byID.get(itemID)?.type, TEMPORARY_EFFECT_ITEM_TYPE);
    assert.ok(temporaryEffectForItem(byID.get(itemID)));
  }
  assert.match(byID.get(5984).description, /high jump/i);
  assert.match(byID.get(12152).description, /speedy/i);
  assert.match(byID.get(12156).description, /punch damage/i);
  assert.match(byID.get(1662).description, /immune to Lava and Death Spikes for 5 seconds/i);
  assert.equal(temporaryEffectForItem(byID.get(5986)), null);
});

test("both apples share one 24-hour Doctor Repulsion effect and consume one held item", () => {
  assert.match(byID.get(676).description, /doctors away for up to 24 hours/);
  const inventory = new Map([[676, 2], [2002, 1], [196, 5]]);
  const effects = activateTemporaryEffect(new Map(), byID.get(196), { nowMs: 1000 }).effects;
  const apple = stageTemporaryConsumable(inventory, effects, byID.get(676), { nowMs: 2000 });
  assert.equal(apple.inventory.get(676), 1);
  assert.equal(apple.durationMs, 86_400_000);
  assert.equal(apple.expiresAt, 86_402_000);
  const golden = stageTemporaryConsumable(apple.inventory, apple.effects, byID.get(2002), { nowMs: 3000 });
  assert.equal(golden.inventory.has(2002), false);
  assert.equal(golden.effects.get("doctorRepulsion").itemID, 2002);
  assert.equal(golden.effects.get("doctorRepulsion").expiresAt, 86_403_000);
  assert.equal(golden.effects.size, 2);
  assert.deepEqual(golden.effects.get("blueSkin"), effects.get("blueSkin"));
  assert.equal(stageTemporaryConsumable(golden.inventory, golden.effects, byID.get(2002)).accepted, false);
  assert.equal(inventory.get(676), 2);
  assert.equal(inventory.get(2002), 1);
  assert.equal(effects.has("doctorRepulsion"), false);
  for (const itemID of Object.keys(TEMPORARY_EFFECTS_BY_ITEM_ID).map(Number)) {
    const staged = stageTemporaryConsumable(new Map([[itemID, 1]]), new Map(), byID.get(itemID), { nowMs: 1000 });
    assert.equal(staged.accepted, true);
    assert.equal(staged.inventory.has(itemID), false);
  }
});

test("consumable journal recovers item removal and original effect deadlines together at every write boundary", () => {
  for (const phase of ["journal", "world", "player", "effects"]) {
    const directory = mkdtempSync(join(tmpdir(), "growtopia-consumable-"));
    try {
      const store = new LocalSandboxStore(directory);
      const world = store.loadWorld("APPLE");
      store.saveWorld(world);
      store.savePlayerState(new Map([[676, 1], [98, 5]]), {}, {}, null, { displayName: "Apple Scientist" }, 123, 101);
      const before = store.loadPlayerState();
      const initial = activateTemporaryEffect(new Map(), byID.get(196), { nowMs: 1000 }).effects;
      store.saveTemporaryEffects(initial);
      const staged = stageTemporaryConsumable(before.inventory, initial, byID.get(676), { nowMs: 2000 });
      const target = phase === "journal" ? store.transactionJournalPath() : phase === "world" ? store.worldPath(world.name) : join(directory, phase === "player" ? "player.json" : "temporary-effects.json");
      mkdirSync(`${target}.tmp`);
      assert.throws(() => store.saveWorldAndPlayerState(world, { ...before, inventory: staged.inventory, temporaryEffects: staged.effects }));
      assert.equal(before.inventory.get(676), 1);
      assert.equal(initial.has("doctorRepulsion"), false);
      rmSync(`${target}.tmp`, { recursive: true });
      const recovered = new LocalSandboxStore(directory);
      assert.equal(recovered.recoverPendingTransaction().recovered, phase !== "journal");
      const player = recovered.loadPlayerState();
      assert.equal(player.inventory.has(676), phase === "journal");
      assert.equal(player.inventory.get(98), 5);
      assert.equal(player.gems, 123);
      assert.equal(player.firesExtinguished, 101);
      assert.deepEqual(player.profile, before.profile);
      assert.deepEqual(recovered.loadTemporaryEffects({ nowMs: 2001 }), phase === "journal" ? initial : staged.effects);
      assert.equal(recovered.loadTemporaryEffects({ nowMs: 86_402_000 }).has("doctorRepulsion"), false);
      assert.equal(existsSync(store.transactionJournalPath()), false);
      assert.equal(recovered.recoverPendingTransaction().recovered, false);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }
});

test("malformed effect after-images cannot overwrite inventory during recovery", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-consumable-invalid-"));
  try {
    const store = new LocalSandboxStore(directory);
    const world = store.loadWorld("INVALID");
    store.saveWorld(world);
    store.saveInventory(new Map([[676, 1]]));
    const before = store.loadPlayerState();
    const staged = stageTemporaryConsumable(before.inventory, new Map(), byID.get(676), { nowMs: 1000 });
    const blocker = `${store.worldPath(world.name)}.tmp`;
    mkdirSync(blocker);
    assert.throws(() => store.saveWorldAndPlayerState(world, { ...before, inventory: staged.inventory, temporaryEffects: staged.effects }));
    rmSync(blocker, { recursive: true });
    const path = store.transactionJournalPath();
    const journal = JSON.parse(readFileSync(path, "utf8"));
    journal.temporaryEffects.effects[0].power = "unknown";
    writeFileSync(path, JSON.stringify(journal));
    assert.throws(() => new LocalSandboxStore(directory).recoverPendingTransaction(), /effect/i);
    assert.equal(store.loadPlayerState().inventory.get(676), 1);
    assert.equal(existsSync(join(directory, "temporary-effects.json")), false);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("Blueberry lasts exactly one catalogue-described hour and refreshes from use time", () => {
  assert.match(byID.get(196).description, /turn him blue for an hour/u);
  const initial = activateTemporaryEffect(new Map(), byID.get(196), { nowMs: 10_000 });
  assert.equal(initial.durationMs, 3_600_000);
  assert.deepEqual(activeTemporaryPowers(initial.effects, { nowMs: initial.expiresAt - 1 }), ["blueSkin"]);
  assert.deepEqual(activeTemporaryPowers(initial.effects, { nowMs: initial.expiresAt }), []);
  const refreshed = activateTemporaryEffect(initial.effects, byID.get(196), { nowMs: 20_000 });
  assert.equal(refreshed.expiresAt, 3_620_000);
  assert.equal(initial.expiresAt, 3_610_000);
});

test("effect duration messages preserve short effects instead of rounding them to zero minutes", () => {
  assert.equal(formatTemporaryEffectDuration(5_000), "5 seconds");
  assert.equal(formatTemporaryEffectDuration(3_600_000), "1 hour");
  assert.equal(formatTemporaryEffectDuration(600_000), "10 minutes");
  assert.equal(formatTemporaryEffectDuration(1_500), "1500 milliseconds");
  assert.equal(formatTemporaryEffectDuration(NaN), "unknown duration");
});

test("Spike Juice grants its description-exact five-second immunity window", () => {
  const nowMs = 50_000;
  const activated = activateTemporaryEffect(new Map(), byID.get(1662), {
    nowMs,
  });
  assert.equal(activated.power, TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY);
  assert.equal(activated.durationMs, 5_000);
  assert.deepEqual(activeTemporaryPowers(activated.effects, { nowMs }), [
    TEMPORARY_POWER.SPIKE_JUICE_IMMUNITY,
  ]);
  assert.deepEqual(
    activeTemporaryPowers(activated.effects, { nowMs: nowMs + 5_000 }),
    [],
  );
});

test("temporary effects activate, coexist, refresh, and expire deterministically", () => {
  const nowMs = 1_000_000;
  const bunny = activateTemporaryEffect(new Map(), byID.get(5984), { nowMs });
  assert.equal(bunny.accepted, true);
  assert.equal(bunny.power, TEMPORARY_POWER.HIGH_JUMP);
  assert.equal(bunny.durationMs, 30 * 60 * 1000);
  assert.deepEqual(activeTemporaryPowers(bunny.effects, { nowMs }), ["highJump"]);

  const coffee = activateTemporaryEffect(bunny.effects, byID.get(12152), {
    nowMs: nowMs + 1000,
  });
  assert.deepEqual(activeTemporaryPowers(coffee.effects, { nowMs: nowMs + 1000 }), [
    "highJump",
    "speedy",
  ]);
  assert.equal(nextTemporaryEffectExpiry(coffee.effects, { nowMs }), coffee.expiresAt);

  const refreshed = activateTemporaryEffect(coffee.effects, byID.get(12152), {
    nowMs: nowMs + 2000,
  });
  assert.ok(refreshed.expiresAt > coffee.expiresAt);
  const expired = pruneTemporaryEffects(refreshed.effects, {
    nowMs: refreshed.expiresAt,
  });
  assert.deepEqual(expired.expiredPowers, ["speedy"]);
  assert.deepEqual(activeTemporaryPowers(expired.effects, {
    nowMs: refreshed.expiresAt,
  }), ["highJump"]);
});

test("unknown and malformed effect records fail closed", () => {
  const rejected = activateTemporaryEffect(new Map(), byID.get(5986), {
    nowMs: 5000,
  });
  assert.equal(rejected.accepted, false);
  const pruned = pruneTemporaryEffects(
    new Map([
      ["speedy", { itemID: 5984, power: "speedy", expiresAt: 99999 }],
      ["unknown", { itemID: 1, power: "unknown", expiresAt: 99999 }],
    ]),
    { nowMs: 5000 },
  );
  assert.equal(pruned.effects.size, 0);
});

test("temporary powers keep their original deadlines across offline restarts", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-temporary-powers-"));
  try {
    const store = new LocalSandboxStore(directory);
    assert.equal(store.loadTemporaryEffects().size, 0);
    const blueberry = activateTemporaryEffect(new Map(), byID.get(196), { nowMs: 10_000 });
    const combined = activateTemporaryEffect(blueberry.effects, byID.get(1662), { nowMs: 10_000 });
    store.saveTemporaryEffects(combined.effects);
    const restored = new LocalSandboxStore(directory);
    const beforeExpiry = restored.loadTemporaryEffects({ nowMs: 14_999 });
    assert.deepEqual(beforeExpiry, combined.effects);
    const afterJuice = restored.loadTemporaryEffects({ nowMs: 15_000 });
    assert.deepEqual([...afterJuice.keys()], ["blueSkin"]);
    assert.equal(afterJuice.get("blueSkin").expiresAt, 3_610_000);
    assert.equal(restored.loadTemporaryEffects({ nowMs: 3_610_000 }).size, 0);
    const saved = readFileSync(join(directory, "temporary-effects.json"), "utf8");
    assert.throws(() => store.saveTemporaryEffects(new Map([["unknown", {}]])));
    assert.equal(readFileSync(join(directory, "temporary-effects.json"), "utf8"), saved);
    writeFileSync(join(directory, "temporary-effects.json"), '{"schema":2,"effects":[]}');
    assert.throws(() => restored.loadTemporaryEffects(), /save/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("temporary effect persistence validates duplicates and expired malformed records", () => {
  const good = { itemID: 196, power: "blueSkin", expiresAt: 3_610_000 };
  assert.deepEqual(temporaryEffectsToJSON(new Map([["blueSkin", good]])), { schema: 1, effects: [good] });
  for (const effects of [
    [good, good], [{ ...good, expiresAt: -1 }], [{ ...good, itemID: 99999 }],
    [{ ...good, power: "speedy" }], [{ ...good, extra: "field" }], [null],
  ]) assert.throws(() => temporaryEffectsFromJSON({ schema: 1, effects }, { nowMs: 4_000_000 }));
});
