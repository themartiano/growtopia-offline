import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";

test("failed reset write preserves the live shared world and its recoverable backup", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-reset-publication-"));
  try {
    const store = new LocalSandboxStore(directory);
    const world = store.loadWorld("RESETFAIL");
    world.tileAt(5, 2).fg = 2;
    store.saveWorld(world);
    const before = world.toJSON();
    const path = join(directory, "worlds", "RESETFAIL.json");
    mkdirSync(`${path}.tmp`);
    assert.throws(() => store.resetWorld("RESETFAIL"), /EISDIR/);
    assert.equal(store.loadWorld("RESETFAIL"), world);
    assert.deepEqual(world.toJSON(), before);
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), before);
    assert.deepEqual(JSON.parse(readFileSync(`${path}.pre-reset.json`, "utf8")), before);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
