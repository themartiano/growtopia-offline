import { closeSync, existsSync, fchmodSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { emptyFriendships, planFriendshipChange, validateFriendships } from "./friendships.mjs";

// The server is the single writer. A friendship and both players' settings live
// in one file, so a crash cannot leave only one side of an accepted relationship.
export class LocalFriendshipStore {
  constructor(directory) { this.directory = directory; this.path = join(directory, "friendships.json"); }
  load() {
    return existsSync(this.path) ? validateFriendships(JSON.parse(readFileSync(this.path, "utf8"))) : emptyFriendships();
  }
  change(userID, otherID, action, patch = null) {
    const result = planFriendshipChange(this.load(), userID, otherID, action, patch);
    if (!result.changed) return result;
    const serialized = `${JSON.stringify(validateFriendships(result.state))}\n`;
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
