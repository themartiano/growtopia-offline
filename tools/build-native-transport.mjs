import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, copyFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const options = new Set(process.argv.slice(2));
for (const option of options) if (!["--offline", "--force"].includes(option)) throw new Error(`Unknown build option: ${option}`);
const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);
const sdkVersion = JSON.parse(readFileSync(resolve(dirname(require.resolve("growtopia.js")), "../package.json"))).version;
if (sdkVersion !== "2.2.0") throw new Error(`Native source is pinned to growtopia.js 2.2.0, found ${sdkVersion}`);
const buildDirectory = join(root, "runtime/native-build");
mkdirSync(buildDirectory, { recursive: true });
const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { cwd: root, ...options });
  if (result.error) throw new Error(`${command} is required to build the patched transport`, { cause: result.error });
  if (result.status !== 0) throw new Error(`${command} failed (${result.status ?? result.signal})`);
  return result;
};
const rustVersion = run("rustc", ["-vV"], { encoding: "utf8" }).stdout;
const host = rustVersion.match(/^host: (.+)$/m)?.[1];
const architecture = { arm64: "aarch64", x64: "x86_64" }[process.arch];
const system = { darwin: "apple-darwin", linux: "linux", win32: "windows" }[process.platform];
if (!architecture || !system || !host?.startsWith(architecture) || !host.includes(system)) {
  throw new Error(`Rust host ${host} must match Node ${process.platform}/${process.arch}`);
}
const hash = createHash("sha256").update(rustVersion).update(sdkVersion);
function fingerprint(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name))) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) fingerprint(path);
    else if (entry.isFile()) hash.update(path.slice(root.length)).update(readFileSync(path));
  }
}
fingerprint(join(root, "vendor/growtopia-native"));
fingerprint(join(root, "vendor/rusty-enet"));
const digest = hash.digest("hex");
const binary = join(buildDirectory, `growtopia-js-${process.platform}-${process.arch}.node`);
const manifest = `${binary}.json`;
if (!options.has("--force") && existsSync(binary) && existsSync(manifest) && JSON.parse(readFileSync(manifest)).digest === digest) {
  console.log("Patched native transport is current.");
  process.exit(0);
}
console.log("Building the pinned native transport with the port-overflow fix...");
run("cargo", ["build", "--release", "--locked", ...(options.has("--offline") ? ["--offline"] : []), "--manifest-path", "vendor/growtopia-native/Cargo.toml"], {
  stdio: "inherit", env: { ...process.env,
    CARGO_HOME: join(buildDirectory, "cargo-home"),
    CARGO_TARGET_DIR: join(buildDirectory, "target"),
  },
});
const library = process.platform === "darwin" ? "libgrowtopia_js.dylib"
  : process.platform === "win32" ? "growtopia_js.dll" : "libgrowtopia_js.so";
copyFileSync(join(buildDirectory, "target/release", library), `${binary}.tmp`);
renameSync(`${binary}.tmp`, binary);
writeFileSync(`${manifest}.tmp`, JSON.stringify({ sdkVersion, host, digest }, null, 2) + "\n");
renameSync(`${manifest}.tmp`, manifest);
console.log(`Patched native transport built for ${process.platform}/${process.arch}.`);
