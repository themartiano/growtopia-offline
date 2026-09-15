import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const binary = fileURLToPath(new URL(`../runtime/native-build/growtopia-js-${process.platform}-${process.arch}.node`, import.meta.url));
if (!existsSync(binary)) throw new Error("Patched native transport is missing. Run npm run build:native (Rust/Cargo required).");
// SDK Client reads Host from this CommonJS exports object at construction.
// Keep its JS API and packet serializers unchanged, replacing both native
// classes before any Client can be created. Never fall back to the buggy build.
const native = require(resolve(dirname(require.resolve("growtopia.js")), "../native.js"));
const patched = require(binary);
native.Host = patched.Host;
native.NativePeer = patched.NativePeer;
const sdk = require("growtopia.js");
export const { Client, Peer, TextPacket, TankPacket, Variant } = sdk;
export const { Host, NativePeer } = patched;
