import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { atomicWriteJSON, normalizeLocalIdentityName } from "./local-identities.mjs";

// Local GrowID accounts. Players register and log in from the client's normal
// login web view; the password never leaves this machine and is stored only as
// a salted scrypt digest. A successful login yields an opaque refresh token
// that the client saves and later presents on ENet (`ltoken|`). Only token
// digests are stored, so a copied accounts file cannot be replayed.

export const GROWID_ACCOUNTS_FILENAME = "growid-accounts.json";
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const MAX_TOKENS_PER_ACCOUNT = 8;
const SCRYPT = Object.freeze({ N: 16384, r: 8, p: 1, keylen: 64 });
const FAILURE_LIMIT = 5;
const FAILURE_WINDOW_MS = 60_000;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
// Saved logins unused for this long stop working; the player logs in again.
export const TOKEN_IDLE_MS = 90 * 24 * 60 * 60 * 1000;
// Password hashing is deliberately slow. Refuse new work beyond this many
// hashes in flight so a flood of attempts can't starve real logins.
const MAX_CONCURRENT_DERIVATIONS = 8;
let derivationsInFlight = 0;
export class BusyError extends Error {}

// Real GrowIDs are 3–18 letters or digits. Profiles made by earlier builds
// may use longer handles with `_`/`-`; those can still be claimed.
export function validateNewGrowID(name) {
  if (typeof name !== "string") return "Enter a GrowID.";
  const trimmed = name.trim();
  if (trimmed.length < 3 || trimmed.length > 18) return "Your GrowID must be 3 to 18 characters long.";
  if (!/^[A-Za-z0-9]+$/.test(trimmed)) return "Your GrowID can only contain letters and numbers.";
  return null;
}

export function validateNewPassword(password, name = "") {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Your password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) return `Your password can be at most ${MAX_PASSWORD_LENGTH} characters long.`;
  if (name && password.toLowerCase() === String(name).trim().toLowerCase()) return "Your password can't be your GrowID.";
  return null;
}

const tokenDigest = token => createHash("sha256").update(token, "utf8").digest("hex");

function derive(password, salt) {
  if (derivationsInFlight >= MAX_CONCURRENT_DERIVATIONS) return Promise.reject(new BusyError("busy"));
  derivationsInFlight++;
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, SCRYPT.keylen,
      { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 },
      (error, key) => { derivationsInFlight--; error ? reject(error) : resolve(key); });
  });
}

const BUSY_REPLY = Object.freeze({ ok: false, field: "password", message: "The server is busy. Try again in a moment." });

function emptyState() {
  return { schema: 1, accounts: [], tokens: [] };
}

function parseState(value) {
  if (!value || value.schema !== 1 || !Array.isArray(value.accounts) || !Array.isArray(value.tokens)) {
    throw new Error("Invalid GrowID account file");
  }
  const keys = new Set();
  for (const account of value.accounts) {
    const normalized = normalizeLocalIdentityName(account?.name);
    if (!normalized || normalized.key !== account.key || keys.has(account.key)
      || typeof account.salt !== "string" || typeof account.hash !== "string") {
      throw new Error("Invalid GrowID account file");
    }
    keys.add(account.key);
  }
  for (const token of value.tokens) {
    if (typeof token?.digest !== "string" || !keys.has(token.key)) throw new Error("Invalid GrowID account file");
  }
  return structuredClone(value);
}

export class GrowIDAccounts {
  constructor(dataDirectory, identities, { now = Date.now } = {}) {
    this.path = join(dataDirectory, GROWID_ACCOUNTS_FILENAME);
    this.identities = identities;
    this.now = now;
    this.failures = new Map();
  }

  load() {
    return existsSync(this.path) ? parseState(JSON.parse(readFileSync(this.path, "utf8"))) : emptyState();
  }

  save(state) {
    atomicWriteJSON(this.path, state, { uniqueTemporary: true });
  }

  find(name) {
    const normalized = normalizeLocalIdentityName(name);
    if (!normalized) return null;
    return this.load().accounts.find(account => account.key === normalized.key) ?? null;
  }

  throttled(key) {
    const entry = this.failures.get(key);
    if (!entry) return false;
    if (this.now() - entry.since > FAILURE_WINDOW_MS) { this.failures.delete(key); return false; }
    return entry.count >= FAILURE_LIMIT;
  }

  recordFailure(key) {
    const entry = this.failures.get(key);
    if (!entry || this.now() - entry.since > FAILURE_WINDOW_MS) this.failures.set(key, { count: 1, since: this.now() });
    else entry.count++;
  }

  // Creates the account and its local identity (user ID, saves). An existing
  // profile without a password (made by an earlier build) can be claimed, but
  // only from the host's own Mac (`allowClaim`), never by another LAN player.
  async register(name, password, { allowClaim = true } = {}) {
    const trimmed = typeof name === "string" ? name.trim() : "";
    const normalized = normalizeLocalIdentityName(trimmed);
    const legacy = normalized && this.identities.load().identities.find(entry => entry.key === normalized.key);
    if (legacy && !allowClaim) return { ok: false, field: "growId", message: "That GrowID is already taken. Pick another one or log in." };
    // The first account takes over a save from before accounts existed, so it
    // must be made on the host's Mac.
    if (!allowClaim && this.identities.legacySaveUnclaimed()) {
      return { ok: false, field: "growId", message: "The host needs to log in on their Mac first. Try again after that." };
    }
    const nameError = legacy ? null : validateNewGrowID(trimmed);
    if (nameError) return { ok: false, field: "growId", message: nameError };
    const passwordError = validateNewPassword(password, trimmed);
    if (passwordError) return { ok: false, field: "password", message: passwordError };
    if (this.find(trimmed)) return { ok: false, field: "growId", message: "That GrowID is already taken. Pick another one or log in." };
    const salt = randomBytes(16);
    let hash;
    try { hash = await derive(password, salt); }
    catch (error) { if (error instanceof BusyError) return BUSY_REPLY; throw error; }
    const state = this.load();
    if (state.accounts.some(account => account.key === normalized.key)) {
      return { ok: false, field: "growId", message: "That GrowID is already taken. Pick another one or log in." };
    }
    const identity = this.identities.resolve(legacy ? legacy.name : trimmed);
    if (!identity.accepted) return { ok: false, field: "growId", message: "This GrowID can't be created on this server." };
    state.accounts.push({
      name: identity.identity.name,
      key: identity.identity.key,
      salt: salt.toString("base64"),
      hash: hash.toString("base64"),
      createdAt: this.now(),
    });
    this.save(state);
    return { ok: true, name: identity.identity.name, created: !legacy };
  }

  async login(name, password) {
    const normalized = normalizeLocalIdentityName(typeof name === "string" ? name.trim() : "");
    if (!normalized || typeof password !== "string" || !password) {
      return { ok: false, field: "growId", message: "Enter your GrowID and password." };
    }
    if (this.throttled(normalized.key)) {
      return { ok: false, field: "password", message: "Too many attempts. Wait a minute and try again." };
    }
    const account = this.find(normalized.name);
    // Count the attempt before hashing, so parallel guesses can't all slip in
    // under the limit; a correct password clears it.
    this.recordFailure(normalized.key);
    // Derive even for unknown names so timing doesn't reveal which exist.
    const salt = account ? Buffer.from(account.salt, "base64") : randomBytes(16);
    let candidate;
    try { candidate = await derive(password.slice(0, MAX_PASSWORD_LENGTH), salt); }
    catch (error) { if (error instanceof BusyError) return BUSY_REPLY; throw error; }
    const expected = account ? Buffer.from(account.hash, "base64") : Buffer.alloc(candidate.length);
    if (!account || expected.length !== candidate.length || !timingSafeEqual(expected, candidate)) {
      return { ok: false, field: "password", message: account ? "Wrong password. Try again." : "No GrowID with that name exists on this server. Create one first." };
    }
    // The password may have been reset while hashing.
    if (this.find(account.name)?.hash !== account.hash) {
      return { ok: false, field: "password", message: "This password was just changed. Log in with the new one." };
    }
    this.failures.delete(normalized.key);
    return { ok: true, name: account.name };
  }

  issueToken(name) {
    const state = this.load();
    const normalized = normalizeLocalIdentityName(name);
    const account = normalized && state.accounts.find(entry => entry.key === normalized.key);
    if (!account) throw new Error("Unknown GrowID account");
    const token = randomBytes(32).toString("base64url");
    const now = this.now();
    state.tokens.push({ digest: tokenDigest(token), key: account.key, createdAt: now, usedAt: now });
    // Keep the most recently used sessions per account (one per device).
    const mine = state.tokens.filter(entry => entry.key === account.key).sort((a, b) => b.usedAt - a.usedAt);
    const drop = new Set(mine.slice(MAX_TOKENS_PER_ACCOUNT).map(entry => entry.digest));
    state.tokens = state.tokens.filter(entry => !drop.has(entry.digest));
    this.save(state);
    return token;
  }

  // Returns the account name for a live token, or null.
  resolveToken(token, { touch = false } = {}) {
    if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return null;
    const digest = tokenDigest(token);
    const state = this.load();
    const entry = state.tokens.find(candidate => candidate.digest === digest);
    if (!entry || this.now() - entry.usedAt > TOKEN_IDLE_MS) return null;
    const account = state.accounts.find(candidate => candidate.key === entry.key);
    if (!account) return null;
    if (touch) { entry.usedAt = this.now(); this.save(state); }
    return account.name;
  }

  revokeToken(token) {
    if (typeof token !== "string") return false;
    const digest = tokenDigest(token);
    const state = this.load();
    const before = state.tokens.length;
    state.tokens = state.tokens.filter(entry => entry.digest !== digest);
    if (state.tokens.length === before) return false;
    this.save(state);
    return true;
  }

  async changePassword(name, currentPassword, nextPassword) {
    const login = await this.login(name, currentPassword);
    if (!login.ok) return login;
    return this.setPassword(login.name, nextPassword);
  }

  // Replaces the password and signs out every saved login of the account.
  async setPassword(name, nextPassword) {
    const passwordError = validateNewPassword(nextPassword, name);
    if (passwordError) return { ok: false, field: "password", message: passwordError };
    const salt = randomBytes(16);
    let hash;
    try { hash = await derive(nextPassword, salt); }
    catch (error) { if (error instanceof BusyError) return BUSY_REPLY; throw error; }
    const normalized = normalizeLocalIdentityName(name);
    const state = this.load();
    const account = normalized && state.accounts.find(entry => entry.key === normalized.key);
    if (!account) return { ok: false, field: "growId", message: "No GrowID with that name exists on this server." };
    account.salt = salt.toString("base64");
    account.hash = hash.toString("base64");
    state.tokens = state.tokens.filter(entry => entry.key !== account.key);
    this.save(state);
    return { ok: true, name: account.name };
  }

  deleteAccount(name) {
    const normalized = normalizeLocalIdentityName(name);
    const state = this.load();
    if (!normalized || !state.accounts.some(entry => entry.key === normalized.key)) return false;
    state.accounts = state.accounts.filter(entry => entry.key !== normalized.key);
    state.tokens = state.tokens.filter(entry => entry.key !== normalized.key);
    this.save(state);
    return true;
  }
}
