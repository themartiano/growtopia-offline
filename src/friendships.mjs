import { MAX_LOCAL_USER_ID } from "./local-identities.mjs";

const validID = id => Number.isInteger(id) && id >= 1 && id <= MAX_LOCAL_USER_ID;
const keys = (value, expected) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
const settings = value => keys(value, ["mute", "blockTrade"]) &&
  typeof value.mute === "boolean" && typeof value.blockTrade === "boolean";
const defaults = () => ({ mute: false, blockTrade: false });
export const emptyFriendships = () => ({ schema: 1, pairs: [] });

// Each accepted friendship is represented once, with independent directional
// settings. One complete after-image can therefore save both sides together.
export function validateFriendships(value) {
  if (!keys(value, ["schema", "pairs"]) || value.schema !== 1 || !Array.isArray(value.pairs)) throw Error("Invalid friendship ledger");
  const seen = new Set();
  for (const pair of value.pairs) {
    if (!keys(pair, ["users", "settings"]) || !Array.isArray(pair.users) || pair.users.length !== 2 ||
      (!validID(pair.users[0]) || !validID(pair.users[1])) || pair.users[0] >= pair.users[1] || !Array.isArray(pair.settings) ||
      pair.settings.length !== 2 || (!settings(pair.settings[0]) || !settings(pair.settings[1]))) throw Error("Invalid friendship pair");
    const key = pair.users.join(":");
    if (seen.has(key)) throw Error("Duplicate friendship pair");
    seen.add(key);
  }
  return structuredClone(value);
}

function pairFor(state, userID, otherID) {
  return state.pairs.find(pair => pair.users.includes(userID) && pair.users.includes(otherID));
}

export function friendshipSettings(state, userID, otherID) {
  const checked = validateFriendships(state);
  if (!validID(userID) || !validID(otherID) || userID === otherID) return null;
  const pair = pairFor(checked, userID, otherID);
  return pair ? pair.settings[pair.users.indexOf(userID)] : null;
}

// Consent and live avatar/world validation belong to the request controller.
// Only invoke add after both participants have accepted the same request.
export function planFriendshipChange(state, userID, otherID, action, patch = null) {
  const checked = validateFriendships(state);
  const reject = reason => ({ accepted: false, changed: false, reason });
  if (!validID(userID) || !validID(otherID) || userID === otherID) return reject("invalid-friend-identities");
  const pair = pairFor(checked, userID, otherID);
  if (action === "add") {
    if (patch !== null) return reject("invalid-friend-settings");
    if (pair) return { accepted: true, changed: false, state: checked };
    checked.pairs.push({ users: [userID, otherID].sort((a, b) => a - b), settings: [defaults(), defaults()] });
    checked.pairs.sort((a, b) => a.users[0] - b.users[0] || a.users[1] - b.users[1]);
  } else if (action === "remove") {
    if (patch !== null) return reject("invalid-friend-settings");
    if (!pair) return { accepted: true, changed: false, state: checked };
    checked.pairs.splice(checked.pairs.indexOf(pair), 1);
  } else if (action === "settings") {
    if (!pair) return reject("not-friends");
    if (!settings(patch)) return reject("invalid-friend-settings");
    const index = pair.users.indexOf(userID), current = pair.settings[index];
    if (current.mute === patch.mute && current.blockTrade === patch.blockTrade) return { accepted: true, changed: false, state: checked };
    pair.settings[index] = { ...patch };
  } else return reject("unknown-friend-action");
  return { accepted: true, changed: true, state: checked };
}
