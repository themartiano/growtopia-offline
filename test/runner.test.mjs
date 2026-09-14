import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../tools/run-offline-lab.sh", import.meta.url),
  "utf8",
);

test("one-command runner checks both loopback listeners before spawning ENet", () => {
  const udpCheck = source.indexOf("/usr/sbin/lsof -nP -iUDP:16999");
  const tcpCheck = source.indexOf(
    "/usr/sbin/lsof -nP -iTCP:17000 -sTCP:LISTEN",
  );
  const spawn = source.indexOf("exec node src/server.mjs");
  assert.ok(udpCheck > 0 && tcpCheck > udpCheck && spawn > tcpCheck);
  assert.match(source.slice(udpCheck, spawn), /exit 48/u);
  assert.match(source, /another local server is running/u);
  assert.match(source, /another local login shim is running/u);
});
