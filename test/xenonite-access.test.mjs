import assert from "node:assert/strict";
import test from "node:test";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { buildXenoniteDialog, canEditXenonite, applyXenoniteDialogReturn } from "../src/interactive-tiles.mjs";

function fixture() {
  const world = LocalWorld.create("XENOTEST", 40, 24);
  const tile = world.tileAt(3, 2), lock = world.tileAt(30, 0);
  Object.assign(tile, { fg: 2072, extra: { flags: 2, flags2: 0 } });
  Object.assign(lock, { fg: 242, extra: { ownerUserID: 1, accessIDs: [2] } });
  return { world, tile, lock };
}
const reply = changes => ({ tilex: "3", tiley: "2", buttonClicked: "Update", checkbox_force_dbl: "1", ...changes });

test("Xenonite editing requires direct lock access; public building does not grant it", () => {
  const { world, tile, lock } = fixture();
  for (const [playerUserID, allowed] of [[1, true], [2, true], [3, false], [0, false]]) {
    lock.flags = 0x80;
    assert.equal(canEditXenonite(world, tile, { playerUserID }), allowed);
    const dialog = buildXenoniteDialog(tile, 3, 2, "Xenonite Crystal", { world, playerUserID });
    assert.equal(dialog.includes("add_checkbox|"), allowed);
    if (!allowed) assert.match(dialog, /Block Double Jump: Yes/);
  }
  lock.fg = 0;
  assert.equal(canEditXenonite(world, tile, { playerUserID: 3 }), true);
});

test("Xenonite area-lock ownership overrides World Lock ownership and access is checked at submit", () => {
  const { world, tile } = fixture();
  Object.assign(world.tileAt(4, 0), { fg: 202, extra: { ownerUserID: 3, accessIDs: [2] } });
  tile.parent = 4;
  assert.equal(canEditXenonite(world, tile, { playerUserID: 1 }), false);
  assert.equal(canEditXenonite(world, tile, { playerUserID: 2 }), true);
  world.tileAt(4, 0).extra.accessIDs = [];
  const before = structuredClone(tile);
  assert.equal(applyXenoniteDialogReturn(world, reply(), { playerUserID: 2 }).reason, "xenonite-access-required");
  assert.deepEqual(tile, before);
  assert.equal(applyXenoniteDialogReturn(world, reply(), { playerUserID: 3 }).changed, true);
});

test("Xenonite Cancel, Close, missing and invalid submissions preserve all flags", () => {
  const { world, tile } = fixture();
  const before = structuredClone(tile);
  for (const buttonClicked of ["Cancel", "Close", "", undefined, "Update forged"]) {
    assert.equal(applyXenoniteDialogReturn(world, reply({ buttonClicked })).accepted, false);
    assert.deepEqual(tile, before);
  }
  assert.equal(applyXenoniteDialogReturn(world, reply({ checkbox_force_dbl: "2" })).accepted, false);
  assert.deepEqual(tile, before);
  assert.equal(applyXenoniteDialogReturn(world, reply({ buttonClicked: "Update|" })).accepted, true);
});
