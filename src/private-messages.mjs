import { MAX_WORLD_CHAT_CHARACTERS } from "./world-chat.mjs";
import { TILE_FLAG_IS_ON } from "./mechanical-tiles.mjs";

export const PRIVATE_MESSAGE_SOUND = "audio/pay_time.wav";
const clean = value => String(value ?? "").replace(/[\u0000-\u001f\u007f|]/gu, " ");
const online = player => player?.loggedIn && Number.isSafeInteger(player.userID) && player.userID > 0 && typeof player.identityName === "string";

// Local profile handles are the addressing identity, independent of cosmetic
// display names. Exact matches win; a >=5-character prefix must be unique.
export function resolvePrivateMessageRecipient(candidates, name) {
  if (typeof name !== "string" || !/^[A-Za-z0-9_-]{1,32}$/.test(name)) return { reason: "invalid-name" };
  const key = name.toLowerCase(), players = [...candidates].filter(online);
  const exact = players.find(p => p.identityName.toLowerCase() === key);
  if (exact) return { recipient: exact };
  if (key.length < 5) return { reason: "not-online" };
  const matches = players.filter(p => p.identityName.toLowerCase().startsWith(key));
  return matches.length === 1 ? { recipient: matches[0] } : { reason: matches.length ? "ambiguous-name" : "not-online" };
}

export function planPrivateMessage(sender, candidates, command, argumentsText, { formattedName = clean(sender?.displayName) } = {}) {
  if (!["msg", "r"].includes(command)) return { handled: false };
  const reject = (reason, text) => ({ handled: true, accepted: false, reason, response: text });
  if (!online(sender)) return reject("not-logged-in", "Log in to a local profile first.");
  const args = String(argumentsText ?? "").trim();
  let recipient, message;
  if (command === "r") {
    if (!args || !sender.lastPrivateMessageUserID) return reject("reply-required", "Usage: /r <message> replies to the last person who messaged you.");
    recipient = [...candidates].find(p => online(p) && p.userID === sender.lastPrivateMessageUserID);
    message = args;
    if (!recipient) return reject("not-online", "That player is not online right now.");
  } else {
    const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(args);
    if (!match) return reject("message-required", "Usage: /msg <local profile handle> [message]. Without a message, check whether they are online.");
    const result = resolvePrivateMessageRecipient(candidates, match[1]);
    if (!result.recipient) return reject(result.reason, result.reason === "ambiguous-name"
      ? "More than one local player matches. Enter the full profile handle."
      : "That local profile is not online. Use its full handle, or a unique prefix of at least five characters.");
    recipient = result.recipient; message = match[2] ?? "";
  }
  message = [...String(message).replace(/[\u0000-\u001f\u007f]/gu, " ").trim()].slice(0, MAX_WORLD_CHAT_CHARACTERS).join("");
  if (!message) return { handled: true, accepted: true, presenceOnly: true, recipient,
    response: `${recipient.identityName} is online now.` };
  const jammed = sender.inWorld && sender.world?.tiles?.some(tile => tile.fg === 226 && (tile.flags & TILE_FLAG_IS_ON));
  const world = jammed ? "JAMMED!" : sender.inWorld ? clean(sender.worldName) : "";
  return { handled: true, accepted: true, recipient, message,
    sent: ["OnConsoleMessage", `CP:0_PL:0_OID:_CT:[MSG]_\`6>> (Sent to \`$${clean(recipient.identityName)}\`\`) ${message}\`\``],
    received: ["OnConsoleMessage", `CP:0_PL:0_OID:_CT:[MSG]_>> \`c>> from (${clean(formattedName)}) in [\`$${world}\`\`] > \`$${message}\`\``],
    sound: recipient.controls?.feedbackSounds === false ? null : PRIVATE_MESSAGE_SOUND,
  };
}

export function redactPrivateMessageLog(text) {
  const scrubbed = text.replace(/(^|\n)(\|?text\|)\s*\/(msg|r)(?=\s|$)[^\n]*/gi, "$1$2/$3 [private message redacted]");
  return /(^|\n)dialog_name\|(?:private_message|friend_message)(?:\n|$)/.test(scrubbed)
    ? scrubbed.replace(/(^|\n)(message\|)[^\n]*/g, "$1$2[private message redacted]") : scrubbed;
}
