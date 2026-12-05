// The highest item ID the client knows, from the item database the server
// sends it. IDs above it are out of range for the client's item arrays. The
// default matches the 5.33 test catalogue; the server raises it at startup.
let maxItemID = 15_795;

export function maxClientItemID() {
  return maxItemID;
}

export function setMaxClientItemID(id) {
  if (!Number.isInteger(id) || id < 1) throw new Error("Invalid maximum item ID");
  maxItemID = id;
}
