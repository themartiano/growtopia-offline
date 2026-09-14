// Both directions of each currency pair are stated explicitly by the pinned
// v22 item descriptions. Bucket descriptions specify opening only; ordinary
// war balloons retain their projectile behavior and are not auto-compressed.
export const TOKEN_CURRENCY_PAIRS = Object.freeze([
  [1486, 6802], // Growtoken / Mega Growtoken
  [4298, 4300], // Caduceus / Golden Caduceus
  [4354, 4356], // Wolf Ticket / Enchanted Wolf Ticket
  [4450, 4452], // Zombie Brain / Pile of Zombie Brains
  [4612, 4614], // Mac n' Cheese Star / Plethora Of Mac n' Cheese Stars
  [6418, 6734], // Buckazoid / Mega Buckazoid
].map((pair) => Object.freeze(pair)));

export const WAR_BALLOON_BUCKET_PAIRS = Object.freeze([
  [4850, 4844], [4852, 4846], [4854, 4848],
].map((pair) => Object.freeze(pair)));

const conversions = new Map();
function add(sourceID, sourceAmount, targetID, targetAmount, type) {
  conversions.set(sourceID, Object.freeze({ sourceID, sourceAmount, targetID, targetAmount, type }));
}
for (const [small, large] of TOKEN_CURRENCY_PAIRS) {
  add(small, 100, large, 1, 37);
  add(large, 1, small, 100, 37);
}
for (const [bucket, balloon] of WAR_BALLOON_BUCKET_PAIRS) add(bucket, 1, balloon, 100, 8);

export function inventoryConversionSpec(item) {
  const spec = conversions.get(item?.id);
  return spec && item.type === spec.type && item.maxAmount === 200 ? spec : null;
}

/** Consume one complete batch only after the whole resulting stack can fit. */
export function stageInventoryConversion(inventory, item, itemLookup, { maximumEntries = 250 } = {}) {
  const spec = inventoryConversionSpec(item);
  if (!spec) return { handled: false, changed: false, reason: "not-inventory-conversion" };
  const unchanged = (reason) => ({ ...spec, handled: true, changed: false, reason });
  if (!(inventory instanceof Map) || !Number.isInteger(maximumEntries) || maximumEntries < 1 || inventory.size > maximumEntries) {
    return unchanged("invalid-inventory");
  }
  const target = itemLookup?.byID?.get(spec.targetID);
  if (target?.type !== spec.type || target.maxAmount !== 200) return unchanged("conversion-catalogue-mismatch");
  const count = (id) => inventory.has(id) ? inventory.get(id) : 0;
  const sourceCount = count(spec.sourceID);
  const targetCount = count(spec.targetID);
  for (const [id, amount] of [[spec.sourceID, sourceCount], [spec.targetID, targetCount]]) {
    if (!Number.isInteger(amount) || amount < (inventory.has(id) ? 1 : 0) || amount > 200) return unchanged("invalid-inventory");
  }
  if (sourceCount < spec.sourceAmount) return unchanged("insufficient-source");
  if (targetCount + spec.targetAmount > target.maxAmount) return unchanged("target-stack-full");
  const remaining = sourceCount - spec.sourceAmount;
  const afterSize = inventory.size - (remaining === 0 ? 1 : 0) + (inventory.has(spec.targetID) ? 0 : 1);
  if (afterSize > maximumEntries) return unchanged("inventory-full");
  const after = new Map(inventory);
  if (remaining > 0) after.set(spec.sourceID, remaining);
  else after.delete(spec.sourceID);
  after.set(spec.targetID, targetCount + spec.targetAmount);
  return { ...spec, handled: true, changed: true, reason: "inventory-converted", inventory: after };
}
