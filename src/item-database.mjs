import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Item catalogues (items.dat) the server knows how to serve. The file itself
 * is Ubisoft data and is never committed: `tools/fetch-item-database.mjs`
 * downloads it from the public itemsdat-archive at a pinned commit and checks
 * these digests. The newest catalogue matching the installed client is served
 * so every item and texture exists on both sides.
 */
export const ITEMS_ARCHIVE_COMMIT = "f1bb338b0e50cb383eaff250b683c09d7e56ef63";
export const ITEMS_ARCHIVE_URL = "https://raw.githubusercontent.com/StileDevs/itemsdat-archive";

export const KNOWN_ITEM_DATABASES = Object.freeze([
  Object.freeze({
    version: "5.62",
    file: "items-v5.62.dat",
    size: 5_795_521,
    sha256: "4b49348b4d44522ae5b6bf6215122b61d0acb0a0af9b0d767c4992fe40855f05",
  }),
  // The earlier provisional macOS bridge, still used as the test fixture.
  Object.freeze({
    version: "5.33-osx",
    file: "items-v5.33-osx.dat",
    size: 5_302_409,
    sha256: "399595bd7a8f14025497a2920e6e2d1125587b370c3bd9976c675e32c1ac546d",
  }),
]);

export function itemDatabaseURL(entry, commit = ITEMS_ARCHIVE_COMMIT) {
  return `${ITEMS_ARCHIVE_URL}/${commit}/${entry.file}`;
}

export function verifyItemDatabase(entry, data) {
  return data.length === entry.size &&
    createHash("sha256").update(data).digest("hex") === entry.sha256;
}

/**
 * Load the preferred verified catalogue from `directory`. `preferred` may
 * name a known version (for example from GROWTOPIA_OFFLINE_ITEMS).
 */
export function loadItemDatabase(directory, { preferred = null } = {}) {
  const candidates = preferred
    ? KNOWN_ITEM_DATABASES.filter((entry) => entry.version === preferred)
    : KNOWN_ITEM_DATABASES;
  if (preferred && candidates.length === 0) {
    throw new Error(`Unknown item database version ${preferred}`);
  }
  const problems = [];
  for (const entry of candidates) {
    const path = join(directory, entry.file);
    if (!existsSync(path)) continue;
    const data = readFileSync(path);
    if (verifyItemDatabase(entry, data)) return { entry, path, data };
    problems.push(`${entry.file} failed its integrity check`);
  }
  const hint = "Run `npm run setup` (or open Growtopia Offline once) to download it.";
  throw new Error(
    problems.length > 0
      ? `${problems.join("; ")}. Delete it and ${hint.charAt(0).toLowerCase()}${hint.slice(1)}`
      : `No item database found in ${directory}. ${hint}`,
  );
}
