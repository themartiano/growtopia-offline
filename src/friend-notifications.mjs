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
    const recipients = [...players()].filter(recipient => {
      if (recipient === actor || !recipient.loggedIn || !entered.has(recipient.connectionID) ||
          !connected(recipient) || !friendshipSettings(state, recipient.userID, actor.userID)) return false;
      return true;
    });
    // Persist observations before publishing any logout feedback.
    if (!online) store.recordLogout(actor.userID, recipients.map(player => player.userID));
    for (const recipient of recipients) {
      if (!store.options(recipient.userID).notifications) continue;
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
