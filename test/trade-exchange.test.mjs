import { MAX_INVENTORY_ENTRIES } from "../src/inventory-codec.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { planTradeExchange } from "../src/trade-exchange.mjs";

const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const player = (userID, inventory, offer, clothing = {}) => ({ userID, inventory: new Map(inventory), offer: new Map(offer), clothing });
const plan = (left, right, options = {}) => planTradeExchange(left, right, { itemLookup, ...options });
const total = (left, right, id) => (left.inventory.get(id) ?? 0) + (right.inventory.get(id) ?? 0);

test("trade stages a conserved two-player exchange and gift without mutating authoritative inputs", () => {
  const left = player(1, [[2, 200], [242, 100]], [[2, 70]]);
  const right = player(2, [[2, 100], [1796, 1]], [[1796, 1]]);
  const before = structuredClone([left, right]);
  const result = plan(left, right);
  assert.equal(result.accepted, true);
  assert.deepEqual(result.left.inventory, new Map([[2, 130], [242, 100], [1796, 1]]));
  assert.deepEqual(result.right.inventory, new Map([[2, 170]]));
  assert.deepEqual([left, right], before);
  for (const id of [2, 242, 1796]) assert.equal(total(left, right, id), total(result.left, result.right, id));
  right.offer.clear();
  const gift = plan(left, right);
  assert.equal(gift.accepted, true);
  assert.equal(gift.right.inventory.get(1796), 1);
  assert.equal(gift.left.inventory.has(1796), false);
});

test("both outgoing offers free backpack slots and stack capacity before either incoming offer", () => {
  const left = player(1, [[2, 200]], [[2, 200]]), right = player(2, [[4, 200]], [[4, 200]]);
  const swapped = plan(left, right, { maximumInventoryEntries: 1 });
  assert.equal(swapped.accepted, true);
  assert.deepEqual(swapped.left.inventory, new Map([[4, 200]]));
  assert.deepEqual(swapped.right.inventory, new Map([[2, 200]]));
  left.inventory.set(4, 180); left.offer.set(2, 50); right.offer.set(4, 30);
  const overflow = plan(left, right);
  assert.equal(overflow.reason, "trade-stack-full");
  assert.equal(overflow.side, "left");
  right.inventory.set(2, 200); right.offer.set(2, 50);
  left.offer.set(4, 30);
  assert.equal(plan(left, right).accepted, true);
});

test("failure for either participant never publishes one successful half or mutates offers", () => {
  for (const reverse of [false, true]) {
    const pair = [player(1, [[2, 10]], [[2, 10]]), player(2, [[4, 200]], [])];
    if (reverse) pair.reverse();
    const before = structuredClone(pair);
    const result = plan(...pair, { maximumInventoryEntries: 1 });
    assert.equal(result.reason, "trade-inventory-full");
    assert.equal(result.side, reverse ? "left" : "right");
    assert.equal(result.left, undefined); assert.equal(result.right, undefined);
    assert.deepEqual(pair, before);
  }
});

test("trade rechecks ownership, protected and untradeable items and special ownership keys", () => {
  const right = player(2, [], []);
  assert.equal(plan(player(1, [[2, 1]], [[2, 2]]), right).reason, "trade-item-not-owned");
  for (const id of [18, 32]) assert.equal(plan(player(1, [[id, 1]], [[id, 1]]), right).reason, "trade-item-rejected");
  const untradeable = [...itemLookup.byID.values()].find(item => item.id > 32 && (item.flags & 0x8000));
  assert.ok(untradeable);
  assert.equal(plan(player(1, [[untradeable.id, 1]], [[untradeable.id, 1]]), right).reason, "trade-item-rejected");
  for (const id of [1424, 5816]) assert.equal(plan(player(1, [[id, 1]], [[id, 1]]), right).accepted, false);
  assert.equal(plan(player(1, [[65535, 1]], [[65535, 1]]), right).reason, "trade-item-rejected");
  assert.equal(plan(player(2, [[2, 1]], [[2, 1]]), right).reason, "trade-same-player");
  assert.equal(plan(player(1, [], []), right).reason, "trade-empty");
});

test("trade rejects malformed quantities, IDs, inventories, offer limits and capacities", () => {
  const right = player(2, [], []);
  for (const count of [0, -1, 201, 1.5, NaN, Infinity, "1"]) {
    assert.equal(plan(player(1, [[2, 200]], [[2, count]]), right).reason, "trade-invalid-offer");
    assert.equal(plan(player(1, [[2, count]], [[2, 1]]), right).reason, "trade-invalid-player");
  }
  for (const id of [0, -1, 65536, 1.5, NaN, "2"]) {
    assert.equal(plan(player(1, [[2, 200]], [[id, 1]]), right).reason, "trade-invalid-offer");
  }
  const five = [2, 4, 6, 8, 10].map(id => [id, 1]);
  assert.equal(plan(player(1, five, five), right).reason, "trade-too-many-items");
  for (const limit of [0, -1, MAX_INVENTORY_ENTRIES + 1, NaN, 1.5]) assert.equal(plan(player(1, [], []), right,
    { maximumInventoryEntries: limit }).reason, "trade-invalid-options");
  assert.equal(plan({ userID: 1, inventory: {}, offer: new Map() }, right).accepted, false);
});

test("whole fish exchange preserves weights and rejects partial fish or duplicate species", () => {
  const fish = [...itemLookup.byID.values()].find(item => item.type === 64 && !(item.flags & 0x8000));
  assert.ok(fish);
  const left = player(1, [[fish.id, 20]], [[fish.id, 10]]), right = player(2, [], []);
  assert.equal(plan(left, right).reason, "trade-whole-fish-required");
  left.offer.set(fish.id, 20);
  const gift = plan(left, right);
  assert.equal(gift.accepted, true); assert.equal(gift.right.inventory.get(fish.id), 20);
  right.inventory.set(fish.id, 30);
  assert.equal(plan(left, right).reason, "trade-fish-already-held");
  right.offer.set(fish.id, 30);
  const swap = plan(left, right);
  assert.equal(swap.accepted, true);
  assert.equal(swap.left.inventory.get(fish.id), 30); assert.equal(swap.right.inventory.get(fish.id), 20);
});

test("last-copy clothing removal follows the final inventory and does not equip received items", () => {
  const left = player(1, [[156, 1]], [[156, 1]], { back: 156 }), right = player(2, [], []);
  const gift = plan(left, right);
  assert.equal(gift.accepted, true); assert.equal(gift.left.clothing.back, 0);
  assert.equal(gift.left.clothingChanged, true); assert.equal(gift.right.clothing.back, 0);
  assert.equal(left.clothing.back, 156);
  right.inventory.set(156, 1); right.offer.set(156, 1);
  const swap = plan(left, right);
  assert.equal(swap.accepted, true); assert.equal(swap.changed, false);
  assert.equal(swap.left.clothing.back, 156); assert.equal(swap.left.clothingChanged, false);
});

test("generated trade offers conserve every item or leave both inputs unchanged on rejection", () => {
  let seed = 91837;
  const random = limit => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % limit; };
  const ids = [2, 4, 242, 1796];
  for (let n = 0; n < 500; n++) {
    const pair = [1, 2].map(userID => {
      const inventory = ids.map(id => [id, 1 + random(200)]);
      return player(userID, inventory, inventory.flatMap(([id, count]) => random(2) ? [[id, 1 + random(count)]] : []));
    });
    const before = structuredClone(pair), result = plan(...pair);
    assert.deepEqual(pair, before);
    if (!result.accepted) { assert.equal(result.left, undefined); continue; }
    for (const id of ids) assert.equal(total(...pair, id), total(result.left, result.right, id));
    for (const after of [result.left, result.right]) assert.ok([...after.inventory.values()].every(n => n > 0 && n <= 200));
  }
});

test('a real 500-entry backpack rejects a new gift but permits a slot-releasing swap',()=>{
 const filler=[...itemLookup.byID.values()].filter(item=>item.id>0&&![2,4,112].includes(item.id)).slice(0,MAX_INVENTORY_ENTRIES-1).map(item=>[item.id,1]);
 const left=player(1,[[2,1],...filler],[]),right=player(2,[[4,1]],[[4,1]]);
 assert.equal(left.inventory.size,500);
 const before=structuredClone([left,right]);assert.equal(plan(left,right).accepted,false);assert.deepEqual([left,right],before);
 left.offer.set(2,1);const exchanged=plan(left,right);assert.equal(exchanged.accepted,true);assert.equal(exchanged.left.inventory.size,500);assert.equal(exchanged.left.inventory.has(2),false);assert.equal(exchanged.left.inventory.get(4),1);assert.equal(exchanged.right.inventory.get(2),1);
});
