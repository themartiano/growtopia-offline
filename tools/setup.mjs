import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { itemDatabaseURL, KNOWN_ITEM_DATABASES, verifyItemDatabase } from "../src/item-database.mjs";
import { parseServerOptions } from "../src/server-options.mjs";

// First-run setup: download the item database the server sends to clients.
// It is Ubisoft data, so it is fetched from a public archive at a pinned
// commit instead of being shipped, and accepted only with the expected digest.
// After this, the game needs no internet connection.
//
//   node tools/setup.mjs                       the database players need
//   node tools/setup.mjs --with-test-fixtures  also the older test catalogue

const options = process.argv.slice(2);
for (const option of options) {
  if (option !== "--with-test-fixtures") {
    console.error("Usage: setup.mjs [--with-test-fixtures]");
    process.exit(2);
  }
}
const { itemsDirectory } = parseServerOptions([]);
const wanted = options.includes("--with-test-fixtures") ? KNOWN_ITEM_DATABASES : [KNOWN_ITEM_DATABASES[0]];

function report(message) {
  console.log(`[setup] ${message}`);
}

async function download(entry) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(itemDatabaseURL(entry), { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = Buffer.from(await response.arrayBuffer());
      if (!verifyItemDatabase(entry, data)) throw new Error("the download did not match the expected checksum");
      return data;
    } catch (error) {
      report(`attempt ${attempt} failed: ${error.message}`);
    }
  }
  return null;
}

mkdirSync(itemsDirectory, { recursive: true });
for (const entry of wanted) {
  const path = join(itemsDirectory, entry.file);
  if (existsSync(path) && verifyItemDatabase(entry, readFileSync(path))) {
    report(`item database ${entry.version} ready`);
    continue;
  }
  report(`downloading item database ${entry.version} (${(entry.size / 1e6).toFixed(1)} MB)…`);
  const data = await download(entry);
  if (!data) {
    console.error("[setup] Couldn't download the item database. Check your internet connection and try again; it is only needed once.");
    process.exit(1);
  }
  const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temporary, data, { mode: 0o644 });
  renameSync(temporary, path);
  report(`item database ${entry.version} ready`);
}
