import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

// Loopback is fixed in server.mjs. Alternate state roots and ephemeral ports
// allow real protocol tests without touching the player's saves or ticket.
//
// GROWTOPIA_OFFLINE_HOME relocates saves (`data/`) and runtime files
// (`runtime/`: item database, launch capability). The packaged app points it
// at ~/Library/Application Support/Growtopia Offline; a source checkout uses
// the repository itself. Code running from inside the app bundle defaults to
// the app's folder too, so host tools work without extra setup.
const CODE_ROOT = fileURLToPath(new URL("..", import.meta.url));
const PACKAGED = CODE_ROOT.includes(".app/Contents/Resources/app");

export function parseServerOptions(args = [], { cwd = process.cwd(), env = process.env } = {}) {
  const home = env.GROWTOPIA_OFFLINE_HOME
    ? resolve(cwd, env.GROWTOPIA_OFFLINE_HOME)
    : PACKAGED ? join(homedir(), "Library", "Application Support", "Growtopia Offline") : CODE_ROOT;
  const result = {
    port: 16999,
    loginPort: 17000,
    host: "127.0.0.1",
    lan: false,
    probe: false,
    dataDirectory: join(home, "data"),
    patchTokenPath: join(home, "runtime", "offline-patch-token"),
    itemsDirectory: join(home, "runtime"),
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
    if (!["--state-dir", "--port", "--login-port", "--items-dir"].includes(option)) {
      throw new Error(`Unknown server option: ${option}`);
    }
    const value = args[++index];
    if (typeof value !== "string" || !value || value.startsWith("--")) {
      throw new Error(`Missing value for ${option}`);
    }
    if (option === "--items-dir") {
      result.itemsDirectory = resolve(cwd, value);
    } else if (option === "--state-dir") {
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
