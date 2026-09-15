import { friendshipSettings } from "./friendships.mjs";

export const FRIEND_LOGIN_SOUND = "audio/friend_logon.wav";
export const FRIEND_LOGOUT_SOUND = "audio/friend_logoff.wav";

// GTPS3 Source.cpp:4136 and World.h:2724: once per game entry/disconnect.
// Presence belongs to a connection, so world travel never produces an alert.
export function createFriendNotifications({ store, players, connected, send, sound }) {
  const entered = new Set();
  function announce(actor, online) {
    const state = store.load();
    const name = String(actor.identityName).replace(/[|\u0000-\u001f\u007f]/gu, " ");
    for (const recipient of players()) {
      if (recipient === actor || !recipient.loggedIn || !entered.has(recipient.connectionID) ||
          !connected(recipient) || !friendshipSettings(state, recipient.userID, actor.userID) ||
          !store.options(recipient.userID).notifications) continue;
      send(recipient, "OnConsoleMessage", `\`3FRIEND ALERT:\`\` ${name}\`\` has ${online ? "`2logged on" : "`4logged off"}\`\`.`);
      if (recipient.controls?.feedbackSounds !== false) sound(recipient, online ? FRIEND_LOGIN_SOUND : FRIEND_LOGOUT_SOUND);
    }
  }
  return {
    enter(player) {
      if (!player?.loggedIn || !player.connectionID || entered.has(player.connectionID)) return;
      entered.add(player.connectionID);
      announce(player, true);
    },
    disconnect(player) {
      if (!player || !entered.delete(player.connectionID)) return;
      announce(player, false);
    },
  };
}
