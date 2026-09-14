import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import { applyTileFinish, PAINT_BUCKET_FLAGS, TILE_FLAG_GLUED, TILE_PAINT_MASK } from "../src/tile-finishes.mjs";

const { items } = decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)));
const lookup = buildItemLookup(items);
const item = (id) => lookup.byID.get(id);
const paint = (tile, id) => applyTileFinish(tile, item(id), { equippedHandItem: item(3494) });

test("glue and all eight paint/varnish items match the pinned catalogue", () => {
  assert.equal(item(1866).name, "Block Glue");
  assert.match(item(1866).description, /Use glue again to remove it/u);
  assert.equal(item(3494).name, "Paintbrush");
  assert.equal(item(3494).bodyPart, 5);
  assert.deepEqual(Object.keys(PAINT_BUCKET_FLAGS).map((id) => item(Number(id)).name), ["Red", "Yellow", "Green", "Aqua", "Blue", "Purple", "Charcoal", "Varnish"].map((name) => `Paint Bucket - ${name}`));
  for (const id of Object.keys(PAINT_BUCKET_FLAGS)) {
    assert.equal(item(Number(id)).type, 8);
    assert.match(item(Number(id)).description, /paintbrush/u);
  }
});

test("glue toggles one flag and preserves tile contents, ownership, facing, and paint", () => {
  const tile = { fg: 20, bg: 14, flags: 0xa0a0, parent: 202, extra: { kind: "sign", text: "Keep me" } };
  const original = structuredClone(tile);
  assert.equal(paint(tile, 1866).reason, "block-glued");
  assert.deepEqual(tile, { ...original, flags: original.flags | TILE_FLAG_GLUED });
  assert.equal(paint(tile, 1866).reason, "block-unglued");
  assert.deepEqual(tile, original);
  for (const target of [{ fg: 0, bg: 0, flags: 0 }, { fg: 0, bg: 14, flags: 0 }, { fg: 3, bg: 0, flags: 0 }]) {
    const before = structuredClone(target);
    assert.equal(paint(target, 1866).changed, false);
    assert.deepEqual(target, before);
  }
});

test("paint requires the exact hand tool, accumulates channels, and varnish clears only paint", () => {
  for (const [id, expected] of Object.entries(PAINT_BUCKET_FLAGS)) {
    const tile = { fg: 2, bg: 14, flags: 0x08a0, parent: 9 };
    const original = structuredClone(tile);
    assert.equal(applyTileFinish(tile, item(Number(id))).reason, "paintbrush-required");
    assert.deepEqual(tile, original);
    paint(tile, Number(id));
    assert.equal(tile.flags, original.flags | expected);
    assert.equal(tile.parent, 9);
    assert.equal(tile.bg, 14);
  }
  const tile = { fg: 2, bg: 0, flags: 0x0820 };
  paint(tile, 3478);
  paint(tile, 3486);
  assert.equal(tile.flags, 0xa820);
  assert.equal(paint(tile, 3486).changed, false);
  paint(tile, 3492);
  assert.equal(tile.flags, 0x0820);
  assert.equal(paint(tile, 3492).changed, false);
  assert.equal(applyTileFinish(tile, item(3478), { equippedHandItem: { ...item(3494), bodyPart: 0 } }).changed, false);
  const background = { fg: 0, bg: 14, flags: 0 };
  assert.equal(paint(background, 3482).changed, true);
  assert.equal(background.flags, 0x4000);
  for (const invalid of [{ fg: -1, bg: 0, flags: 0 }, { fg: 2, bg: 0.5, flags: 0 }, { fg: 2, bg: 0, flags: 65536 }]) {
    const before = structuredClone(invalid);
    assert.equal(paint(invalid, 3478).reason, "invalid-tile");
    assert.deepEqual(invalid, before);
  }
});

test("tile finishes survive sanitization, wire encoding, and disk reload; failed saves leave live state intact", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-tile-finish-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup: lookup });
    const world = store.loadWorld("PAINT");
    applyBasicTileAction(world.tileAt(3, 3), item(2), { world });
    store.saveWorld(world);
    const after = LocalWorld.fromJSON(structuredClone(world.toJSON()), { itemLookup: lookup });
    paint(after.tileAt(3, 3), 1866);
    paint(after.tileAt(3, 3), 3478);
    paint(after.tileAt(3, 3), 3486);
    assert.equal(sanitizeBasicWorld(after, lookup), 0);
    assert.equal(after.serializeTile(3, 3).toString("hex"), "02000000000000a8");
    const blocked = `${store.worldPath("PAINT")}.tmp`;
    mkdirSync(blocked);
    assert.throws(() => store.saveWorld(after));
    assert.equal(world.tileAt(3, 3).flags, 0);
    rmSync(blocked, { recursive: true });
    store.saveWorld(after);
    const restored = new LocalSandboxStore(directory, { itemLookup: lookup }).loadWorld("PAINT");
    assert.equal(sanitizeBasicWorld(restored, lookup), 0);
    assert.equal(restored.tileAt(3, 3).flags, 0xa800);
    assert.equal(restored.serializeTile(3, 3).equals(after.serializeTile(3, 3)), true);
    const replacement = LocalWorld.fromJSON(structuredClone(restored.toJSON()), { itemLookup: lookup });
    applyBasicTileAction(replacement.tileAt(3, 3), item(18), { world: replacement });
    assert.equal(replacement.tileAt(3, 3).flags, 0);
    applyBasicTileAction(replacement.tileAt(3, 3), item(10), { world: replacement });
    assert.equal(replacement.tileAt(3, 3).flags, 0);
    const empty = restored.tileAt(4, 3);
    empty.flags = TILE_PAINT_MASK | TILE_FLAG_GLUED;
    assert.equal(sanitizeBasicWorld(restored, lookup), 1);
    assert.equal(empty.flags, 0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

const EXECUTABLE = "/Users/dudas/Downloads/Growtopia.app/Contents/MacOS/Growtopia";
test("private client pins glue/paint enums and the glue adjacency branch", { skip: !existsSync(EXECUTABLE) }, () => {
  const binary = readFileSync(EXECUTABLE);
  assert.equal(createHash("sha256").update(binary).digest("hex"), "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4");
  let arm;
  for (let i = 0; i < binary.readUInt32BE(4); i++) {
    const offset = 8 + i * 20;
    if (binary.readUInt32BE(offset) === 0x0100000c) arm = binary.subarray(binary.readUInt32BE(offset + 8), binary.readUInt32BE(offset + 8) + binary.readUInt32BE(offset + 12));
  }
  assert.ok(arm);
  for (const [address, bytes, stringOffset, name] of [
    [0x72480, "08008152", 0x1341a05, "TILE_FLAG_GLUED"],
    [0x724bc, "08008452", 0x1341a27, "TILE_FLAG_PAINTED_RED"],
    [0x724dc, "08008852", 0x1341a3d, "TILE_FLAG_PAINTED_GREEN"],
    [0x724f8, "08009052", 0x1341a55, "TILE_FLAG_PAINTED_BLUE"],
  ]) {
    assert.equal(arm.subarray(address, address + 4).toString("hex"), bytes);
    assert.equal(arm.subarray(stringOffset, stringOffset + name.length + 1).toString("ascii"), `${name}\0`);
  }
  assert.equal(arm.subarray(0xacfc54, 0xacfc5c).toString("hex"), "68a6407908025837");
});
