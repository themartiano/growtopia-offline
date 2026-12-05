import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { itemDatabaseURL, KNOWN_ITEM_DATABASES, verifyItemDatabase } from "../src/item-database.mjs";
import { parseServerOptions } from "../src/server-options.mjs";

// First-run setup: download the item database the server sends to clients.
// It is Ubisoft data, so it is fetched from a public archive at a pinned
// commit instead of being shipped, and accepted only with the expected digest.
// After this, the game needs no internet connection.

const { itemsDirectory } = parseServerOptions([]);
const wanted = KNOWN_ITEM_DATABASES[0];
const path = join(itemsDirectory, wanted.file);

function report(message) {
  console.log(`[setup] ${message}`);
}

if (existsSync(path) && verifyItemDatabase(wanted, readFileSync(path))) {
  report(`item database ${wanted.version} ready`);
  process.exit(0);
}

mkdirSync(itemsDirectory, { recursive: true });
report(`downloading item database ${wanted.version} (${(wanted.size / 1e6).toFixed(1)} MB)…`);
let data;
for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    const response = await fetch(itemDatabaseURL(wanted), { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = Buffer.from(await response.arrayBuffer());
    if (!verifyItemDatabase(wanted, data)) throw new Error("the download did not match the expected checksum");
    break;
  } catch (error) {
    data = null;
    report(`attempt ${attempt} failed: ${error.message}`);
  }
}
if (!data) {
  console.error("[setup] Couldn't download the item database. Check your internet connection and try again; it is only needed once.");
  process.exit(1);
}
writeFileSync(`${path}.tmp`, data, { mode: 0o644 });
renameSync(`${path}.tmp`, path);
report(`item database ${wanted.version} ready`);
