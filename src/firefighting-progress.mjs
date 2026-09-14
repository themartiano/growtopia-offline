// A player earns one Highly Combustible Box for each 100 fires put out.
// Gurotopia 74603b427823dea5ebe0bc35aa1efdd0311ae80e: remove_fire.
export const FIRES_PER_BOX = 100;

export function isFireCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}
