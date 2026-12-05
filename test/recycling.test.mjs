import test from "node:test";
import assert from "node:assert/strict";
import { TankPacket } from "growtopia.js";
import { readFileSync } from "node:fs";
import { canRecycle, estimatedRecycleGemMaximum, rollRecycleGems, recycleRewardPolicy, recyclingPolicy, storeEstimates, estimateStoreRefund } from "../src/recycling.mjs";
import { decodeItemCatalog, buildItemLookup } from "../src/item-catalog.mjs";
import { createCreativeControls, buildCreativeControlsDialog } from "../src/creative-controls.mjs";
import { encodeGemBalanceVariant } from "../src/gems.mjs";
import { decodeVariantList } from "../src/variant-list.mjs";
import { buildLocalInventoryTrashDialog } from "../src/inventory-actions.mjs";

const block = { id: 100, name: "Ordinary item", type: 17, rarity: 35, flags: 0 };
const lookup = { byID: new Map([[100, block]]) };
const catalog = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);

test("store-price approximation normalizes quantities and preserves conservative era limits", () => {
  // Synthetic offers prove the rule does not depend on item names or IDs.
  assert.equal(estimateStoreRefund({priceGems:200,quantity:5,releaseYear:2013}),4);
  assert.equal(estimateStoreRefund({priceGems:100,quantity:3,releaseYear:2014}),3);
  assert.equal(estimateStoreRefund({priceGems:200000,quantity:1,releaseYear:2023}),null);
  assert.equal(estimateStoreRefund({priceGems:10000,quantity:1,releaseYear:2013,directPurchaseYear:2020}),null);
  for (const quantity of [0,-1,1.5,NaN,undefined])
    assert.equal(estimateStoreRefund({priceGems:200,quantity,releaseYear:2013}),null);
  for (const priceGems of [0,-1,1.5,Infinity,Number.MAX_SAFE_INTEGER])
    assert.equal(estimateStoreRefund({priceGems,quantity:1,releaseYear:2013}),null);
  assert.equal(estimateStoreRefund({priceGems:200,quantity:5,releaseYear:2013},{refundDivisor:0,latestReleaseYear:2016}),null);
});

test("store estimates are catalog-backed, labeled, seed-safe and subordinate to explicit refunds", () => {
  const ids=new Set();
  for(const offer of storeEstimates.items) {
    assert.equal(ids.has(offer.itemID),false);ids.add(offer.itemID);
    const item=catalog.byID.get(offer.itemID);
    assert.equal(item.name,offer.name);
    const expected=estimateStoreRefund(offer);
    assert.equal(recycleRewardPolicy(item,catalog).kind,expected===null?"unknown":"store-estimate");
    assert.equal(rollRecycleGems(item,3,catalog,()=>assert.fail("store estimates do not roll")),(expected??0)*3);
    assert.equal(rollRecycleGems(catalog.byID.get(item.id+1),1,catalog),0);
    assert.match(offer.source,/^https:\/\/growtopiawiki\.com\//);
  }
  const fertilizer=catalog.byID.get(228);
  assert.match(buildLocalInventoryTrashDialog(fertilizer,5,{recycle:true,recycleReward:recycleRewardPolicy(fertilizer,catalog)}),
    /Offline store estimate: 4 gems per item; 20 for this full stack/);
  assert.equal(recycleRewardPolicy(catalog.byID.get(830),catalog).maximum,50);
  assert.equal(recycleRewardPolicy(catalog.byID.get(8534),catalog).maximum,0);
});

test("documented refunds match catalog items and give fixed amounts without random draws", () => {
  for (const entry of [...recyclingPolicy.fixedRewards, ...recyclingPolicy.legacyStoreItems]) {
    const item = catalog.byID.get(entry.itemID);
    assert.equal(item.name, entry.name);
    const expected = entry.gems ?? entry.priceGems / 10;
    assert.equal(recycleRewardPolicy(item, catalog).kind, "fixed");
    assert.equal(estimatedRecycleGemMaximum(item, catalog), expected);
    assert.equal(rollRecycleGems(item, 3, catalog, () => assert.fail("fixed refunds must not roll")), expected * 3);
    // A block's breaking gemlessness is not evidence about its recycle refund.
    assert.equal(rollRecycleGems({ ...item, flags2: 0x20000 }, 1, catalog), expected);
    assert.equal(rollRecycleGems(catalog.byID.get(item.id + 1), 3, catalog), 0,
      `${item.name}'s unused seed must not inherit a fixed refund`);
    assert.match(entry.source, /^https:\/\/growtopiawiki\.com\//);
  }
});

test("refund fixtures distinguish current values, retired payouts and unverified specials", () => {
  for (const [id, expected] of [[592,2500],[830,50],[874,1],[1214,2500],[1400,4000],
    [1904,2000],[2278,4000],[10090,250],[202,5],[204,20],[206,50],[2978,800],
    [8534,0],[8538,0],[8548,0],[1796,0],[7188,0],[242,0]]) {
    assert.equal(rollRecycleGems(catalog.byID.get(id), 1, catalog), expected);
  }
  assert.equal(recycleRewardPolicy({ ...block, rarity:999 }, lookup).kind, "unknown");
  // A new store item cannot acquire a refund merely by adding a price field.
  assert.equal(rollRecycleGems({ ...block, rarity:999, priceGems:25000 }, 1, lookup), 0);
  const policy = recycleRewardPolicy(catalog.byID.get(592), catalog);
  const dialog = buildLocalInventoryTrashDialog(catalog.byID.get(592), 3, {recycle:true, recycleReward:policy});
  assert.match(dialog, /2500 gems per item; 7500 for this full stack/);
  assert.doesNotMatch(dialog, /Offline estimate|0-2500|not guaranteed/);
  assert.match(buildLocalInventoryTrashDialog(block, 3, {recycle:true, recycleReward:{kind:"unknown",maximum:0}}), /not yet verified/);
});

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
    assert.deepEqual(decodeVariantList(packet.parse()).map(entry => entry.value).slice(0, 4), ["OnSetBux", 123, 0, enabled ? 1 : 0]);
  }
  assert.match(buildCreativeControlsDialog({ accountTier: 2 }), /control_account_tier\|Account: 0 Regular, 1 Supporter, 2 Super Supporter\|2\|/);
});
