import { MAX_LOCAL_USER_ID } from "./local-identities.mjs";

const validID = id => Number.isInteger(id) && id >= 1 && id <= MAX_LOCAL_USER_ID;
const keys = (value, expected) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
const settings = value => keys(value, ["mute", "blockTrade"]) &&
  typeof value.mute === "boolean" && typeof value.blockTrade === "boolean";
const validTime = value => value === null || Number.isSafeInteger(value) && value >= 0;
const defaults = () => ({ mute: false, blockTrade: false });
export const emptyFriendships = () => ({ schema: 2, pairs: [] });

// Each accepted friendship is represented once, with independent directional
// settings. One complete after-image can therefore save both sides together.
export function validateFriendships(value) {
  if (!keys(value, ["schema", "pairs"]) || ![1, 2].includes(value.schema) || !Array.isArray(value.pairs)) throw Error("Invalid friendship ledger");
  const seen = new Set();
  for (const pair of value.pairs) {
    if (!keys(pair, value.schema === 1 ? ["users", "settings"] : ["users", "settings", "lastSeen"]) || !Array.isArray(pair.users) || pair.users.length !== 2 ||
      (!validID(pair.users[0]) || !validID(pair.users[1])) || pair.users[0] >= pair.users[1] || !Array.isArray(pair.settings) ||
      pair.settings.length !== 2 || (!settings(pair.settings[0]) || !settings(pair.settings[1]))) throw Error("Invalid friendship pair");
    if (value.schema === 2 && (!Array.isArray(pair.lastSeen) || pair.lastSeen.length !== 2 ||
        !validTime(pair.lastSeen[0]) || !validTime(pair.lastSeen[1]))) throw Error("Invalid friend last-seen time");
    const key = pair.users.join(":");
    if (seen.has(key)) throw Error("Duplicate friendship pair");
    seen.add(key);
  }
  return { schema: 2, pairs: value.pairs.map(pair => ({ ...structuredClone(pair), lastSeen: value.schema === 1 ? [null, null] : [...pair.lastSeen] })) };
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
export function planFriendshipChange(state, userID, otherID, action, patch = null, nowSeconds = null) {
  const checked = validateFriendships(state);
  const reject = reason => ({ accepted: false, changed: false, reason });
  if (!validID(userID) || !validID(otherID) || userID === otherID) return reject("invalid-friend-identities");
  const pair = pairFor(checked, userID, otherID);
  if (action === "add") {
    if (patch !== null || !validTime(nowSeconds)) return reject("invalid-friend-settings");
    if (pair) return { accepted: true, changed: false, state: checked };
    checked.pairs.push({ users: [userID, otherID].sort((a, b) => a - b), settings: [defaults(), defaults()], lastSeen: [nowSeconds, nowSeconds] });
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


// Only connected, entered friends observe a logout in the pinned reference.
export function planFriendLastSeen(state, actorID, observerIDs, nowSeconds) {
  const checked = validateFriendships(state);
  if (!validID(actorID) || !Array.isArray(observerIDs) || observerIDs.some(id => !validID(id)) ||
      !Number.isSafeInteger(nowSeconds) || nowSeconds < 0) throw Error("Invalid friend observation");
  let changed = false;
  for (const pair of checked.pairs) {
    if (!pair.users.includes(actorID)) continue;
    const index = pair.users.findIndex(id => id !== actorID);
    if (!observerIDs.includes(pair.users[index]) || pair.lastSeen[index] === nowSeconds) continue;
    pair.lastSeen[index] = nowSeconds; changed = true;
  }
  return { changed, state: checked };
}

export function friendLastSeenLabel(lastSeen, nowSeconds) {
  if (!validTime(lastSeen) || lastSeen === null || !Number.isSafeInteger(nowSeconds)) return null;
  const seconds = Math.max(0, nowSeconds - lastSeen);
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

// Validate the complete selection before changing any relationship.
export function planFriendBatch(state, userID, otherIDs, operation) {
  let checked = validateFriendships(state);
  const reject = () => ({ accepted: false, changed: false, reason: "invalid-friend-selection" });
  if (!validID(userID) || !Array.isArray(otherIDs) || !otherIDs.length ||
      new Set(otherIDs).size !== otherIDs.length || !["mute", "block_trade", "remove"].includes(operation)) return reject();
  for (const id of otherIDs) if (!validID(id) || id === userID || !pairFor(checked, userID, id)) return reject();
  for (const id of otherIDs) {
    const current = friendshipSettings(checked, userID, id);
    const patch = operation === "mute" ? { ...current, mute: !current.mute } : { ...current, blockTrade: !current.blockTrade };
    checked = planFriendshipChange(checked, userID, id, operation === "remove" ? "remove" : "settings", operation === "remove" ? null : patch).state;
  }
  return { accepted: true, changed: true, state: checked };
}
