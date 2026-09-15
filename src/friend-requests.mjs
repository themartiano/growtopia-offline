import { friendshipSettings } from "./friendships.mjs";
import { MAX_LOCAL_USER_ID } from "./local-identities.mjs";

export const FRIEND_REQUEST_SOUND = "audio/tip_start.wav";
export const FRIEND_ADDED_SOUND = "audio/love_in.wav";
const valid = p => p?.loggedIn && p.inWorld && typeof p.worldName === "string" && p.worldName &&
  Number.isInteger(p.userID) && p.userID > 0 && p.userID <= MAX_LOCAL_USER_ID &&
  typeof p.connectionID === "string" && p.connectionID && Number.isInteger(p.avatarNetID) && p.avatarNetID > 0;
const clean = value => String(value ?? "").replace(/[|\u0000-\u001f\u007f]/gu, " ");

// GTPS3 World.h:15709: each player chooses Add as friend through Wrench.
// Requests are connection/world scoped; only completed consent reaches storage.
export function createFriendRequests({ store, send, sound, fatal, nameFor = p => p.displayName }) {
  const pending = new Map();
  const key = (a, b) => JSON.stringify([a.connectionID, b.connectionID]);
  const bubble = (p, text) => send(p, "OnTalkBubble", p.avatarNetID, text, 0, 0);
  const play = (p, file) => { if (p.controls?.feedbackSounds !== false) sound(p, file); };
  function cancel(player) {
    for (const [id, request] of pending) if ([request.from, request.to].includes(player.connectionID)) pending.delete(id);
  }
  function request(player, target) {
    if (!valid(player) || !valid(target) || player.userID === target.userID ||
      player.connectionID === target.connectionID || player.worldName !== target.worldName) return { accepted: false, reason: "invalid-friend-target" };
    try {
      if (friendshipSettings(store.load(), player.userID, target.userID)) {
        pending.delete(key(player, target)); pending.delete(key(target, player));
        bubble(player, "That's already my friend!");
        return { accepted: false, reason: "already-friends" };
      }
      const reciprocal = pending.get(key(target, player));
      if (reciprocal?.worldName === player.worldName && reciprocal.fromUserID === target.userID && reciprocal.toUserID === player.userID) {
        // A failed save must terminate the server before it publishes friendship.
        const result = store.change(player.userID, target.userID, "add");
        if (!result.accepted) throw Error(`Friendship save rejected: ${result.reason}`);
        pending.delete(key(player, target)); pending.delete(key(target, player));
        for (const [recipient, other] of [[player, target], [target, player]]) {
          send(recipient, "OnConsoleMessage", `\`3FRIEND ADDED:\`\` You're now friends with ${clean(nameFor(other))}\`\`!`);
          play(recipient, FRIEND_ADDED_SOUND);
        }
        return { accepted: true, added: true };
      }
      // The pinned reference checks horizontal distance for the initial request.
      // Reciprocal acceptance uses the outstanding same-world request instead.
      if (!Number.isFinite(player.x) || !Number.isFinite(target.x) || Math.abs(player.x - target.x) >= 96) {
        bubble(player, `Too far away. Stand closer to ${clean(nameFor(target))} first!`);
        return { accepted: false, reason: "friend-too-far" };
      }
      if (pending.get(key(player, target))?.worldName === player.worldName) return { accepted: true, added: false, duplicate: true };
      pending.set(key(player, target), { from: player.connectionID, to: target.connectionID,
        fromUserID: player.userID, toUserID: target.userID, worldName: player.worldName });
      bubble(player, `Friend request sent to ${clean(nameFor(target))}`);
      send(target, "OnConsoleMessage", `\`3FRIEND REQUEST:\`\` You've received a friend request from ${clean(nameFor(player))}\`\`! Wrench their name and choose Add as friend to accept.`);
      play(target, FRIEND_REQUEST_SOUND);
      return { accepted: true, added: false };
    } catch (error) {
      cancel(player); cancel(target); fatal(error);
      return { accepted: false, reason: "friend-save-failed" };
    }
  }
  return { request, cancel };
}
