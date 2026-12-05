import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { encodeVariantDb, patchVariantEntries, VariantType } from "../src/variant-db.mjs";

// Prepares the offline client's own save.dat (never the player's real one).
// The first-run age prompt and Ubisoft's online rules screen don't apply to a
// local server, so mark them as done. Everything else the client saved —
// including the GrowID refresh token — is kept.
const FIRST_RUN_DONE = Object.freeze({
  AgeRequested: { type: VariantType.INT32, value: 1 },
  LegalShown: { type: VariantType.INT32, value: 1 },
});

export function prepareClientSave(data) {
  if (data === null || data.length === 0) {
    return encodeVariantDb(Object.entries(FIRST_RUN_DONE).map(([name, entry]) => ({ name, ...entry })));
  }
  return patchVariantEntries(data, FIRST_RUN_DONE);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = resolve(process.argv[2] ?? "runtime/client-home/Library/Application Support/Growtopia/save.dat");
  mkdirSync(dirname(path), { recursive: true });
  const original = existsSync(path) ? readFileSync(path) : null;
  let prepared;
  try {
    prepared = prepareClientSave(original);
  } catch (error) {
    // A save.dat this tool can't read is kept aside, never destroyed.
    writeFileSync(`${path}.unreadable-${Date.now()}`, original);
    prepared = prepareClientSave(null);
  }
  if (!original || !prepared.equals(original)) writeFileSync(path, prepared, { mode: 0o600 });
}
