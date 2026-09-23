import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { LocalIdentityRegistry } from "../src/local-identities.mjs";

const args = process.argv.slice(2);
let dataDirectory = join(fileURLToPath(new URL("..", import.meta.url)), "data");
if (args[0] === "--state-dir" && args.length >= 3) {
  dataDirectory = join(resolve(args[1]), "data");
  args.splice(0, 2);
}
if (args.length !== 2 || !["--create", "--delete"].includes(args[0])) {
  console.error("Usage: manage-local-profile.mjs [--state-dir DIR] (--create|--delete) NAME");
  process.exit(2);
}
try {
  const registry = new LocalIdentityRegistry(dataDirectory);
  const result = args[0] === "--create" ? registry.resolve(args[1]) : registry.remove(args[1]);
  if (!result.accepted || (args[0] === "--create" && !result.created)) {
    console.error(result.reason ?? "That player already exists.");
    process.exitCode = 1;
  } else console.log(JSON.stringify({ name: result.identity.name, userID: result.identity.userID,
    ...(result.archive ? { archive: result.archive } : {}) }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
