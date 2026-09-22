import { isDeepStrictEqual } from 'node:util';
import { PORTRAIT_IDS, PORTRAIT_EMOTIONS, portraitText, sanitizePortraitExtra } from './portrait-extra.mjs';
import { tileEditPermission } from './lock-permissions.mjs';

export const PORTRAIT_PAINT_IDS = Object.freeze([3478, 3480, 3482, 3484, 3486, 3488, 3490]);
export const portraitSnapshot = tile => JSON.stringify({ fg: tile?.fg, extra: tile?.extra });
const field = v => typeof v === 'string' ? v.replace(/\|+$/, '') : '';

export function buildPortraitDialog(world, x, y, playerUserID) {
  const tile = world.tileAt(x, y);
  if (!PORTRAIT_IDS.has(tile?.fg)) return null;
  const e = sanitizePortraitExtra(tile.extra, { itemLookup: world.itemLookup });
  const lines = ['set_default_color|`o', `add_label_with_icon|big|Portrait|left|${tile.fg}|`,
    `embed_data|tilex|${x}`, `embed_data|tiley|${y}`];
  if (!tileEditPermission(world, tile, { playerUserID }).accepted) {
    lines.push(`add_textbox|${e.label || 'Untitled portrait'}|left|`, 'end_dialog|portrait_edit||Close|');
  } else if (!e.expression) {
    lines.push('add_textbox|Paint a player using 2 buckets of each color: Red, Yellow, Green, Aqua, Blue, Purple and Charcoal. No Paintbrush is needed.|left|',
      'add_player_picker|playerNetID|Choose a player to paint|',
      'add_button|paint_self|Paint myself|noflags|0|0|', 'end_dialog|portrait_edit|Cancel|Paint|');
  } else {
    lines.push(`add_text_input|portrait_title|Title|${e.label}|100|`,
      `add_smalltext|Expression: ${PORTRAIT_EMOTIONS[e.expression - 1]}|`,
      'add_button|expressions|Change expression|noflags|0|0|',
      'add_button|erase|Erase portrait (4 Varnish)|noflags|0|0|', 'end_dialog|portrait_edit|Cancel|Save|');
  }
  return lines.join('\n');
}

export function buildPortraitExpressionDialog(world, x, y, label = world.tileAt(x,y).extra?.label) {
  return ['set_default_color|`o', `add_label_with_icon|big|Choose an expression|left|${world.tileAt(x,y).fg}|`,
    `embed_data|tilex|${x}`, `embed_data|tiley|${y}`,
    `add_text_input|portrait_title|Title|${portraitText(label)}|100|`,
    ...PORTRAIT_EMOTIONS.map((name, i) => `add_button|emotion_${i}|${name}|noflags|0|0|`),
    'end_dialog|portrait_expression|Cancel||'].join('\n');
}

// Run against staged world/inventory copies. The server binds a live subject
// connection itself; appearance bytes are never accepted from dialog fields.
export function applyPortraitDialogReturn(world, fields, { inventory, itemLookup = world.itemLookup, playerUserID, portraitSubject } = {}) {
  const x = /^\d{1,3}$/.test(field(fields.tilex)) ? Number(field(fields.tilex)) : -1;
  const y = /^\d{1,3}$/.test(field(fields.tiley)) ? Number(field(fields.tiley)) : -1;
  const reject = reason => ({ accepted: false, changed: false, reason, x, y });
  const tile = world.tileAt(x,y);
  if (!PORTRAIT_IDS.has(tile?.fg)) return reject('portrait-gone');
  const button = field(fields.buttonClicked);
  if (['Cancel', 'Close'].includes(button)) return { accepted: true, changed: false, reason: 'portrait-cancelled', x, y };
  if (!tileEditPermission(world, tile, { playerUserID }).accepted) return reject('tile-edit-access-required');
  const before = sanitizePortraitExtra(tile.extra, { itemLookup });
  let extra = before, cost = [];
  if (fields.dialog_name === 'portrait_expression') {
    if (!before.expression || !/^emotion_\d{1,2}$/.test(button)) return reject('invalid-portrait-expression');
    const expression = Number(button.slice(8)) + 1;
    if (expression > PORTRAIT_EMOTIONS.length) return reject('invalid-portrait-expression');
    extra = { ...before, expression, label: typeof fields.portrait_title === 'string' ? portraitText(fields.portrait_title) : before.label };
  } else if (fields.dialog_name !== 'portrait_edit') return reject('wrong-portrait-dialog');
  else if (before.expression) {
    if (button === 'erase') { cost = [[3492, 4]]; extra = sanitizePortraitExtra({}, { itemLookup }); }
    else if (button === 'Save' && typeof fields.portrait_title === 'string') extra = { ...before, label: portraitText(fields.portrait_title) };
    else return reject('invalid-portrait-action');
  } else {
    if (!['', 'Paint', 'paint_self'].includes(button) || !portraitSubject) return reject('portrait-subject-unavailable');
    const subject = portraitSubject;
    extra = sanitizePortraitExtra({ label: subject.displayName, expression: 1,
      face: subject.clothing?.face, hat: subject.clothing?.hat, hair: subject.clothing?.hair,
      skinColor: subject.characterProfile?.skinColor ?? subject.profile?.skinColor,
      charState: subject.characterProfile?.charState, hairColor: 0xffffffff,
      outfitState: subject.characterProfile?.charState, outfitState2: subject.characterProfile?.char2State,
      headType: subject.headType, infinityCrownData: subject.infinityCrownData,
    }, { itemLookup });
    cost = PORTRAIT_PAINT_IDS.map(id => [id, 2]);
  }
  if (cost.some(([id, count]) => !Number.isInteger(inventory?.get(id)) || inventory.get(id) < count)) return reject('not-enough-portrait-paint');
  for (const [id, count] of cost) { const left = inventory.get(id) - count; if (left) inventory.set(id,left); else inventory.delete(id); }
  tile.extra = extra;
  return { accepted: true, changed: !isDeepStrictEqual(before, extra), inventoryChanged: cost.length > 0, x, y,
    reason: button === 'erase' ? 'portrait-erased' : cost.length ? 'portrait-painted' : 'portrait-updated' };
}
