// GTPS3 ae49cffa6c4c8bdc8fa1bfd0e6b6e3c3b01e654e World.h:9093.
const clean = value => String(value ?? "").replace(/[\u0000-\u001f\u007f|]/gu, " ");
const active = player => player?.loggedIn && player.inWorld &&
  Number.isInteger(player.avatarNetID) && player.avatarNetID > 0 && player.avatarNetID <= 0x7fffffff;

export function planWorldPresence(requester, candidates, { nameFor = player => player.displayName } = {}) {
  if (!active(requester) || !requester.worldName) return { accepted: false, packets: [] };
  const others = [...candidates].filter(player => active(player) && player !== requester &&
    player.avatarNetID !== requester.avatarNetID && player.worldName === requester.worldName && !player.invis);
  const names = [requester, ...others].map(player => clean(nameFor(player)));
  return { accepted: true, packets: [
    ...others.map((player, index) => ["OnTalkBubble", player.avatarNetID, names[index + 1], 1, 1]),
    ["OnConsoleMessage", `\`wWho's in \`$${clean(requester.worldName)}\`\`:\`\` ${names.map(name => `${name}\`\``).join(", ")}`],
  ] };
}
