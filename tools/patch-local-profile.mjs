import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import process from "node:process";
import {
  patchVariantEntries,
  VariantType,
} from "../src/variant-db.mjs";
import {
  OFFLINE_NAME,
  OFFLINE_REFRESH_TOKEN,
} from "../src/offline-identity.mjs";

const inputPath = resolve(process.argv[2] || "runtime/client-default.save.dat");
const outputPath = resolve(process.argv[3] || "runtime/save.dat");
const original = await readFile(inputPath);
const patched = patchVariantEntries(original, {
  AgeRequested: { type: VariantType.INT32, value: 1 },
  LegalShown: { type: VariantType.INT32, value: 1 },
  player_age: { type: VariantType.INT32, value: 25 },
  tankid_name: { type: VariantType.STRING, value: OFFLINE_NAME },
  Token: { type: VariantType.STRING, value: OFFLINE_REFRESH_TOKEN },
});

await writeFile(outputPath, patched, { mode: 0o600 });
console.log(`${outputPath} (${patched.length} bytes; source preserved at ${inputPath})`);
