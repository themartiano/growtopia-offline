import test from "node:test";
import assert from "node:assert/strict";
import { Variant, TankPacket } from "growtopia.js";
import { canRecycle, estimatedRecycleGems } from "../src/recycling.mjs";
import { createCreativeControls, buildCreativeControlsDialog } from "../src/creative-controls.mjs";
import { encodeGemBalanceVariant } from "../src/gems.mjs";
import { buildLocalInventoryTrashDialog } from "../src/inventory-actions.mjs";

test("estimated recycling rewards exclude special, unpriced, high-rarity and untradeable items", () => {
  const block = { id: 100, name: "Block", type: 17, rarity: 34, flags: 0 };
  const lookup = { byID: new Map([[100, block]]) };
  assert.equal(estimatedRecycleGems(block, lookup), 3);
  for (const rarity of [1, 3, 9]) assert.equal(estimatedRecycleGems({ ...block, rarity }, lookup), 1);
  assert.equal(estimatedRecycleGems({ ...block, id: 8, rarity: 1 }, lookup), 0);
  assert.equal(estimatedRecycleGems({ ...block, id: 101, type: 19 }, lookup), 3);
  for (const type of [3, 8, 20, 64, 100]) assert.equal(estimatedRecycleGems({ ...block, type }, lookup), 0);
  for (const rarity of [-1, 0, 100, 999, NaN, undefined]) assert.equal(estimatedRecycleGems({ ...block, rarity }, lookup), 0);
  assert.equal(estimatedRecycleGems({ ...block, flags: 0x8000 }, lookup), 0);
  assert.equal(estimatedRecycleGems({ ...block, id: 103, type: 19 }, lookup), 0);
  assert.match(buildLocalInventoryTrashDialog(block, 10, { recycle: true, gemsPerItem: 3 }), /3 gems per item; 30 for this full stack/);
});

test("account tiers preserve native signed gem fields and switch only the recycle label", () => {
  for (const tier of [undefined, -1, 0, 1, 2, 3, "1"]) {
    const controls = createCreativeControls({ accountTier: tier });
    const enabled = tier === 1 || tier === 2;
    assert.equal(canRecycle(controls), enabled);
    const packet = TankPacket.from({ type: 1, netID: -1, state: 8, data: () => encodeGemBalanceVariant(123, { recycle: enabled }) });
    assert.deepEqual(Variant.toArray(packet.parse()).map(entry => entry.value).slice(0, 4), ["OnSetBux", 123, 0, enabled ? 1 : 0]);
  }
  assert.match(buildCreativeControlsDialog({ accountTier: 2 }), /control_account_tier\|Account: 0 Regular, 1 Supporter, 2 Super Supporter\|2\|/);
});
