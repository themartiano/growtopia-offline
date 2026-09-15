import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("native header arithmetic covers every port and the complete maximum-port random range", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const directory = join(root, "runtime/native-build");
  mkdirSync(directory, { recursive: true });
  const temporary = mkdtempSync(join(directory, "arithmetic-"));
  try {
    const binary = join(temporary, process.platform === "win32" ? "test.exe" : "test");
    const built = spawnSync("rustc", ["--test", "vendor/rusty-enet/src/new_header_port.rs", "-o", binary], { cwd: root, encoding: "utf8" });
    assert.equal(built.status, 0, built.error?.message ?? built.stderr);
    const result = spawnSync(binary, [], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /2 passed; 0 failed/);
  } finally { rmSync(temporary, { recursive: true, force: true }); }
});
