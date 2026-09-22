export const PORTRAIT_IDS = new Set([3818, 11196]);
export const isPortraitItem = item => item?.type === 88 && PORTRAIT_IDS.has(item.id);
export const PORTRAIT_EMOTIONS = Object.freeze([
  'Unconcerned', 'Happy', 'Sad', 'Tongue', 'Surprised', 'Angry', 'Talking',
  'Talking 2', 'Ecstatic', 'Crying', 'Wry', 'Sleeping', 'Sleeping 2', 'Winky',
  'Love', 'Troll', 'Vampire', 'Sabertooth', 'Mannequin', 'Chilled', 'Chilled 2',
  'Swimming', 'Eyes shut', 'Roll eyes 1', 'Roll eyes 2', 'Worried', 'Neutral',
  'Shy', 'Grumpy', 'Look left', 'Look right',
]);
const SPECIAL_STATE_HEADWEAR = new Set([5712, 10044]);
const u32 = (v, fallback = 0) => Number.isInteger(v) && v >= 0 && v <= 0xffffffff ? v : fallback;
export const portraitText = value => typeof value === 'string' ? [...value.replace(/[\x00-\x1f|]/g, ' ')].slice(0, 100).join('') : '';

export function sanitizePortraitExtra(value = {}, { itemLookup } = {}) {
  const v = value && typeof value === 'object' ? value : {};
  const clothing = (key, bodyPart) => {
    const id = v[key], item = itemLookup?.byID?.get(id);
    return Number.isInteger(id) && id > 0 && id <= 65535 && item?.type === 20 && item.bodyPart === bodyPart ? id : 0;
  };
  const extra = {
    kind: 'portrait', label: portraitText(v.label),
    // Native zero hides the face; other values are the expression index + 1.
    expression: Number.isInteger(v.expression) && v.expression >= 0 && v.expression <= PORTRAIT_EMOTIONS.length ? v.expression : 0,
    charState: u32(v.charState), hairColor: u32(v.hairColor), skinColor: u32(v.skinColor, 0xffffffff),
    face: clothing('face', 4), hat: clothing('hat', 0), hair: clothing('hair', 7),
    headType: Number.isInteger(v.headType) && v.headType >= 0 && v.headType <= 6 ? v.headType : 6,
  };
  if ([extra.face, extra.hat, extra.hair].some(id => SPECIAL_STATE_HEADWEAR.has(id))) {
    extra.outfitState = u32(v.outfitState); extra.outfitState2 = u32(v.outfitState2);
  }
  if (extra.hat === 12958) extra.infinityCrownData = portraitText(v.infinityCrownData);
  return extra;
}

// v27 extra 48: text, three u32 words, skin RGBA, face/hat/hair u16,
// optional special-outfit state words, head type, optional Infinity Crown text.
export function serializePortraitExtra(value, options) {
  const e = sanitizePortraitExtra(value, options), label = Buffer.from(e.label);
  const special = Object.hasOwn(e, 'outfitState');
  const crown = e.hat === 12958 ? Buffer.from(e.infinityCrownData) : null;
  const b = Buffer.alloc(29 + label.length + (special ? 8 : 0) + (crown ? 2 + crown.length : 0));
  b[0] = 48; b.writeUInt16LE(label.length, 1); label.copy(b, 3);
  let offset = 3 + label.length;
  for (const field of ['expression', 'charState', 'hairColor', 'skinColor']) { b.writeUInt32LE(e[field], offset); offset += 4; }
  for (const field of ['face', 'hat', 'hair']) { b.writeUInt16LE(e[field], offset); offset += 2; }
  if (special) { b.writeUInt32LE(e.outfitState, offset); b.writeUInt32LE(e.outfitState2, offset + 4); offset += 8; }
  b.writeUInt32LE(e.headType, offset); offset += 4;
  if (crown) { b.writeUInt16LE(crown.length, offset); crown.copy(b, offset + 2); }
  return b;
}
