import assert from "node:assert/strict";
import test from "node:test";
import { parseServerOptions } from "../src/server-options.mjs";

test("isolated server options separate saves and startup tickets and admit ephemeral ports", () => {
  const defaults = parseServerOptions();
  assert.equal(defaults.port, 16999);
  assert.equal(defaults.loginPort, 17000);
  assert.equal(defaults.host, "127.0.0.1");
  assert.equal(defaults.lan, false);
  assert.equal(defaults.probe, false);
  const isolated = parseServerOptions(["--state-dir", "fixture", "--port", "0", "--login-port", "0"], { cwd: "/tmp" });
  assert.equal(isolated.dataDirectory, "/tmp/fixture/data");
  assert.equal(isolated.patchTokenPath, "/tmp/fixture/offline-patch-token");
  assert.equal(isolated.port, 0);
  assert.equal(isolated.loginPort, 0);
  assert.equal(isolated.probe, false);
  const lan = parseServerOptions(["--lan"]);
  assert.equal(lan.host, "0.0.0.0");
  assert.equal(lan.lan, true);
});

test("malformed or ambiguous server options fail before any listener starts", () => {
  for (const args of [["--port"], ["--port", "-1"], ["--port", "65536"], ["--port", "1.5"], ["--port", "NaN"], ["--host", "0.0.0.0"], ["--probe", "--probe"], ["--state-dir", "--probe"]]) {
    assert.throws(() => parseServerOptions(args));
  }
});
