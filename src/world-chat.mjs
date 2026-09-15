// Ordinary world chat follows Gurotopia 74603b427823dea5ebe0bc35aa1efdd0311ae80e,
// include/action/input.cpp: a player_chat bubble and a [W] console message.
// Keep the sandbox's existing 256-character bound, counting Unicode code points.
export const MAX_WORLD_CHAT_CHARACTERS = 256;

export function encodeChatVariant(values) {
  const fields = values.map((value, index) => {
    if (typeof value === "number") {
      const field = Buffer.alloc(6);
      field[0] = index;
      field[1] = 9; // signed int32
      field.writeInt32LE(value, 2);
      return field;
    }
    const bytes = Buffer.from(value, "utf8");
    const field = Buffer.alloc(6 + bytes.length);
    field[0] = index;
    field[1] = 2; // string: native lengths are bytes, not JS UTF-16 units
    field.writeUInt32LE(bytes.length, 2);
    bytes.copy(field, 6);
    return field;
  });
  return Buffer.concat([Buffer.from([values.length]), ...fields]);
}

export function planWorldChat({ text, displayName, formattedName = null, avatarNetID, inWorld = false }) {
  if (!inWorld || !Number.isInteger(avatarNetID) || avatarNetID < 1 || avatarNetID > 0x7fff_ffff ||
      typeof text !== "string" || typeof displayName !== "string" || !displayName) {
    return { accepted: false };
  }
  const normalized = Buffer.from(text, "utf8").toString("utf8").replace(/[\u0000-\u001f\u007f]/gu, " ").trim();
  if (!normalized || normalized.startsWith("/")) return { accepted: false };
  const message = [...normalized].slice(0, MAX_WORLD_CHAT_CHARACTERS).join("");
  // formattedName comes only from the server's current title/lock presentation.
  const name = (formattedName ?? `\`w${displayName}\`\``).replace(/[\u0000-\u001f\u007f]/gu, " ");
  return {
    accepted: true,
    bubble: encodeChatVariant(["OnTalkBubble", avatarNetID, `CP:0_PL:0_OID:_player_chat=${message}`]),
    console: encodeChatVariant(["OnConsoleMessage", `CP:0_PL:0_OID:_CT:[W]_ \`6<${name}>\`\` \`$${message}\`\``]),
  };
}

// GTPS3 World.h:9776: role-play chat uses a styled name/action in both
// channels, with an explicit talk-bubble flag and a 120-byte ASCII bound.
export function planRoleplayChat({text,displayName,formattedName=null,avatarNetID,inWorld=false}) {
  if(!inWorld || !Number.isInteger(avatarNetID) || avatarNetID<1 || avatarNetID>0x7fffffff ||
      typeof displayName!=="string" || !displayName || typeof text!=="string" ||
      !text.trim() || text.length>120 || /[^\x20-\x7a]/u.test(text))return {accepted:false};
  const name=(formattedName??`\`w${displayName}\`\``).replace(/[\u0000-\u001f\u007f]/gu," ");
  return {accepted:true,
    console:encodeChatVariant(["OnConsoleMessage",`CP:0_PL:0_OID:__CT:[W]_ \`6<\`\`${name} \`#${text}\`\`\`6>\`\``]),
    bubble:encodeChatVariant(["OnTalkBubble",avatarNetID,`player_chat= \`6<\`\`\`0${name} \`#${text}\`\`\`6>\`\``,0]),
  };
}
