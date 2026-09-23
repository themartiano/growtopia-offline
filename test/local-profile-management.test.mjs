import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { LocalIdentityRegistry } from "../src/local-identities.mjs";

test("deleting an account archives its player files without transferring world ownership", () => {
  const root = mkdtempSync(join(tmpdir(), "offline-profiles-"));
  try {
    const registry = new LocalIdentityRegistry(root, { now: () => 1000 });
    const first = registry.resolve("First").identity;
    const second = registry.resolve("Second").identity;
    writeFileSync(join(root, "player.json"), "first save");
    writeFileSync(join(root, "world-history.json"), "first history");
    mkdirSync(join(root, "worlds"));
    writeFileSync(join(root, "worlds", "PARKOUR.json"), "shared world");
    mkdirSync(join(root, "players", String(second.userID)), { recursive: true });
    writeFileSync(join(root, "players", String(second.userID), "player.json"), "second save");
    const removed = registry.remove("first");
    assert.equal(removed.accepted, true);
    assert.equal(readFileSync(join(removed.archive, "player.json"), "utf8"), "first save");
    assert.equal(readFileSync(join(removed.archive, "world-history.json"), "utf8"), "first history");
    assert.equal(readFileSync(join(root, "worlds", "PARKOUR.json"), "utf8"), "shared world");
    assert.equal(readFileSync(join(root, "players", String(second.userID), "player.json"), "utf8"), "second save");
    assert.equal(registry.resolve("First").identity.userID > second.userID, true);
    assert.equal(registry.remove("Second").accepted, true);
    assert.equal(existsSync(join(root, "players", String(second.userID))), false);
    assert.equal(first.userID, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("deletion refuses a pending world/player journal", () => {
  const root = mkdtempSync(join(tmpdir(), "offline-profiles-"));
  try {
    const registry = new LocalIdentityRegistry(root);
    registry.resolve("Player");
    writeFileSync(join(root, ".pending-world-player.json"), "pending");
    assert.equal(registry.remove("Player").reason, "pending-world-player-transaction");
    assert.equal(registry.load().identities.length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
