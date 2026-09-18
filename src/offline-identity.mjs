import { normalizeLocalIdentityName } from "./local-identities.mjs";

export const OFFLINE_NAME = "OfflineScientist";

// This resembles the opaque refresh-record shape expected by modern clients,
// but every value is synthetic and valid only inside this loopback lab.
export const OFFLINE_REFRESH_RECORD =
  "_token=b2ZmbGluZS1sYWI=&growId=OfflineScientist&password=offline-only&reg=0";
export const OFFLINE_REFRESH_TOKEN = Buffer.from(
  OFFLINE_REFRESH_RECORD,
  "utf8",
).toString("base64");

// Modern clients send only the login shim's token. Their local identity comes
// from the admitted launch proof, never the synthetic token's fixed growId.
export function isLocalLoginRequest(fields, launchIdentityName) {
  if (fields.ltoken !== undefined) {
    return fields.ltoken === OFFLINE_REFRESH_TOKEN &&
      normalizeLocalIdentityName(launchIdentityName) !== null;
  }
  return fields.tankIDName !== undefined;
}
