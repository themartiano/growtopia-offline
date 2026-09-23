export const CHALLENGE_TIMER_ID = 3804;
export const CHALLENGE_START_FLAG_ID = 3806;
export const CHALLENGE_END_FLAG_ID = 3808;
export const CHALLENGE_FLAG_IDS = new Set([CHALLENGE_START_FLAG_ID, CHALLENGE_END_FLAG_ID]);
export const CHALLENGE_ITEM_IDS = new Set([CHALLENGE_TIMER_ID, ...CHALLENGE_FLAG_IDS]);
export const TILE_EXTRA_TYPE_CHALLENGE_FLAG = 33;
export const TILE_EXTRA_TYPE_CHALLENGE_TIMER = 45;

const MAX_ID_BYTES = 24;
const UINT32_MAX = 0xffff_ffff;

export function normalizeChallengeID(value) {
  if (typeof value !== 'string') return '';
  const normalized=value.trim().toUpperCase();
  if (!/^[A-Z0-9_-]*$/u.test(normalized) || Buffer.byteLength(normalized,'utf8')>MAX_ID_BYTES) return '';
  return normalized;
}

function uint32(value) {
  return Number.isInteger(value) && value>=0 && value<=UINT32_MAX ? value : 0;
}

export function sanitizeChallengeFlagExtra(value={}) {
  return {kind:'challenge-flag',challengeID:normalizeChallengeID(value?.challengeID ?? value?.id)};
}

export function sanitizeChallengeTimerExtra(value={}) {
  const raw=Array.isArray(value?.wireValues) ? value.wireValues : [];
  return {
    kind:'challenge-timer',
    challengeID:normalizeChallengeID(value?.challengeID ?? value?.id),
    durationSeconds:Number.isInteger(value?.durationSeconds) ? Math.max(5,Math.min(3600,value.durationSeconds)) : 60,
    prizeItemID:Number.isInteger(value?.prizeItemID) && value.prizeItemID>0 && value.prizeItemID<=0xffff ? value.prizeItemID : 0,
    prizeAmount:Number.isInteger(value?.prizeAmount) && value.prizeAmount>0 && value.prizeAmount<=200 ? value.prizeAmount : 0,
    // The exact client framing is known. Meanings of nonzero fields still need
    // a native capture, so preserve them without assigning speculative names.
    wireValues:Array.from({length:4},(_,index)=>uint32(raw[index])),
  };
}

function stringBytes(value) {
  const bytes=Buffer.from(value,'utf8');
  const framed=Buffer.alloc(2+bytes.length);
  framed.writeUInt16LE(bytes.length,0);bytes.copy(framed,2);return framed;
}

export function serializeChallengeFlagExtra(value={}) {
  const extra=sanitizeChallengeFlagExtra(value), id=stringBytes(extra.challengeID);
  return Buffer.concat([Buffer.from([TILE_EXTRA_TYPE_CHALLENGE_FLAG]),id]);
}

export function serializeChallengeTimerExtra(value={}) {
  const extra=sanitizeChallengeTimerExtra(value), id=stringBytes(extra.challengeID), fields=Buffer.alloc(16);
  extra.wireValues.forEach((entry,index)=>fields.writeUInt32LE(entry,index*4));
  return Buffer.concat([Buffer.from([TILE_EXTRA_TYPE_CHALLENGE_TIMER]),id,fields]);
}
