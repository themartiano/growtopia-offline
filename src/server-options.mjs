import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

// Loopback is fixed in server.mjs. Alternate state roots and ephemeral ports
// allow real protocol tests without touching the player's saves or ticket.
export function parseServerOptions(args = [], { cwd = process.cwd() } = {}) {
  const result = {
    port: 16999,
    loginPort: 17000,
    host: "127.0.0.1",
    lan: false,
    probe: false,
    dataDirectory: fileURLToPath(new URL("../data", import.meta.url)),
    patchTokenPath: fileURLToPath(new URL("../runtime/offline-patch-token", import.meta.url)),
  };
  const seen = new Set();
  for (let index = 0; index < args.length; index += 1) {
    const option = args[index];
    if (seen.has(option)) throw new Error(`Repeated server option: ${option}`);
    seen.add(option);
    if (option === "--probe") { result.probe = true; continue; }
    if (option === "--lan") {
      result.lan = true;
      result.host = "0.0.0.0";
      continue;
    }
    if (!["--state-dir", "--port", "--login-port"].includes(option)) {
      throw new Error(`Unknown server option: ${option}`);
    }
    const value = args[++index];
    if (typeof value !== "string" || !value || value.startsWith("--")) {
      throw new Error(`Missing value for ${option}`);
    }
    if (option === "--state-dir") {
      const root = resolve(cwd, value);
      result.dataDirectory = join(root, "data");
      result.patchTokenPath = join(root, "offline-patch-token");
    } else {
      if (!/^(0|[1-9]\d*)$/u.test(value) || Number(value) > 65535) {
        throw new Error(`Invalid port for ${option}`);
      }
      result[option === "--port" ? "port" : "loginPort"] = Number(value);
    }
  }
  return Object.freeze(result);
}
