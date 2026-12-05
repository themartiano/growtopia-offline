import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import { applyGivingTreeAction, GIVING_TREE_CHARGE_SECONDS, isGivingTreeItem, sanitizeGivingTreeExtra, serializeGivingTreeExtra } from "../src/giving-tree-extra.mjs";
import { createLocalEventState, localEventSnapshot, parseLocalEventCommand, stageLocalEventCommand } from "../src/local-events.mjs";
import { REFERENCE_APP } from "./fixtures.mjs";

const catalogue = decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)));
const itemLookup = buildItemLookup(catalogue.items);
const item = (id) => itemLookup.byID.get(id);
const PLANTED = 1_700_000_000_000;

test("Giving Tree and decorations match the sole pinned type-67 item and descriptions", () => {
  assert.deepEqual(catalogue.items.filter(isGivingTreeItem).map(({ id, type, name }) => ({ id, type, name })), [
    { id: 3200, type: 67, name: "Giving Tree" },
  ]);
  assert.match(item(3200).description, /every 4 hours.*Winterfest/u);
  assert.match(item(3204).description, /up to 100 decorations/u);
  assert.equal(item(3204).type, 8);
  assert.equal(GIVING_TREE_CHARGE_SECONDS, 14_400);
});

test("Giving Tree uses discriminator 28, zero lifecycle flags, elapsed age and decoration byte", () => {
  assert.equal(serializeGivingTreeExtra({ placedAtMs: PLANTED, decorations: 100 }, { nowMs: PLANTED + 14_400_000 }).toString("hex"), "1c004038000064");
  assert.equal(serializeGivingTreeExtra({ placedAtMs: PLANTED }, { nowMs: PLANTED - 1 }).readUInt32LE(2), 0);
  assert.deepEqual(sanitizeGivingTreeExtra({ placedAtMs: -1, decorations: 101, flags: 255 }, { nowMs: PLANTED }), {
    kind: "giving-tree", placedAtMs: PLANTED, decorations: 0,
  });
  const world = LocalWorld.create("GIVINGTREE", 10, 10, { itemLookup });
  const tile = world.tileAt(2, 2);
  assert.equal(applyBasicTileAction(tile, item(3200), { world, nowMs: PLANTED }).reason, "giving-tree");
  assert.equal(world.serializeTile(2, 2, { nowMs: PLANTED }).toString("hex"), "800c0000000001001c000000000000");
  assert.equal(sanitizeBasicWorld(world, itemLookup, { nowMs: PLANTED }), 0);
});

test("WinterFest gates decoration, caps it at 100, and preserves mature reward state", () => {
  const tile = { fg: 3200, bg: 14, parent: 7, flags: 32, extra: { kind: "giving-tree", placedAtMs: PLANTED, decorations: 0 } };
  const before = structuredClone(tile);
  assert.equal(applyGivingTreeAction(tile, item(3204), { nowMs: PLANTED }).reason, "giving-tree-out-of-season");
  assert.deepEqual(tile, before);
  const events = stageLocalEventCommand(createLocalEventState(), parseLocalEventCommand("winterfest start", PLANTED));
  const activeAt = (nowMs) => localEventSnapshot(events, nowMs).find((event) => event.id === "winterfest").active;
  for (let count = 1; count <= 100; count += 1) {
    const result = applyGivingTreeAction(tile, item(3204), { winterfestActive: activeAt(PLANTED), nowMs: PLANTED });
    assert.equal(result.changed, true);
    assert.equal(result.decorations, count);
  }
  assert.equal(applyGivingTreeAction(tile, item(3204), { winterfestActive: true, nowMs: PLANTED }).reason, "giving-tree-fully-decorated");
  assert.equal(tile.bg, 14);
  assert.equal(tile.parent, 7);
  assert.equal(tile.flags, 32);
  const decorated = structuredClone(tile);
  assert.equal(applyGivingTreeAction(tile, item(18), { winterfestActive: true, nowMs: PLANTED + 14_399_999 }).remainingSeconds, 1);
  assert.equal(applyGivingTreeAction(tile, item(18), { winterfestActive: true, nowMs: PLANTED + 14_400_000 }).reason, "giving-tree-reward-unsupported");
  assert.deepEqual(tile, decorated);
  const ended = events.events.winterfest.endMs;
  assert.equal(applyGivingTreeAction(tile, item(18), { winterfestActive: activeAt(ended), nowMs: ended }).reason, "giving-tree-out-of-season");
});

test("Giving Tree decorations and age survive a real store reload", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-giving-tree-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup });
    const world = store.loadWorld("GIVINGRELOAD");
    applyBasicTileAction(world.tileAt(2, 2), item(3200), { world, nowMs: PLANTED });
    applyGivingTreeAction(world.tileAt(2, 2), item(3204), { winterfestActive: true, nowMs: PLANTED });
    store.saveWorld(world);
    const restored = new LocalSandboxStore(directory, { itemLookup }).loadWorld("GIVINGRELOAD");
    assert.deepEqual(restored.tileAt(2, 2).extra, { kind: "giving-tree", placedAtMs: PLANTED, decorations: 1 });
    const wire = restored.serializeTile(2, 2, { nowMs: PLANTED + 14_400_000 });
    assert.equal(wire.length, 15);
    assert.equal(wire.readUInt32LE(10), 14_400);
    assert.equal(wire[14], 1);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

const EXECUTABLE = `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test("exact private client pins Giving Tree constructor and codec dispatch", { skip: !existsSync(EXECUTABLE) }, () => {
  const binary = readFileSync(EXECUTABLE);
  assert.equal(createHash("sha256").update(binary).digest("hex"), "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4");
  let arm;
  for (let index = 0; index < binary.readUInt32BE(4); index += 1) {
    const offset = 8 + index * 20;
    if (binary.readUInt32BE(offset) === 0x0100000c) arm = binary.subarray(binary.readUInt32BE(offset + 8), binary.readUInt32BE(offset + 8) + binary.readUInt32BE(offset + 12));
  }
  assert.ok(arm);
  assert.equal(0xaa3ac0 + 4 * arm.readUInt16LE(0x12be3e2 + (67 - 2) * 2), 0xaa40d4);
  assert.equal(0xaa01f8 + 4 * arm.readUInt16LE(0x12be340 + (28 - 1) * 2), 0xaa0b90);
  assert.equal(arm.subarray(0xaa40d4, 0xaa40f8).toString("hex"), "88038052682200397fdfe097e9f6e3974dfae397607e0b297f2600397f82013973000014");
  assert.equal(arm.subarray(0xaa0b90, 0xaa0bd0).toString("hex"), "f56100b488260091690280b9a902098bdf0200710a11899a2811889a4901403909010039680240b908050011680200b996790034895e40b9a9ca28b85b050014");
  assert.equal(arm.subarray(0xaa2138, 0xaa2160).toString("hex"), "680240b908110011680200b989820191a8c2288bdf0200712a11889a0811899a4901403909010039");
  assert.equal(arm.subarray(0xa8fd04, 0xa8fd10).toString("hex"), "c83e40f900814139a0050034");
});
