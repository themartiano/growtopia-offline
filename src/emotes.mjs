// Exact v5.55 OnAction handler, 0x1009ad284; action strings include '/'.
export const NATIVE_EMOTE_COMMANDS = Object.freeze([
  "dance", "dance2", "dab", "march", "shower", "rolleyes", "furious",
  "sleep", "omg", "yes", "idk", "fold", "no", "sassy", "fp", "wave",
  "love", "lol", "troll", "cheer", "smh", "shy", "grumpy",
]);

export function planNativeEmote(command, { inWorld = false, nowMs = Date.now(), lastActionMs = null } = {}) {
  if (!NATIVE_EMOTE_COMMANDS.includes(command)) return { handled: false, accepted: false };
  if (!inWorld || !Number.isSafeInteger(nowMs) || nowMs < 0) return { handled: true, accepted: false };
  // Pinned Emotes::Execute accepts only elapsed times greater than 200 ms.
  if (Number.isSafeInteger(lastActionMs) && nowMs - lastActionMs <= 200) return { handled: true, accepted: false };
  return { handled: true, accepted: true, action: `/${command}`, lastActionMs: nowMs };
}
