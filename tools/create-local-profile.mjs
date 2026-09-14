import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { encodeVariantDb, VariantType } from "../src/variant-db.mjs";

const outputPath = resolve(process.argv[2] || "runtime/save.dat");

// Growtopia 5.55 stores the 25+ selection and its two completed prompt gates as
// Proton INT32 variants. This contains no account identifier, token, or
// credential; 25 is the client slider's explicit "25+" sentinel.
const profile = encodeVariantDb([
  { name: "AgeRequested", type: VariantType.INT32, value: 1 },
  { name: "LegalShown", type: VariantType.INT32, value: 1 },
  { name: "player_age", type: VariantType.INT32, value: 25 },
]);

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, profile, { mode: 0o600 });
console.log(`${outputPath} (${profile.length} bytes)`);
