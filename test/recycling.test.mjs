import test from "node:test";
import assert from "node:assert/strict";
import { Variant, TankPacket } from "growtopia.js";
import { canRecycle, estimatedRecycleGemMaximum, rollRecycleGems } from "../src/recycling.mjs";
import { createCreativeControls, buildCreativeControlsDialog } from "../src/creative-controls.mjs";
import { encodeGemBalanceVariant } from "../src/gems.mjs";
import { buildLocalInventoryTrashDialog } from "../src/inventory-actions.mjs";

const block = { id: 100, name: "Ordinary item", type: 17, rarity: 35, flags: 0 };
const lookup = { byID: new Map([[100, block]]) };

test("recycling bounds follow rarity across ordinary item types, including seeds and rarity 100+", () => {
  // Wiki examples across rarity bands: Dirt/Daisy, Wooden Table, Referee Shirt,
  // Pickaxe, Note Block, Steel Block, Chandelier. No item-name reward overrides.
  for (const [rarity, maximum] of [[1,1],[3,1],[6,1],[10,2],[17,4],[30,6],[35,9],[87,22],[100,26]]) {
    for (const type of [2,8,17,18,20]) {
      assert.equal(estimatedRecycleGemMaximum({ ...block, type, rarity }, lookup), maximum);
    }
  }
  assert.equal(estimatedRecycleGemMaximum({ ...block, id:101, type:19, rarity:999 }, lookup),9);
  // Untradeable and seedless do not themselves imply gemless.
  assert.equal(estimatedRecycleGemMaximum({ ...block, flags:0x8004 }, lookup),9);
});

test("special/unpriced, gemless, basic tools and malformed seeds have no rarity reward", () => {
  for (const rarity of [-1,0,999,1000,NaN,undefined,1.5])
    assert.equal(estimatedRecycleGemMaximum({ ...block, rarity }, lookup),0);
  for (const id of [0,6,8,18,32,112])
    assert.equal(estimatedRecycleGemMaximum({ ...block, id }, lookup),0);
  assert.equal(estimatedRecycleGemMaximum({ ...block, flags2:0x20000 }, lookup),0);
  assert.equal(estimatedRecycleGemMaximum({ ...block, id:103, type:19 }, lookup),0);
  const gemlessLookup={byID:new Map([[100,{...block,flags2:0x20000}]])};
  assert.equal(estimatedRecycleGemMaximum({ ...block,id:101,type:19 },gemlessLookup),0);
  assert.equal(rollRecycleGems({ ...block,rarity:999 },200,lookup,()=>assert.fail("specials do not roll")),0);
});

test("each recycled item can award zero, intermediate or maximum gems independently", () => {
  assert.equal(rollRecycleGems(block,200,lookup,()=>0),0);
  assert.equal(rollRecycleGems(block,200,lookup,()=>1-Number.EPSILON),1800);
  const samples=[0,0.35,0.99];let draws=0;
  assert.equal(rollRecycleGems(block,3,lookup,()=>samples[draws++]),12);
  assert.equal(draws,3);
  for (const rarity of [1,3,10,35,100]) {
    const item={...block,rarity};
    assert.equal(rollRecycleGems(item,1,lookup,()=>0),0);
    assert.ok(rollRecycleGems(item,1,lookup,()=>0.99)>0);
  }
  // Stratified deterministic samples verify chance and mean increase with rarity.
  let previousPositive=0, previousTotal=0;
  for (const rarity of [1,10,35,100]) {
    let positive=0,total=0;
    for (let i=0;i<1000;i++) {
      const reward=rollRecycleGems({...block,rarity},1,lookup,()=>(i+0.5)/1000);
      positive+=Number(reward>0);total+=reward;
    }
    assert.ok(positive>previousPositive);assert.ok(total>previousTotal);
    previousPositive=positive;previousTotal=total;
  }
});

test("invalid recycling inputs fail closed and preview advertises a bound, never a guarantee", () => {
  for (const sample of [-0.1,1,NaN,Infinity,undefined])
    assert.equal(rollRecycleGems(block,1,lookup,()=>sample),null);
  for (const amount of [-1,0,1.5,Infinity,65536])
    assert.equal(rollRecycleGems(block,amount,lookup,()=>0.5),null);
  assert.equal(rollRecycleGems(block,1,lookup),null);
  assert.match(buildLocalInventoryTrashDialog(block,10,{recycle:true,maxGemsPerItem:9}),
    /0-9 gems per item; up to 90 for this full stack.*gems are not guaranteed/);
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
