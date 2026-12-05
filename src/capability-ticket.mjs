import { normalizeLocalIdentityName } from "./local-identities.mjs";
import { randomBytes as cryptoRandomBytes, timingSafeEqual } from "node:crypto";

export const STARTUP_TOKEN_BYTES = 32;
export const DEFAULT_PATCH_TICKET_TTL_MS = 5_000;

const HEX_TOKEN_PATTERN = /^[0-9a-fA-F]{64}$/;

function readTokenBytes(randomBytes) {
  const bytes = randomBytes(STARTUP_TOKEN_BYTES);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== STARTUP_TOKEN_BYTES) {
    throw new TypeError(
      `randomBytes must return exactly ${STARTUP_TOKEN_BYTES} bytes`,
    );
  }
  return Buffer.from(bytes);
}

function inspectPresentedToken(expected, presented) {
  const wellFormed =
    typeof presented === "string" && HEX_TOKEN_PATTERN.test(presented);
  const candidate = Buffer.alloc(STARTUP_TOKEN_BYTES);
  if (wellFormed) Buffer.from(presented, "hex").copy(candidate);

  // Compare equal-length buffers even for malformed input. Token syntax and
  // length are public; the secret comparison itself always uses the native
  // constant-time primitive.
  const matches = timingSafeEqual(expected, candidate);
  return { wellFormed, matches: wellFormed && matches };
}

function validateOptions({ now, randomBytes, ticketTtlMs, probeMode }) {
  if (typeof now !== "function") throw new TypeError("now must be a function");
  if (typeof randomBytes !== "function") {
    throw new TypeError("randomBytes must be a function");
  }
  if (!Number.isSafeInteger(ticketTtlMs) || ticketTtlMs <= 0) {
    throw new RangeError("ticketTtlMs must be a positive safe integer");
  }
  if (typeof probeMode !== "boolean") {
    throw new TypeError("probeMode must be a boolean");
  }
}

export function createPatchedClientTicketGate({
  now = Date.now,
  randomBytes = cryptoRandomBytes,
  ticketTtlMs = DEFAULT_PATCH_TICKET_TTL_MS,
  probeMode = false,
  reusableProof = false,
} = {}) {
  validateOptions({ now, randomBytes, ticketTtlMs, probeMode });
  if (typeof reusableProof !== "boolean") {
    throw new TypeError("reusableProof must be a boolean");
  }

  let startupTokenBytes = readTokenBytes(randomBytes);
  let proofUsed = false;
  let ticketState = "not-issued";
  let expiresAt = null;
  let localProfileName = null;

  function currentTime() {
    const value = now();
    if (!Number.isSafeInteger(value)) {
      throw new TypeError("now must return a safe integer millisecond value");
    }
    return value;
  }

  function issueTicket(presentedStartupToken, { profileName = null } = {}) {
    if (reusableProof && ticketState === "pending" && currentTime() >= expiresAt) {
      proofUsed = false;
      ticketState = "expired";
      expiresAt = null;
      localProfileName = null;
    }
    const profile = profileName === null ? null : normalizeLocalIdentityName(profileName);
    if (profileName !== null && !profile) return { accepted: false, reason: "invalid-local-profile" };
    const proof = inspectPresentedToken(
      startupTokenBytes,
      presentedStartupToken,
    );
    if (!proof.wellFormed) {
      return { accepted: false, reason: "malformed-proof" };
    }
    if (!proof.matches) {
      return { accepted: false, reason: "invalid-proof" };
    }
    if (proofUsed) {
      return { accepted: false, reason: "proof-replayed" };
    }

    const issuedAt = currentTime();
    const candidateExpiry = issuedAt + ticketTtlMs;
    if (!Number.isSafeInteger(candidateExpiry)) {
      throw new RangeError("ticket expiry exceeds the safe integer range");
    }

    localProfileName = profile?.name ?? null;
    proofUsed = true;
    ticketState = "pending";
    expiresAt = candidateExpiry;
    return {
      accepted: true,
      reason: "ticket-issued",
      issuedAt,
      expiresAt,
    };
  }

  function consumeNextEnetConnection() {
    if (probeMode) {
      return {
        accepted: true,
        patchedClient: false,
        probeBypass: true,
        reason: "probe-mode-bypass",
      };
    }

    if (ticketState !== "pending") {
      const reason =
        ticketState === "consumed"
          ? "ticket-replayed"
          : ticketState === "expired"
            ? "ticket-expired"
            : "ticket-missing";
      return { accepted: false, patchedClient: false, reason };
    }

    if (currentTime() >= expiresAt) {
      ticketState = "expired";
      expiresAt = null;
      if (reusableProof) { proofUsed = false; localProfileName = null; }
      return {
        accepted: false,
        patchedClient: false,
        reason: "ticket-expired",
      };
    }

    const admittedProfileName = localProfileName;
    ticketState = reusableProof ? "not-issued" : "consumed";
    expiresAt = null;
    if (reusableProof) {
      proofUsed = false;
      localProfileName = null;
    }
    return {
      accepted: true,
      patchedClient: true,
      probeBypass: false,
      reason: "ticket-consumed",
      ...(admittedProfileName ? { localProfileName: admittedProfileName } : {}),
    };
  }

  // Checks a proof without issuing a ticket. LAN players use it to present the
  // invite: it admits their address but grants no passwordless login.
  function verifyProof(presentedStartupToken) {
    return inspectPresentedToken(startupTokenBytes, presentedStartupToken).matches;
  }

  function renewStartupToken() {
    if (ticketState === "pending" && currentTime() < expiresAt) {
      return { accepted: false, reason: "ticket-pending" };
    }
    const replacement = readTokenBytes(randomBytes);
    if (timingSafeEqual(replacement, startupTokenBytes)) throw new Error("Launch proof entropy repeated");
    startupTokenBytes = replacement;
    proofUsed = false;
    localProfileName = null;
    ticketState = "not-issued";
    expiresAt = null;
    return { accepted: true, reason: "proof-renewed" };
  }

  return Object.freeze({
    get startupToken() { return startupTokenBytes.toString("hex"); },
    issueTicket,
    verifyProof,
    consumeNextEnetConnection,
    renewStartupToken,
  });
}
