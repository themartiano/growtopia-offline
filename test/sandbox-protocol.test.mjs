import assert from "node:assert/strict";
import test from "node:test";
import { buildItemLookup } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import {
  applyLocalBreakHit,
  applyBasicTileAction,
  applyDisplayBlockSelection,
  applyGrowSprayToSeed,
  applyWorldGrowSpray,
  applyTimedTilePunch,
  clearLocalBreakProgressAt,
  creditCreativeStack,
  creativeStackAmount,
  isClientInventorySafeItem,
  isTargetedGrowSprayItem,
  isWorldGrowSprayItem,
  isStockClientInventorySafeItem,
  localRequiredBreakHits,
  makeInventoryData,
  parseCreativeItemRequest,
  removeCreativeStack,
  sanitizeBasicWorld,
  toggleClassicChest,
} from "../src/sandbox-protocol.mjs";

test("non-instant block hits use sixth-durability and local Punch Damage", () => {
  const rock = { id: 10, breakDamage: 60, breakHits: 10 };
  assert.equal(localRequiredBreakHits(rock), 10);
  assert.equal(localRequiredBreakHits(rock, { blockDamage: 4 }), 6);
  assert.equal(localRequiredBreakHits({ breakDamage: 18 }, { blockDamage: 4 }), 2);
  assert.equal(localRequiredBreakHits(null), 1);
});

test("Fire Hose cannot damage blocks even with damage bonuses and does not refresh existing cracks", () => {
  const profile = { powers: ["fireHose", "diggersSpade", "poseidonsDiggerTrident"], blockDamage: 10_000 };
  for (const id of [2, 14, 10, 850, 1536]) {
    const block = { id, breakDamage: 18, restoreTime: 4 };
    assert.equal(localRequiredBreakHits(block, profile), Infinity);
    let progress = null;
    for (let hit = 0; hit < 100; hit++) {
      const result = applyLocalBreakHit(progress, block, profile, { nowMs: 1000 + hit });
      assert.equal(result.breaks, false);
      assert.equal(result.progress, null);
      progress = result.progress;
    }
  }
  const block = { id: 2, breakDamage: 18, restoreTime: 4 };
  const cracked = { damage: 12, lastHitAtMs: 1000 };
  assert.deepEqual(applyLocalBreakHit(cracked, block, profile, { nowMs: 3000 }), {
    breaks: false, progress: cracked, recovered: false,
  });
  assert.deepEqual(applyLocalBreakHit(cracked, block, profile, { nowMs: 5000 }), {
    breaks: false, progress: null, recovered: true,
  });
  assert.deepEqual(cracked, { damage: 12, lastHitAtMs: 1000 });
  assert.equal(applyLocalBreakHit(cracked, block, {}, { nowMs: 3000 }).breaks, true);
});

test("Digger's Spade one-hits only its description-audited dirt targets", () => {
  const profile = { powers: ["diggersSpade"] };
  assert.equal(localRequiredBreakHits({ id: 2, breakDamage: 42 }, profile), 1);
  assert.equal(localRequiredBreakHits({ id: 14, breakDamage: 30 }, profile), 1);
  assert.equal(localRequiredBreakHits({ id: 10, breakDamage: 60 }, profile), 10);

  const dirt = applyLocalBreakHit(
    null,
    { id: 2, breakDamage: 42 },
    profile,
    { nowMs: 1 },
  );
  assert.equal(dirt.breaks, true);
  assert.equal(dirt.progress, null);
});

test("Poseidon's Digger's Trident one-hits only its two audited ocean targets", () => {
  const profile = { powers: ["poseidonsDiggerTrident"] };
  assert.equal(localRequiredBreakHits({ id: 850, breakDamage: 18 }, profile), 1);
  assert.equal(localRequiredBreakHits({ id: 1536, breakDamage: 18 }, profile), 1);
  assert.equal(localRequiredBreakHits({ id: 2, breakDamage: 18 }, profile), 3);
  assert.equal(localRequiredBreakHits({ id: 14, breakDamage: 18 }, profile), 3);
  assert.equal(localRequiredBreakHits({ id: 10, breakDamage: 60 }, profile), 10);

  // Capabilities remain independent if malformed/custom state carries both.
  const combined = { powers: ["diggersSpade", "poseidonsDiggerTrident"] };
  assert.equal(localRequiredBreakHits({ id: 2, breakDamage: 18 }, combined), 1);
  assert.equal(localRequiredBreakHits({ id: 850, breakDamage: 18 }, combined), 1);
});

test("partial block damage heals after the catalogue inactivity window", () => {
  const rock = { breakDamage: 60, restoreTime: 5 };
  const first = applyLocalBreakHit(null, rock, {}, { nowMs: 1_000 });
  assert.deepEqual(first, {
    breaks: false,
    progress: { damage: 6, lastHitAtMs: 1_000 },
    recovered: false,
  });

  const continued = applyLocalBreakHit(first.progress, rock, {}, { nowMs: 5_999 });
  assert.deepEqual(continued, {
    breaks: false,
    progress: { damage: 12, lastHitAtMs: 5_999 },
    recovered: false,
  });

  assert.deepEqual(
    applyLocalBreakHit(continued.progress, rock, {}, { nowMs: 10_999 }),
    {
      breaks: false,
      progress: { damage: 6, lastHitAtMs: 10_999 },
      recovered: true,
    },
  );
});

test("block progress fails safe for invalid recovery data and clock rollback", () => {
  const rock = { breakDamage: 60, restoreTime: 0 };
  const previous = { damage: 24, lastHitAtMs: 9_000 };
  assert.deepEqual(
    applyLocalBreakHit(previous, rock, {}, { nowMs: 10_000 }),
    {
      breaks: false,
      progress: { damage: 6, lastHitAtMs: 10_000 },
      recovered: true,
    },
  );
  assert.deepEqual(
    applyLocalBreakHit(previous, { ...rock, restoreTime: 8 }, {}, { nowMs: 8_999 }),
    {
      breaks: false,
      progress: { damage: 6, lastHitAtMs: 8_999 },
      recovered: true,
    },
  );
});

test("raw break damage remains exact when Punch Damage changes mid-block", () => {
  const rock = { breakDamage: 60, restoreTime: 5 };
  let progress = null;
  for (let hit = 0; hit < 5; hit += 1) {
    progress = applyLocalBreakHit(progress?.progress, rock, {}, { nowMs: hit * 100 });
  }
  assert.equal(progress.progress.damage, 30);
  const buffed = applyLocalBreakHit(
    progress.progress,
    rock,
    { blockDamage: 4 },
    { nowMs: 500 },
  );
  assert.equal(buffed.breaks, false);
  assert.equal(buffed.progress.damage, 40);

  const second = applyLocalBreakHit(null, rock, { blockDamage: 4 }, { nowMs: 0 });
  const unbuffed = applyLocalBreakHit(second.progress, rock, {}, { nowMs: 100 });
  assert.equal(unbuffed.progress.damage, 16);
});

test("mutating one tile preserves unrelated partial block damage", () => {
  const progress = new Map([
    ["LAB:4,5:10,14", { damage: 30, lastHitAtMs: 1_000 }],
    ["LAB:6,5:2,14", { damage: 12, lastHitAtMs: 1_100 }],
    ["OTHER:4,5:10,14", { damage: 18, lastHitAtMs: 1_200 }],
  ]);
  assert.equal(clearLocalBreakProgressAt(progress, "LAB", 6, 5), 1);
  assert.deepEqual([...progress.keys()], [
    "LAB:4,5:10,14",
    "OTHER:4,5:10,14",
  ]);
});

const items = [
  { id: 0, name: "Blank", type: 17, maxAmount: 200 },
  { id: 2, name: "Dirt", type: 17, maxAmount: 200 },
  { id: 14, name: "Cave Background", type: 18, maxAmount: 200 },
  { id: 18, name: "Fist", type: 0, maxAmount: 0 },
  { id: 32, name: "Wrench", type: 1, maxAmount: 0 },
  { id: 242, name: "World Lock", type: 3, maxAmount: 200 },
  { id: 5814, name: "Guild Lock", type: 3, maxAmount: 200 },
  { id: 15794, name: "Slash 3", type: 8, maxAmount: 200 },
  { id: 6, name: "Main Door", type: 13, maxAmount: 200 },
  { id: 12, name: "Door", type: 2, maxAmount: 200 },
  { id: 12598, name: "CBOR Foreground", type: 17, maxAmount: 200 },
  { id: 2072, name: "Xenonite Crystal", type: 54, maxAmount: 200 },
  { id: 202, name: "Small Lock", type: 3, maxAmount: 200 },
  { id: 30, name: "Dungeon Door", type: 2, maxAmount: 200 },
  { id: 100, name: "Plain Type 6", type: 6, maxAmount: 200 },
  { id: 102, name: "Plain Type 22 Background", type: 22, maxAmount: 200 },
  { id: 3, name: "Dirt Seed", type: 19, maxAmount: 200, growTime: 31 },
  { id: 928, name: "Science Station", type: 38, maxAmount: 200, growTime: 43_200 },
  { id: 20, name: "Sign", type: 10, maxAmount: 200 },
  { id: 2946, name: "Display Block", type: 61, maxAmount: 200 },
  { id: 596, name: "Treasure Chest", type: 32, maxAmount: 200 },
  { id: 658, name: "Bulletin Board", type: 34, maxAmount: 200 },
  { id: 5318, name: "Winterfest Calendar - 2017", type: 38, maxAmount: 200 },
  { id: 1420, name: "Mannequin", type: 49, maxAmount: 200 },
  { id: 544, name: "Orange Portal", type: 26, maxAmount: 200 },
];
const lookup = buildItemLookup(items);

test("basic tile actions preserve layers and manage Door metadata", () => {
  const tile = { fg: 2, bg: 14, parent: 0, flags: 0 };
  assert.equal(applyBasicTileAction(tile, items[0]).changed, false);
  assert.deepEqual(tile, { fg: 2, bg: 14, parent: 0, flags: 0 });
  assert.equal(applyBasicTileAction(tile, items[4]).reason, "wrench");
  assert.deepEqual(tile, { fg: 2, bg: 14, parent: 0, flags: 0 });

  assert.equal(applyBasicTileAction(tile, items[9]).reason, "door");
  assert.equal(tile.fg, 12);
  assert.deepEqual(tile.extra, { label: "", destination: "", id: "", flags: 0 });
  const doorExtra = tile.extra;
  applyBasicTileAction(tile, items[2]);
  assert.equal(tile.bg, 14);
  assert.equal(tile.extra, doorExtra);

  assert.equal(applyBasicTileAction(tile, items[3]).reason, "fist");
  assert.deepEqual(tile, { fg: 0, bg: 14, parent: 0, flags: 0 });
  applyBasicTileAction(tile, items[3]);
  assert.deepEqual(tile, { fg: 0, bg: 0, parent: 0, flags: 0 });

  applyBasicTileAction(tile, items[1]);
  assert.deepEqual(tile, { fg: 2, bg: 0, parent: 0, flags: 0 });
  applyBasicTileAction(tile, items[2]);
  assert.deepEqual(tile, { fg: 2, bg: 14, parent: 0, flags: 0 });

  assert.equal(applyBasicTileAction(tile, items[12]).reason, "lock-needs-blank");
  assert.deepEqual(tile, { fg: 2, bg: 14, parent: 0, flags: 0 });
  assert.equal(applyBasicTileAction(tile, items[6]).reason, "needs-extra-data");
  assert.equal(applyBasicTileAction(tile, items[10]).supported, false);
});

test("uses the Door extra protocol for catalogue Door variants", () => {
  const tile = { fg: 0, bg: 14, parent: 0, flags: 0 };
  assert.equal(applyBasicTileAction(tile, items[13]).reason, "door");
  assert.equal(tile.fg, 30);
  assert.deepEqual(tile.extra, { label: "", destination: "", id: "", flags: 0 });
});

test("places and preserves audited type-26 portals with Door-extra framing", () => {
  const world = LocalWorld.create("PORTALMAP", 10, 10, { itemLookup: lookup });
  const tile = world.tileAt(2, 2);
  assert.equal(
    applyBasicTileAction(tile, items.at(-1), { world }).reason,
    "portal",
  );
  assert.deepEqual(tile.extra, {
    label: "",
    destination: "",
    id: "",
    flags: 0,
  });
  assert.equal(
    world.serializeTile(2, 2).toString("hex"),
    "200200000000010001000000",
  );
  assert.equal(sanitizeBasicWorld(world, lookup), 0);
});

test("supports the audited plain foreground and background families", () => {
  const tile = { fg: 0, bg: 0, parent: 0, flags: 0 };
  assert.equal(applyBasicTileAction(tile, items[14]).reason, "foreground");
  assert.equal(applyBasicTileAction(tile, items[15]).reason, "background");
  assert.deepEqual(tile, { fg: 100, bg: 102, parent: 0, flags: 0 });
});

test("normal mode protects Bedrock everywhere while admin mode can replace it", () => {
  const world = LocalWorld.create("BOUNDARYACTION", 10, 10, {
    itemLookup: lookup,
  });
  const bedrock = { id: 8, name: "Bedrock", type: 15, maxAmount: 200 };
  const bottom = world.tileAt(4, 9);
  assert.deepEqual(applyBasicTileAction(bottom, items[1], { world }), {
    changed: false,
    supported: false,
    reason: "bedrock-permanent",
  });
  assert.equal(
    applyBasicTileAction(bottom, items[9], { world }).reason,
    "bedrock-permanent",
  );
  assert.equal(
    applyBasicTileAction(bottom, items[3], { world }).reason,
    "bedrock-permanent",
  );
  assert.equal(applyBasicTileAction(bottom, items[2], { world }).reason, "background");
  assert.deepEqual(bottom, { fg: 8, bg: 14, parent: 0, flags: 0 });

  const creative = world.tileAt(4, 2);
  assert.equal(
    applyBasicTileAction(creative, bedrock, { world }).reason,
    "foreground",
  );
  assert.equal(applyBasicTileAction(creative, items[1], { world }).reason, "bedrock-permanent");
  assert.equal(creative.fg, 8);
  assert.equal(applyBasicTileAction(creative, items[3], { world }).reason, "bedrock-permanent");
  assert.equal(applyBasicTileAction(creative, items[1], { world, allowProtectedEdits: true }).reason, "foreground");
  applyBasicTileAction(creative, bedrock, { world });
  assert.equal(applyBasicTileAction(creative, items[3], { world, allowProtectedEdits: true }).reason, "fist");
  assert.equal(creative.fg, 0);
});

test("normal mode protects the Main Door while admin mode can remove it", () => {
  const world = LocalWorld.create("DOORPROTECTION", 10, 10, { itemLookup: lookup });
  const door = world.tiles.find(tile => tile.fg === 6);
  assert.ok(door);
  assert.equal(applyBasicTileAction(door, items[3], { world }).reason, "main-door-protected");
  assert.equal(door.fg, 6);
  assert.equal(applyBasicTileAction(door, items[3], { world, allowProtectedEdits: true }).reason, "fist");
  assert.equal(door.fg, 0);
});

test("world sanitization repairs a previously overwritten bottom boundary", () => {
  const world = LocalWorld.create("BOUNDARY", 10, 10, { itemLookup: lookup });
  Object.assign(world.tileAt(4, 9), {
    fg: 12,
    parent: 22,
    flags: 0x80,
    extra: { label: "old", destination: "", id: "", flags: 0 },
  });
  assert.ok(sanitizeBasicWorld(world, lookup) >= 1);
  assert.deepEqual(world.tileAt(4, 9), {
    fg: 8,
    bg: 14,
    parent: 0,
    flags: 0,
  });
});

test("allows one World Lock per local world and keeps it parentless", () => {
  const first = { fg: 0, bg: 14, parent: 0, flags: 0 };
  const second = { fg: 0, bg: 14, parent: 0, flags: 0 };
  const world = { tiles: [first, second] };
  assert.equal(applyBasicTileAction(first, items[5], { world }).reason, "world-lock");
  assert.equal(first.fg, 242);
  assert.equal(first.parent, 0);
  assert.equal(first.extra.ownerUserID, 1);
  assert.deepEqual(first.extra.accessIDs, []);

  const refused = applyBasicTileAction(second, items[5], { world });
  assert.deepEqual(refused, {
    changed: false,
    supported: false,
    reason: "world-lock-exists",
  });
  assert.deepEqual(second, { fg: 0, bg: 14, parent: 0, flags: 0 });
});

test("supports multiple separated area locks with bounded child-parent expansion", () => {
  const world = LocalWorld.create("AREAS");
  const first = world.tileAt(5, 4);
  const second = world.tileAt(30, 4);
  const firstResult = applyBasicTileAction(first, items[12], { world });
  const secondResult = applyBasicTileAction(second, items[12], { world });
  assert.equal(firstResult.reason, "area-lock");
  assert.equal(secondResult.reason, "area-lock");
  assert.equal(firstResult.lockedTileIndices.length, 10);
  assert.equal(secondResult.lockedTileIndices.length, 10);
  assert.equal(first.parent, 0);
  assert.equal(second.parent, 0);
  assert.equal(first.extra.ownerUserID, 1);
  assert.equal(second.extra.ownerUserID, 1);
  const firstIndex = world.tiles.indexOf(first);
  const secondIndex = world.tiles.indexOf(second);
  assert.ok(firstResult.lockedTileIndices.every((index) => world.tiles[index].parent === firstIndex));
  assert.ok(secondResult.lockedTileIndices.every((index) => world.tiles[index].parent === secondIndex));
});

test("allows one Xenonite Crystal per world with exact persisted policy bytes", () => {
  const first = { fg: 0, bg: 14, parent: 0, flags: 0 };
  const second = { fg: 0, bg: 14, parent: 0, flags: 0 };
  const world = { tiles: [first, second] };
  assert.equal(applyBasicTileAction(first, items[11], { world }).reason, "xenonite");
  assert.deepEqual(first.extra, { flags: 0, flags2: 0 });
  assert.equal(
    applyBasicTileAction(second, items[11], { world }).reason,
    "xenonite-exists",
  );
});

test("places seeds and providers with persistent local timer metadata", () => {
  const nowMs = 1_234_000;
  const seed = { fg: 0, bg: 14, parent: 0, flags: 0 };
  const provider = { fg: 0, bg: 14, parent: 0, flags: 0 };
  assert.equal(
    applyBasicTileAction(seed, items[16], { nowMs }).reason,
    "seed",
  );
  assert.deepEqual(seed, {
    fg: 3,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  });
  assert.equal(
    applyBasicTileAction(provider, items[17], { nowMs }).reason,
    "provider",
  );
  assert.deepEqual(provider.extra, { kind: "provider", placedAtMs: nowMs });
});

test("harvests mature seeds and preserves providers without a reward implementation", () => {
  const placedAtMs = 1_000;
  const seed = {
    fg: 3,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  };
  assert.deepEqual(
    applyTimedTilePunch(seed, items[16], { nowMs: placedAtMs + 30_000 }),
    {
      handled: true,
      changed: false,
      supported: true,
      reason: "seed-growing",
      remainingSeconds: 1,
    },
  );
  assert.equal(
    applyTimedTilePunch(seed, items[16], {
      nowMs: placedAtMs + 31_000,
      acceptSeedReward: () => ({ accepted: true, changed: false, credited: 0 }),
    }).reason,
    "seed-harvested",
  );
  assert.deepEqual(seed, { fg: 0, bg: 14, parent: 0, flags: 0 });

  const provider = {
    fg: 928,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: { kind: "provider", placedAtMs },
  };
  assert.equal(
    applyTimedTilePunch(provider, items[17], {
      nowMs: placedAtMs + 43_199_000,
    }).reason,
    "provider-charging",
  );
  const collectedAtMs = placedAtMs + 43_200_000;
  assert.equal(
    applyTimedTilePunch(provider, items[17], { nowMs: collectedAtMs }).reason,
    "provider-reward-unsupported",
  );
  assert.deepEqual(provider.extra, {
    kind: "provider",
    placedAtMs,
  });
});

test("mature tree reward admission is atomic and leaves rejected trees intact", () => {
  const placedAtMs = 1_000;
  const makeSeed = () => ({
    fg: 3,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  });
  const inventory = new Map([[2, 10]]);
  const missingHandler = makeSeed();
  assert.equal(
    applyTimedTilePunch(missingHandler, items[16], {
      nowMs: placedAtMs + 31_000,
    }).rewardReason,
    "reward-handler-missing",
  );
  assert.equal(missingHandler.fg, 3);

  const accepted = makeSeed();
  const harvest = applyTimedTilePunch(accepted, items[16], {
    nowMs: placedAtMs + 31_000,
    acceptSeedReward: ({ itemID, amount }) => creditCreativeStack(
      inventory,
      lookup.byID.get(itemID),
      amount,
    ),
  });
  assert.equal(harvest.reason, "seed-harvested");
  assert.equal(inventory.get(2), 13);
  assert.equal(accepted.fg, 0);

  const fullInventory = new Map([[2, 199]]);
  const rejected = makeSeed();
  const refusal = applyTimedTilePunch(rejected, items[16], {
    nowMs: placedAtMs + 31_000,
    acceptSeedReward: ({ itemID, amount }) => creditCreativeStack(
      fullInventory,
      lookup.byID.get(itemID),
      amount,
    ),
  });
  assert.equal(refusal.reason, "seed-reward-rejected");
  assert.equal(refusal.rewardReason, "stack-full");
  assert.equal(fullInventory.get(2), 199);
  assert.equal(rejected.fg, 3);
  assert.equal(rejected.extra.kind, "seed");
});

test("Grow Spray advances only a planted seed by exactly one hour", () => {
  const nowMs = 10_000_000;
  const seed = {
    fg: 3,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs - 10_000,
      fruitCount: 3,
      willSpawnSeed: true,
    },
  };
  const result = applyGrowSprayToSeed(seed, items[16], { nowMs });
  assert.equal(result.reason, "grow-spray-applied");
  assert.equal(seed.extra.placedAtMs, nowMs - 10_000 - 3_600_000);
  assert.equal(seed.extra.fruitCount, 3);
  assert.equal(seed.extra.willSpawnSeed, true);

  const dirt = { fg: 2, bg: 14, parent: 0, flags: 0 };
  assert.equal(
    applyGrowSprayToSeed(dirt, items[1], { nowMs }).reason,
    "grow-spray-needs-seed",
  );
  assert.deepEqual(dirt, { fg: 2, bg: 14, parent: 0, flags: 0 });

  const mature = {
    fg: 3,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: {
      kind: "seed",
      placedAtMs: nowMs - 31_000,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  };
  assert.equal(
    applyGrowSprayToSeed(mature, items[16], { nowMs }).reason,
    "tree-already-mature",
  );
  assert.equal(mature.extra.placedAtMs, nowMs - 31_000);
});

test("targeted Grow Spray variants apply their pinned one-hour, day, and 30-day caps", () => {
  const nowMs = 40 * 24 * 60 * 60 * 1_000;
  for (const [sprayItemID, advanceMs] of [
    [10_672, 60 * 60 * 1_000],
    [1778, 24 * 60 * 60 * 1_000],
    [1062, 30 * 24 * 60 * 60 * 1_000],
  ]) {
    const tile = {
      fg: 3,
      extra: {
        kind: "seed",
        placedAtMs: nowMs - 10_000,
        fruitCount: 4,
        willSpawnSeed: true,
      },
    };
    const longTree = { ...items[16], growTime: 60 * 24 * 60 * 60 };
    const result = applyGrowSprayToSeed(tile, longTree, {
      nowMs,
      sprayItemID,
    });
    assert.equal(result.reason, "grow-spray-applied");
    assert.equal(result.advanceMs, advanceMs);
    assert.equal(tile.extra.placedAtMs, nowMs - 10_000 - advanceMs);
    assert.equal(tile.extra.fruitCount, 4);
    assert.equal(tile.extra.willSpawnSeed, true);
  }

  const unchanged = {
    fg: 3,
    extra: { kind: "seed", placedAtMs: nowMs - 10_000 },
  };
  assert.equal(
    applyGrowSprayToSeed(unchanged, items[16], {
      nowMs,
      sprayItemID: 999,
    }).reason,
    "not-targeted-grow-spray",
  );
  assert.equal(unchanged.extra.placedAtMs, nowMs - 10_000);

  assert.equal(isTargetedGrowSprayItem({ id: 228 }), true);
  assert.equal(isTargetedGrowSprayItem({ id: 10_672 }), true);
  assert.equal(isTargetedGrowSprayItem({ id: 12_600 }), false);
  assert.equal(isWorldGrowSprayItem({ id: 12_600 }), true);
  assert.equal(isWorldGrowSprayItem({ id: 13_574 }), true);
});

test("world Grow Sprays advance every immature tree without touching mature trees", () => {
  const nowMs = 100_000;
  const sprayLookup = {
    byID: new Map(lookup.byID),
  };
  sprayLookup.byID.set(3, { ...items[16], growTime: 1_000_000 });
  sprayLookup.byID.set(5, { id: 5, type: 19, growTime: 31 });
  const world = LocalWorld.create("WORLDSPRAY", 10, 10, {
    itemLookup: sprayLookup,
  });
  Object.assign(world.tileAt(1, 1), {
    fg: 3,
    extra: { kind: "seed", placedAtMs: 95_000, fruitCount: 3 },
  });
  Object.assign(world.tileAt(2, 1), {
    fg: 3,
    extra: { kind: "seed", placedAtMs: 0, fruitCount: 3 },
  });
  Object.assign(world.tileAt(3, 1), {
    fg: 5,
    extra: { kind: "seed", placedAtMs: nowMs - 31_000, fruitCount: 3 },
  });

  const result = applyWorldGrowSpray(world, sprayLookup, 13_574, { nowMs });
  assert.equal(result.reason, "world-grow-spray-applied");
  assert.equal(result.growingTreeCount, 2);
  assert.deepEqual(result.changedTileIndices, [11]);
  assert.equal(world.tileAt(1, 1).extra.placedAtMs, 0);
  assert.equal(world.tileAt(2, 1).extra.placedAtMs, 0);
  assert.equal(world.tileAt(3, 1).extra.placedAtMs, nowMs - 31_000);

  assert.equal(
    applyWorldGrowSpray(world, sprayLookup, 12_600, { nowMs }).reason,
    "world-grow-spray-saturated",
  );
  assert.equal(
    applyWorldGrowSpray(world, sprayLookup, 999, { nowMs }).reason,
    "not-world-grow-spray",
  );
});

test("places Signs and Display Blocks with exact local metadata", () => {
  const sign = { fg: 0, bg: 14, parent: 0, flags: 0 };
  const display = { fg: 0, bg: 14, parent: 0, flags: 0 };
  assert.equal(applyBasicTileAction(sign, items[18]).reason, "sign");
  assert.deepEqual(sign.extra, { text: "" });
  assert.equal(
    applyBasicTileAction(display, items[19]).reason,
    "display-block",
  );
  assert.deepEqual(display.extra, { displayedItemID: 0 });
  assert.equal(applyDisplayBlockSelection(display, items[1]).reason, "display-item");
  assert.deepEqual(display.extra, { displayedItemID: 2 });
  assert.equal(
    applyDisplayBlockSelection(display, items[5]).reason,
    "display-item-rejected",
  );
});

test("places local Bulletins but rejects unaudited provider variants", () => {
  const bulletin = { fg: 0, bg: 14, parent: 0, flags: 0 };
  assert.equal(applyBasicTileAction(bulletin, items[21]).reason, "bulletin");
  assert.deepEqual(bulletin.extra, { posts: [] });

  const calendar = { fg: 0, bg: 14, parent: 0, flags: 0 };
  assert.equal(
    applyBasicTileAction(calendar, items[22]).reason,
    "needs-extra-data",
  );
  assert.deepEqual(calendar, { fg: 0, bg: 14, parent: 0, flags: 0 });
});

test("places an empty Mannequin with the exact safe clothing layout", () => {
  const mannequin = { fg: 0, bg: 14, parent: 0, flags: 0 };
  assert.equal(applyBasicTileAction(mannequin, items[23]).reason, "mannequin");
  assert.deepEqual(mannequin.extra, {
    label: "",
    flags: 0,
    hairColor: 0xffff_ffff,
    clothing: Array(9).fill(0),
  });
});

test("classic chest punching toggles only the on/off tile flag", () => {
  const chest = { fg: 0, bg: 14, parent: 0, flags: 0 };
  assert.equal(applyBasicTileAction(chest, items[20]).reason, "classic-chest");
  assert.equal(toggleClassicChest(chest, items[20]).reason, "chest-opened");
  assert.equal(chest.flags, 0x40);
  assert.equal(toggleClassicChest(chest, items[20]).reason, "chest-closed");
  assert.deepEqual(chest, { fg: 596, bg: 14, parent: 0, flags: 0 });
});

test("creative item parsing preserves numeric item names and supports amounts", () => {
  assert.deepEqual(parseCreativeItemRequest("Slash 3", lookup), {
    item: items[7],
    amount: 200,
  });
  assert.deepEqual(parseCreativeItemRequest("Slash 3 20", lookup), {
    item: items[7],
    amount: 20,
  });
  assert.deepEqual(parseCreativeItemRequest("2 50", lookup), {
    item: items[1],
    amount: 50,
  });
});

test("creative inventory rejects unsupported records and forces tools to one", () => {
  assert.equal(isClientInventorySafeItem(items[6]), false);
  assert.equal(creativeStackAmount(items[3], 200), 1);
  assert.equal(creativeStackAmount(items[4], 200), 1);
  const data = makeInventoryData(
    new Map([[18, 200], [32, 100], [2, 50], [5814, 10]]),
    lookup,
    500,
    [2],
  );
  assert.equal(data.readUInt16LE(5), 3);
  assert.equal(data.readUInt8(9), 1);
  assert.equal(data.readUInt8(13), 1);
  assert.equal(data.readUInt8(17), 50);
  assert.equal(data.readUInt8(18), 1);
});

test("creative stacks can be removed without losing tools or equipped items", () => {
  const inventory = new Map([
    [18, 1],
    [32, 1],
    [2, 200],
    [156, 1],
  ]);
  assert.deepEqual(removeCreativeStack(inventory, 2), {
    accepted: true,
    changed: true,
    reason: "item-removed",
  });
  assert.equal(inventory.has(2), false);
  assert.equal(removeCreativeStack(inventory, 18).reason, "protected-item");
  assert.equal(
    removeCreativeStack(inventory, 156, {
      protectedItemIDs: new Set([18, 32, 156]),
    }).reason,
    "protected-item",
  );
  assert.equal(removeCreativeStack(inventory, 10).reason, "item-not-present");
});

test("exact-hash inventory patch unlocks valid IDs while retaining stock audit", () => {
  const item = (id, flags2 = 0, maxAmount = 200) => ({
    id,
    flags2,
    maxAmount,
  });

  assert.equal(isClientInventorySafeItem(item(2)), true);
  assert.equal(isClientInventorySafeItem(item(9)), true); // Bedrock Seed
  assert.equal(isClientInventorySafeItem(item(1508)), true); // compiled deny list
  assert.equal(isClientInventorySafeItem(item(5814)), false); // Guild Lock
  assert.equal(isClientInventorySafeItem(item(156, 1 << 18)), true);
  assert.equal(isClientInventorySafeItem(item(156, 1 << 19)), true);
  assert.equal(isClientInventorySafeItem(item(156, 1 << 20)), true);
  assert.equal(isClientInventorySafeItem(item(156, 1 << 21)), true);
  assert.equal(isClientInventorySafeItem(item(980, 0, 0)), false);
  assert.equal(isClientInventorySafeItem(item(18, 0, 0)), true);
  assert.equal(isClientInventorySafeItem(item(0)), false);
  assert.equal(isClientInventorySafeItem(item(15_796)), false);
  assert.equal(isStockClientInventorySafeItem(item(9)), false);
  assert.equal(isStockClientInventorySafeItem(item(1508)), false);
  assert.equal(isStockClientInventorySafeItem(item(156, 1 << 19)), false);
  assert.equal(isStockClientInventorySafeItem(item(2)), true);

  const patchedLookup = {
    byID: new Map([
      [9, item(9)],
      [5814, item(5814)],
    ]),
  };
  const data = makeInventoryData(
    new Map([[9, 25], [5814, 10]]),
    patchedLookup,
  );
  assert.equal(data.readUInt16LE(5), 1);
  assert.equal(data.readUInt16LE(7), 9);
  assert.equal(data.readUInt8(9), 25);
});

test("world sanitizer preserves supported extras and removes duplicates", () => {
  const world = {
    tiles: [
      { fg: 242, bg: 14, parent: 0, flags: 0 },
      { fg: 242, bg: 14, parent: 99, flags: 0xffff },
      {
        fg: 12,
        bg: 14,
        parent: 0,
        flags: 0,
        extra: { label: "LAB", destination: "lab:entry", id: "home", flags: 8 },
      },
      { fg: 2, bg: 242, parent: 99, flags: 3, extra: { unsafe: true } },
    ],
  };
  assert.equal(sanitizeBasicWorld(world, lookup), 4);
  assert.equal(world.tiles[0].fg, 242);
  assert.equal(world.tiles[0].extra.ownerUserID, 1);
  assert.deepEqual(world.tiles[1], { fg: 0, bg: 14, parent: 0, flags: 0x400 });
  assert.deepEqual(world.tiles[2].extra, {
    label: "LAB",
    destination: "LAB:ENTRY",
    id: "HOME",
    flags: 8,
  });
  assert.deepEqual(world.tiles[3], { fg: 2, bg: 0, parent: 0, flags: 0 });
});

test("world sanitizer clears Guild Lock instead of emitting its missing guild tail", () => {
  const world = {
    tiles: [
      {
        fg: 5814,
        bg: 14,
        parent: 0,
        flags: 1,
        extra: { ownerUserID: 1, accessIDs: [] },
      },
    ],
  };
  assert.equal(sanitizeBasicWorld(world, lookup), 1);
  assert.deepEqual(world.tiles[0], {
    fg: 0,
    bg: 14,
    parent: 0,
    flags: 0,
  });
});

test("world sanitizer repairs missing seed/provider timers without dropping tiles", () => {
  const nowMs = 9_876_000;
  const world = {
    tiles: [
      { fg: 3, bg: 14, parent: 0, flags: 0xffff },
      {
        fg: 928,
        bg: 14,
        parent: 7,
        flags: 1,
        extra: { kind: "provider", placedAtMs: 1_000 },
      },
    ],
  };
  assert.equal(sanitizeBasicWorld(world, lookup, { nowMs }), 2);
  assert.deepEqual(world.tiles[0], {
    fg: 3,
    bg: 14,
    parent: 0,
    flags: 0xe400,
    extra: {
      kind: "seed",
      placedAtMs: nowMs,
      fruitCount: 3,
      willSpawnSeed: false,
    },
  });
  assert.deepEqual(world.tiles[1], {
    fg: 928,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: { kind: "provider", placedAtMs: 1_000 },
  });
});

test("world sanitizer preserves Sign, Display Block, and classic chest state", () => {
  const world = {
    tiles: [
      { fg: 20, bg: 14, parent: 4, flags: 3, extra: { text: "A|B" } },
      { fg: 2946, bg: 14, parent: 0, flags: 0, extra: { displayedItemID: 2 } },
      { fg: 596, bg: 14, parent: 8, flags: 0xffff, extra: { bad: true } },
    ],
  };
  assert.equal(sanitizeBasicWorld(world, lookup), 2);
  assert.deepEqual(world.tiles[0], {
    fg: 20,
    bg: 14,
    parent: 0,
    flags: 0,
    extra: { text: "A B" },
  });
  assert.deepEqual(world.tiles[1].extra, { displayedItemID: 2 });
  assert.deepEqual(world.tiles[2], {
    fg: 596,
    bg: 14,
    parent: 0,
    flags: 0xec40,
  });
});

test("world sanitizer clears an unmapped Display Block item ID", () => {
  const world = {
    tiles: [
      {
        fg: 2946,
        bg: 14,
        parent: 0,
        flags: 0,
        extra: { displayedItemID: 0xffff },
      },
    ],
  };
  assert.equal(sanitizeBasicWorld(world, lookup), 1);
  assert.deepEqual(world.tiles[0].extra, { displayedItemID: 0 });
});

test("world sanitizer preserves Bulletins and removes excluded provider variants", () => {
  const world = {
    tiles: [
      {
        fg: 658,
        bg: 14,
        parent: 0,
        flags: 0,
        extra: {
          posts: [{ author: "Local", message: "Hello" }],
        },
      },
      {
        fg: 5318,
        bg: 14,
        parent: 0,
        flags: 1,
        extra: { kind: "provider", placedAtMs: 0 },
      },
    ],
  };
  assert.equal(sanitizeBasicWorld(world, lookup), 1);
  assert.deepEqual(world.tiles[0].extra, {
    posts: [{ author: "Local", message: "Hello" }],
  });
  assert.deepEqual(world.tiles[1], {
    fg: 0,
    bg: 14,
    parent: 0,
    flags: 0,
  });
});

test("every positive catalogue hardness byte follows wiki fist/Pickaxe rounding through actual damage accumulation", () => {
  // Module:Item revision 248453 renders ceil(hardness/6) and ceil(hardness/8).
  // Exhaust all possible serialized hardness values, including nonmultiples.
  for (let hardness=1;hardness<=255;hardness++) {
    for (const bonus of [0,2]) {
      const expected=Math.ceil(hardness/(6+bonus));
      const item={breakDamage:hardness,restoreTime:8};
      assert.equal(localRequiredBreakHits(item,{blockDamage:bonus}),expected);
      let progress=null;
      for(let n=1;n<=expected;n++) {
        const hit=applyLocalBreakHit(progress,item,{blockDamage:bonus},{nowMs:1000+n});
        assert.equal(hit.breaks,n===expected,`hardness ${hardness}, bonus ${bonus}, hit ${n}`);
        progress=hit.progress;
      }
    }
  }
});
