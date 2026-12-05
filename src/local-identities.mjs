import { randomBytes } from "node:crypto";
import {
  closeSync, existsSync, fchmodSync, fsyncSync, mkdirSync,
  openSync, readFileSync, renameSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

function syncDirectory(path) {
  let descriptor = null;
  try {
    descriptor = openSync(path, "r");
    fsyncSync(descriptor);
  } catch (error) {
    // Directory fsync is not implemented on every filesystem supported by
    // Node. The file itself is still flushed before rename; ignore only the
    // documented "operation unsupported" family and surface real I/O errors.
    if (!["EINVAL", "ENOTSUP", "EBADF"].includes(error?.code)) throw error;
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
}

export function atomicWriteJSON(path, value, { uniqueTemporary = false } = {}) {
  const serialized = `${JSON.stringify(value)}\n`;
  mkdirSync(dirname(path), { recursive: true });
  // `uniqueTemporary` is for files that two processes may save at once (the
  // server and a host tool); other stores keep the fixed name.
  const temporary = uniqueTemporary ? `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp` : `${path}.tmp`;
  let descriptor = null;
  try {
    descriptor = openSync(temporary, "w", 0o600);
    fchmodSync(descriptor, 0o600);
    writeFileSync(descriptor, serialized, { encoding: "utf8" });
    fsyncSync(descriptor);
  } finally {
    if (descriptor !== null) closeSync(descriptor);
  }
  renameSync(temporary, path);
  syncDirectory(dirname(path));
}

// The final positive int32 is reserved for unclaimed imported-world locks.
export const MAX_LOCAL_USER_ID = 0x7ffffffe;
export const LOCAL_IDENTITIES_FILENAME = "local-identities.json";
const keysAre = (value, keys) => value !== null && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).sort().join(",") === [...keys].sort().join(",");

// These are local profile handles, including the existing offline-headless
// protocol fixture. They are never filesystem names or online credentials.
export function normalizeLocalIdentityName(value) {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return /^[A-Za-z0-9_-]{1,32}$/.test(name) ? { name, key: name.toLowerCase() } : null;
}

export function createLocalIdentityState() {
  return { schema: 2, nextUserID: 1, identities: [] };
}

export function localIdentityStateFromJSON(value) {
  if (!keysAre(value, ["schema", "nextUserID", "identities"]) || ![1, 2].includes(value.schema)
    || !Number.isSafeInteger(value.nextUserID) || value.nextUserID < 1 || value.nextUserID > MAX_LOCAL_USER_ID + 1
    || !Array.isArray(value.identities)) throw new Error("Invalid local identity registry");
  const ids = new Set();
  const names = new Set();
  for (const entry of value.identities) {
    const normalized = normalizeLocalIdentityName(entry?.name);
    if (!keysAre(entry, value.schema === 1 ? ["userID", "name", "key"] : ["userID", "name", "key", "createdAt"]) || !normalized || normalized.name !== entry.name || normalized.key !== entry.key
      || !Number.isSafeInteger(entry.userID) || entry.userID < 1 || entry.userID >= value.nextUserID
      || (value.schema === 2 && !validCreationTime(entry.createdAt))
      || ids.has(entry.userID) || names.has(entry.key)) throw new Error("Invalid local identity registry");
    ids.add(entry.userID);
    names.add(entry.key);
  }
  return { ...structuredClone(value), schema: 2, identities: value.identities.map(entry => ({ ...entry, createdAt: value.schema === 1 ? null : entry.createdAt })) };
}

const validCreationTime = value => value === null || (Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000);

export function planLocalIdentity(state, requestedName, createdAt = null) {
  const current = localIdentityStateFromJSON(state);
  const normalized = normalizeLocalIdentityName(requestedName);
  if (!normalized) return { accepted: false, reason: "invalid-local-identity-name" };
  const existing = current.identities.find(entry => entry.key === normalized.key);
  if (existing) return { accepted: true, created: false, identity: { ...existing }, state: current };
  if (current.nextUserID > MAX_LOCAL_USER_ID) return { accepted: false, reason: "local-user-ids-exhausted" };
  if (!validCreationTime(createdAt)) throw new Error("Invalid local identity creation time");
  const identity = { userID: current.nextUserID, ...normalized, createdAt };
  current.nextUserID++;
  current.identities.push(identity);
  return { accepted: true, created: true, identity: { ...identity }, state: current };
}

// One server process writes a state directory. Always reload before allocation
// so independent registry instances in that process cannot reuse an old ID.
// UID 1 binds the pre-existing legacy player save; later identities never copy it.
export class LocalIdentityRegistry {
  constructor(baseDirectory, { now = Date.now } = {}) {
    this.now = now;
    this.baseDirectory = baseDirectory;
    this.path = join(baseDirectory, LOCAL_IDENTITIES_FILENAME);
  }
  load() {
    return existsSync(this.path) ? localIdentityStateFromJSON(JSON.parse(readFileSync(this.path, "utf8"))) : createLocalIdentityState();
  }
  // True while a save from before identities existed waits for user ID 1.
  legacySaveUnclaimed() {
    return this.load().nextUserID === 1 && existsSync(join(this.baseDirectory, "player.json"));
  }
  resolve(requestedName) {
    const state = this.load();
    const legacy = state.nextUserID === 1 && existsSync(join(this.baseDirectory, "player.json"));
    const result = planLocalIdentity(state, requestedName, legacy ? null : this.now());
    if (!result.accepted || !result.created) return result;
    atomicWriteJSON(this.path, result.state);
    return result;
  }

  // A removed handle never reuses its old user ID. Old world ownership and
  // access lists therefore cannot silently transfer to a new player.
  remove(requestedName) {
    const normalized = normalizeLocalIdentityName(requestedName);
    if (!normalized) return { accepted: false, reason: "invalid-local-identity-name" };
    const state = this.load();
    const identity = state.identities.find(entry => entry.key === normalized.key);
    if (!identity) return { accepted: false, reason: "local-identity-missing" };
    if (existsSync(join(this.baseDirectory, ".pending-world-player.json"))) {
      return { accepted: false, reason: "pending-world-player-transaction" };
    }
    const archive = join(this.baseDirectory, "deleted-players", `${identity.userID}-${randomUUID()}`);
    mkdirSync(archive, { recursive: true, mode: 0o700 });
    const moved = [];
    const sourceFiles = identity.userID === 1
      ? ["player.json", "temporary-effects.json", "favorite-items.json", "wardrobe-presets.json",
        "animation-preferences.json", "title-preferences.json", "transmutations.json",
        "world-history.json", "home-world.json", "profile-sharing.json", "player-activity.json",
        "player.json.pre-schema3.json", "player.json.pre-schema4.json", "player.json.pre-schema5.json"]
        .map(name => [join(this.baseDirectory, name), join(archive, name)])
      : [[join(this.baseDirectory, "players", String(identity.userID)), join(archive, "player-files")]];
    try {
      for (const [source, destination] of sourceFiles) {
        if (!existsSync(source)) continue;
        renameSync(source, destination);
        moved.push([source, destination]);
      }
      atomicWriteJSON(join(archive, "identity.json"), identity);
      state.identities = state.identities.filter(entry => entry.userID !== identity.userID);
      atomicWriteJSON(this.path, state);
      return { accepted: true, identity, archive };
    } catch (error) {
      for (const [source, destination] of moved.reverse()) renameSync(destination, source);
      throw error;
    }
  }
}
