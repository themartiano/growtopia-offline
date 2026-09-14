import { PASSWORD_DOOR_ITEM_IDS } from "./tile-extra.mjs";

export function passwordDoorSnapshot(tile) {
  return JSON.stringify({ fg: tile?.fg, extra: tile?.extra });
}

export function buildPasswordDoorDialog(tile, x, y) {
  if (!PASSWORD_DOOR_ITEM_IDS.has(tile?.fg)) return null;
  const name = tile.fg === 4190 ? "Haunted Door" : "Password Door";
  return ["set_default_color|`o", `add_label_with_icon|big|${name}|left|${tile.fg}|`,
    `embed_data|tilex|${x}`, `embed_data|tiley|${y}`,
    "add_textbox|The door requires a password.|left|",
    "add_text_input|password|Password||24|", "end_dialog|password_reply|Cancel|OK|",
  ].join("\n");
}

export function validatePasswordDoorReply(world, fields, context, { playerX, playerY } = {}) {
  const reject = reason => ({ accepted: false, reason });
  if (["Cancel", "Close"].includes(String(fields?.buttonClicked ?? "").replace(/\|+$/u, ""))) return { accepted: false, cancelled: true };
  const coordinate = value => typeof value === "string" && /^\d{1,3}\|*$/u.test(value) ? Number.parseInt(value, 10) : null;
  const x = coordinate(fields?.tilex), y = coordinate(fields?.tiley);
  const tile = world?.tileAt?.(x, y);
  if (!context || context.worldName !== world?.name || context.dialogName !== "password_reply" ||
      fields?.dialog_name !== "password_reply" || x === null || y === null ||
      context.x !== x || context.y !== y || !PASSWORD_DOOR_ITEM_IDS.has(tile?.fg) ||
      context.passwordSnapshot !== passwordDoorSnapshot(tile)) return reject("password-prompt-expired");
  if (![playerX, playerY].every(Number.isFinite) || playerX < 0 || playerY < 0 ||
      playerX >= world.width * 32 || playerY >= world.height * 32) return reject("password-too-far");
  // GTopia measures between tile origins and truncates the distance in tiles.
  const distance = Math.trunc(Math.hypot(Math.floor(playerX / 32) - x, Math.floor(playerY / 32) - y));
  if (distance > 2) return reject("password-too-far");
  return { accepted: true, x, y, password: fields.password ?? "" };
}
