import { randomBytes } from "node:crypto";
import { join } from "node:path";
import process from "node:process";
import { GrowIDAccounts } from "../src/growid-accounts.mjs";
import { LocalIdentityRegistry } from "../src/local-identities.mjs";
import { parseServerOptions } from "../src/server-options.mjs";

// Server-host account tools. Players manage their own GrowID in game; the host
// can list accounts, reset a forgotten password or delete a player.
//
//   npm run growid -- list
//   npm run growid -- reset-password NAME
//   npm run growid -- delete NAME
//
// GROWTOPIA_OFFLINE_HOME selects the same data folder the server uses.

const usage = "Usage: growid.mjs [--state-dir DIR] (list | reset-password NAME | delete NAME)";
const args = process.argv.slice(2);
let dataDirectory = parseServerOptions([]).dataDirectory;
if (args[0] === "--state-dir") {
  if (!args[1]) { console.error(usage); process.exit(2); }
  dataDirectory = parseServerOptions(["--state-dir", args[1]]).dataDirectory;
  args.splice(0, 2);
}
const [command, name] = args;
const identities = new LocalIdentityRegistry(dataDirectory);
const accounts = new GrowIDAccounts(dataDirectory, identities);

try {
  if (command === "list" && args.length === 1) {
    const state = accounts.load();
    const users = new Map(identities.load().identities.map(entry => [entry.key, entry.userID]));
    if (state.accounts.length === 0) console.log(`No GrowIDs yet in ${join(dataDirectory)}.`);
    for (const account of state.accounts) {
      const sessions = state.tokens.filter(token => token.key === account.key).length;
      console.log(`${account.name}\tuser ${users.get(account.key) ?? "?"}\tcreated ${new Date(account.createdAt).toISOString()}\t${sessions} saved login(s)`);
    }
  } else if (command === "reset-password" && name && args.length === 2) {
    const account = accounts.find(name);
    if (!account) throw new Error(`No GrowID named ${name}.`);
    const password = randomBytes(9).toString("base64url");
    const result = await accounts.setPassword(account.name, password);
    if (!result.ok) throw new Error(result.message);
    console.log(`New password for ${account.name}: ${password}`);
    console.log("Saved logins were signed out. The player can log in with this password.");
  } else if (command === "delete" && name && args.length === 2) {
    const account = accounts.find(name);
    if (!account) throw new Error(`No GrowID named ${name}.`);
    accounts.deleteAccount(account.name);
    const removed = identities.remove(account.name);
    if (!removed.accepted && removed.reason !== "local-identity-missing") throw new Error(removed.reason);
    console.log(`Deleted ${account.name}.${removed.archive ? ` Their saves were archived in ${removed.archive}.` : ""}`);
  } else {
    console.error(usage);
    process.exitCode = 2;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
