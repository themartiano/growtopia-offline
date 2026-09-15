import { closeSync, existsSync, fchmodSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateFriendOptions, friendOptionsFor, planFriendOptions } from "./friend-options.mjs";
import { emptyFriendships, planFriendBatch, planFriendLastSeen, planFriendshipChange, validateFriendships } from "./friendships.mjs";

// The server is the single writer. A friendship and both players' settings live
// in one file, so a crash cannot leave only one side of an accepted relationship.
export class LocalFriendshipStore {
  constructor(directory, { now = () => Math.floor(Date.now() / 1000) } = {}) { this.now = now; this.directory = directory; this.path = join(directory, "friendships.json"); }
  load() {
    return existsSync(this.path) ? validateFriendships(JSON.parse(readFileSync(this.path, "utf8"))) : emptyFriendships();
  }
  loadOptions() {
    const path=join(this.directory,"friend-options.json");
    return existsSync(path)?validateFriendOptions(JSON.parse(readFileSync(path,"utf8"))):{schema:2,players:[]};
  }
  options(userID) { return friendOptionsFor(this.loadOptions(),userID); }
  changeOptions(userID, options) {
    const result=planFriendOptions(this.loadOptions(),userID,options);
    if(result.changed)this.write(join(this.directory,"friend-options.json"),validateFriendOptions(result.state));
    return result;
  }
  change(userID, otherID, action, patch = null) {
    const result = planFriendshipChange(this.load(), userID, otherID, action, patch, this.now());
    if (!result.changed) return result;
    this.write(this.path,validateFriendships(result.state));
    return result;
  }
  batch(userID, otherIDs, operation) {
    const result = planFriendBatch(this.load(), userID, otherIDs, operation);
    if (result.changed) this.write(this.path, result.state);
    return result;
  }
  recordLogout(actorID, observerIDs) {
    const result = planFriendLastSeen(this.load(), actorID, observerIDs, this.now());
    if (result.changed) this.write(this.path, result.state);
    return result;
  }
  write(path,value) {
    const serialized = `${JSON.stringify(value)}\n`;
    mkdirSync(this.directory, { recursive: true });
    const temporary = `${path}.tmp`;
    let descriptor;
    try {
      descriptor = openSync(temporary, "w", 0o600);
      fchmodSync(descriptor, 0o600);
      writeFileSync(descriptor, serialized, "utf8");
      fsyncSync(descriptor);
    } finally { if (descriptor !== undefined) closeSync(descriptor); }
    renameSync(temporary, path);
    let directoryDescriptor;
    try {
      directoryDescriptor = openSync(this.directory, "r"); fsyncSync(directoryDescriptor);
    } catch (error) {
      if (!["EINVAL", "ENOTSUP", "EBADF"].includes(error?.code)) throw error;
    } finally { if (directoryDescriptor !== undefined) closeSync(directoryDescriptor); }
  }
}
