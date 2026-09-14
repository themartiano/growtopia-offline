export const OFFLINE_NAME = "OfflineScientist";

// This resembles the opaque refresh-record shape expected by modern clients,
// but every value is synthetic and valid only inside this loopback lab.
export const OFFLINE_REFRESH_RECORD =
  "_token=b2ZmbGluZS1sYWI=&growId=OfflineScientist&password=offline-only&reg=0";
export const OFFLINE_REFRESH_TOKEN = Buffer.from(
  OFFLINE_REFRESH_RECORD,
  "utf8",
).toString("base64");
