import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { REFERENCE_APP } from "./fixtures.mjs";

const executable = `${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test("exact client pins Bunny Egg constructor, discriminator and unsigned counter codec", { skip: !existsSync(executable) }, () => {
  const binary = readFileSync(executable);
  assert.equal(createHash("sha256").update(binary).digest("hex"), "f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4");
  let arm;
  for (let index = 0; index < binary.readUInt32BE(4); index++) {
    const row = 8 + index * 20;
    if (binary.readUInt32BE(row) === 0x0100000c) {
      arm = binary.subarray(binary.readUInt32BE(row + 8), binary.readUInt32BE(row + 8) + binary.readUInt32BE(row + 12));
    }
  }
  assert.ok(arm);
  assert.equal(createHash("sha256").update(arm).digest("hex"), "8485a620b08f456ca846766e25ce06d8daa5465de2ce27f50a56c194dcdf5e21");
  const bytes = (offset, expected) => assert.equal(arm.subarray(offset, offset + expected.length / 2).toString("hex"), expected);
  assert.equal(0xaa3ac0 + 4 * arm.readUInt16LE(0x12be3e2 + (51 - 2) * 2), 0xaa40f8);
  bytes(0xaa40f8, "e8018052682200397f5e00b96f000014"); // type 15, zero counter at +0x5c
  assert.equal(0xaa01f8 + 4 * arm.readUInt16LE(0x12be340 + (15 - 1) * 2), 0xaa01f8);
  bytes(0xaa01f8, "357801b4680280b9560a0034895e40b905000014"); // write loads counter
  bytes(0xaa021c, "a96a28b8b70b0014"); // write u32, common advance
  bytes(0xaa0348, "a86a68b86b070014"); // read u32
  bytes(0xaa20f8, "885e00b900040014"); // store counter, common advance
  bytes(0xaa30fc, "680240b908110011680200b9"); // advance four bytes
  const { items } = decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)));
  assert.deepEqual(items.filter(item => item.type === 51).map(({ id, name }) => ({ id, name })), [{ id: 610, name: "Bunny Egg" }]);
  assert.equal(items.find(item => item.id === 611).name, "Magic Egg");
  assert.equal(items.find(item => item.id === 611).type, 19);
});
