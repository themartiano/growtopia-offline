import { closeSync, existsSync, fchmodSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { emptyWorldHistory, planWorldVisit, validateWorldHistory } from "./personal-worlds.mjs";

// Construct with the authenticated player's LocalSandboxStore.playerDirectory().
// Never accept a directory or identity from a dialog submission.
export class LocalWorldHistoryStore {
  constructor(playerDirectory) {
    this.directory = playerDirectory;
    this.path = join(playerDirectory, "world-history.json");
  }
  load() {
    return existsSync(this.path) ? validateWorldHistory(JSON.parse(readFileSync(this.path, "utf8"))) : emptyWorldHistory();
  }
  visit(worldName) {
    const result = planWorldVisit(this.load(), worldName);
    if (!result.changed) return result;
    const serialized = `${JSON.stringify(validateWorldHistory(result.state))}\n`;
    mkdirSync(this.directory, { recursive: true });
    const temporary = `${this.path}.tmp`;
    let descriptor;
    try {
      descriptor = openSync(temporary, "w", 0o600);
      fchmodSync(descriptor, 0o600);
      writeFileSync(descriptor, serialized, "utf8");
      fsyncSync(descriptor);
    } finally { if (descriptor !== undefined) closeSync(descriptor); }
    renameSync(temporary, this.path);
    let directoryDescriptor;
    try {
      directoryDescriptor = openSync(this.directory, "r"); fsyncSync(directoryDescriptor);
    } catch (error) {
      if (!["EINVAL", "ENOTSUP", "EBADF"].includes(error?.code)) throw error;
    } finally { if (directoryDescriptor !== undefined) closeSync(directoryDescriptor); }
    return result;
  }
}
