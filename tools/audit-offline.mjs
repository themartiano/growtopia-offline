import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeItemCatalog } from "../src/item-catalog.mjs";
import { auditOfflineCatalog, referencedFeedbackSounds } from "../src/offline-audit.mjs";
import { REFERENCE_APP } from "../test/fixtures.mjs";

const argumentsList = process.argv.slice(2);
if (argumentsList.some((argument) => argument !== "--json")) {
  console.error("Usage: npm run audit -- [--json]");
  process.exit(2);
}
const catalogue = decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)));
const report = auditOfflineCatalog(catalogue.items);
const sounds = referencedFeedbackSounds(["server", "material-sounds", "trade-feedback", "private-messages", "friend-requests", "friend-notifications"].map((name) =>
  readFileSync(new URL(`../src/${name}.mjs`, import.meta.url), "utf8"),
));
const audioDirectory = `${REFERENCE_APP}/Contents/Resources/audio`;
report.audio = {
  directoryAvailable: existsSync(audioDirectory),
  // Absence of the private client is unknown, not a passing asset check.
  references: sounds.map((name) => ({
    name, exists: existsSync(audioDirectory) ? existsSync(join(audioDirectory, name)) : null,
  })),
  playbackVerified: false,
};
report.scope = "Placement and save-codec coverage; mapped effects and asset presence. This does not measure complete gameplay parity or audible correctness.";
if (argumentsList.includes("--json")) console.log(JSON.stringify(report, null, 2));
else {
  console.log(report.scope);
  console.table(report.summary);
  console.log(`Referenced feedback sounds: ${sounds.length}; missing: ${report.audio.references.filter((r) => r.exists === false).length}; client assets available: ${report.audio.directoryAvailable}. No audio was played.`);
  console.log("Use --json for every catalogue item and per-type totals.");
}
if (report.summary.placementErrors || report.summary.persistenceMismatches || report.audio.references.some((r) => r.exists === false)) process.exitCode = 1;
