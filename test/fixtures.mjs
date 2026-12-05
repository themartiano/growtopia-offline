import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Some regression tests replay downloaded third-party files that are never
// committed. They skip with a hint when those files are absent.
export const PLANNER_PRESETS = existsSync(new URL("../runtime/planner-presets/EMPTYWORLDNOGRID.gtworld", import.meta.url))
  ? {}
  : { skip: "planner presets not downloaded (npm run worlds:import -- --download)" };

// Byte-level client checks read a private copy of the reference client
// (GROWTOPIA_REFERENCE_APP, default ~/Downloads/Growtopia.app) and skip
// without it. It is never committed.
export const REFERENCE_APP = process.env.GROWTOPIA_REFERENCE_APP ?? join(homedir(), "Downloads", "Growtopia.app");
