import { MAX_INVENTORY_ENTRIES } from "../src/inventory-codec.mjs";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
import { LOCK_CURRENCY_ACTION, stageLockCurrency } from "../src/lock-behavior.mjs";
import { PUMPKIN_CANDY_REQUIREMENTS, HAZMAT_CRAFTING_OUTFIT, RADIOACTIVE_BIT_RECIPES, INVENTORY_CRAFT_RECIPES, inventoryConversionSpec, stageInventoryConversion, TOKEN_CURRENCY_PAIRS, WAR_BALLOON_BUCKET_PAIRS } from "../src/inventory-conversions.mjs";
import { clothingSlotForItem, createClothingSlots } from "../src/wearable-effects.mjs";

const { items } = decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url)));
const lookup = buildItemLookup(items);
const item = (id) => lookup.byID.get(id);
const convert = (inventory, id, options) => stageInventoryConversion(inventory, item(id), lookup, options);

test("Demented Cowl consumes only Pumpkin Candy and requires all twelve retained backpack items", () => {
  assert.deepEqual(PUMPKIN_CANDY_REQUIREMENTS.map(({itemID})=>item(itemID).name),[
    "Killer Doctor's Cap","Killer Doctor's Face Mask","Killer Doctor's Pants","Killer Doctor's Smock",
    "Fish Monster Mask","Demon Clown Mask","Looming Shadows","Hanging Bats","Plastic Ghost",
    "Totally Harmless Doll","Iron Maiden","Neon Voodoo Mask - Pure White",
  ]);
  const inventory=new Map([[5256,100],...PUMPKIN_CANDY_REQUIREMENTS.map(({itemID})=>[itemID,1])]);
  const before=new Map(inventory);
  const result=convert(inventory,5256,{maximumEntries:inventory.size});
  assert.equal(result.changed,true);assert.equal(result.inventory.get(5234),1);
  assert.equal(result.inventory.has(5256),false);
  assert.equal(result.clothing,undefined);
  for(const {itemID} of PUMPKIN_CANDY_REQUIREMENTS) {
    assert.equal(result.inventory.get(itemID),1);
    for(const count of [undefined,0,-1,1.5,201,NaN,"1"]) {
      const missing=new Map(inventory);
      if(count===undefined) missing.delete(itemID);else missing.set(itemID,count);
      const rejected=convert(missing,5256);
      assert.equal(rejected.reason,"missing-required-items");assert.equal(rejected.missingItemID,itemID);
      assert.equal(missing.get(5256),100);assert.equal(missing.has(5234),false);
    }
  }
  assert.deepEqual(inventory,before);
  inventory.set(5256,99);assert.equal(convert(inventory,5256).reason,"insufficient-source");
  inventory.set(5256,101);assert.equal(convert(inventory,5256,{maximumEntries:inventory.size}).reason,"inventory-full");
  inventory.set(5234,200);assert.equal(convert(inventory,5256).reason,"target-stack-full");
  const mismatched={byID:new Map(lookup.byID)};
  mismatched.byID.set(5246,{...item(5246),type:17});
  assert.equal(stageInventoryConversion(before,item(5256),mismatched).reason,"conversion-catalogue-mismatch");
});

test("twenty-eight evidenced crafting recipes consume one batch and produce the correct catalogue item", () => {
  assert.deepEqual(INVENTORY_CRAFT_RECIPES.map(({ sourceID, sourceAmount, targetID }) => [item(sourceID).name, sourceAmount, item(targetID).name]), [
    ["Dragon Bone", 20, "Skeletal Dragon Claw"],
    ["Lock of Black Fur", 25, "Black Cat Leash"],
    ["Devil Wing Fragment", 4, "Devil Wings"],
    ["Party Confetti", 100, "Weather Machine - Party"],
    ["Emerald Shard", 200, "Emerald Lock"],
    ["Ruby Shard", 200, "Ruby Lock"],
    ["Comet Dust", 200, "Starseed"],
    ["Antimatter Dust", 200, "Galactic Starseed"],
    ["Cape Tatters", 25, "Vampire Cape"],
    ["Zorbnik DNA", 10, "Zorbnik Leash"],
    ["Blarney Pebble", 10, "Pet Leprechaun"],
    ["Extractium Shard", 10, "Extractium Ore"],
    ["Vaccine Drop", 100, "UV Vaccine"],
    ["Cloverleaf", 4, "Lucky Clover"],
    ["Mutated Cell", 200, "Mutated Seed"],
    ["Party Tunes", 100, "Party Boombox"],
    ["Silk Thread - Red", 100, "Silk Bolt - Red"],
    ["Silk Thread - Green", 100, "Silk Bolt - Green"],
    ["Silk Thread - Blue", 100, "Silk Bolt - Blue"],
    ["Silk Thread - Black", 100, "Silk Bolt - Black"],
    ["Silk Thread - White", 100, "Silk Bolt - White"],
    ["Silk Thread - Grey", 100, "Silk Bolt - Grey"],
    ["Silk Thread - Yellow", 100, "Silk Bolt - Yellow"],
    ["Silk Thread - Purple", 100, "Silk Bolt - Purple"],
    ["Silk Thread - Aqua", 100, "Silk Bolt - Aqua"],
    ["Wood Chips", 200, "Woven Wood Bolt"],
    ["Wool", 100, "Wool Bolt"],
    ["Teeny Wing Fragment", 16, "Teeny Devil Wings"],
  ]);
  for (const { sourceID, sourceAmount, targetID, targetType, equip } of INVENTORY_CRAFT_RECIPES) {
    assert.equal(item(sourceID).type, 8);
    assert.equal(item(targetID).type, targetType);
    const before = new Map([[sourceID, 200], [targetID, 1], [2, 17]]);
    const clothing = createClothingSlots({ hand: 98, back: 156, hat: 48 });
    const crafted = convert(before, sourceID, { clothing });
    assert.equal(crafted.changed, true);
    assert.equal(crafted.inventory.get(sourceID) ?? 0, 200 - sourceAmount);
    assert.equal(crafted.inventory.get(targetID), 2);
    assert.equal(crafted.inventory.get(2), 17);
    if (equip) {
      const slot = clothingSlotForItem(item(targetID));
      assert.deepEqual(crafted.clothing, { ...clothing, [slot]: targetID });
      const another = convert(new Map([[sourceID, sourceAmount], [targetID, 2]]), sourceID, { clothing: crafted.clothing });
      assert.equal(another.clothing[slot], targetID, "crafting an already equipped item must not unequip it");
    } else assert.equal(crafted.clothing, undefined);
    assert.equal(clothing.hand, 98);
    assert.deepEqual([...before], [[sourceID, 200], [targetID, 1], [2, 17]]);
    assert.equal(convert(new Map([[sourceID, sourceAmount - 1]]), sourceID).reason, "insufficient-source");
    assert.equal(convert(new Map([[sourceID, sourceAmount], [targetID, 200]]), sourceID).reason, "target-stack-full");
    const freed = convert(new Map([[sourceID, sourceAmount]]), sourceID, { maximumEntries: 1 });
    assert.deepEqual([...freed.inventory], [[targetID, 1]]);
    if (sourceAmount < 200) assert.equal(convert(new Map([[sourceID, sourceAmount + 1]]), sourceID, { maximumEntries: 1 }).reason, "inventory-full");
  }
  for (const [id, expression] of [[2000, /twenty/], [1212, /25/], [1234, /four/], [2410, /200/], [4426, /200/], [3110, /25/], [1152, /10/], [1510, /ten/]]) {
    assert.match(item(id).description, expression);
  }
});

test("silk conversion keeps colors independent and leaves a full matching bolt unchanged", () => {
  const inventory=new Map([[3318,99],[3320,200],[3336,17],[3338,200]]);
  const before=new Map(inventory);
  assert.equal(convert(inventory,3318).reason,"insufficient-source","green threads cannot complete a red batch");
  assert.equal(convert(inventory,3320).reason,"target-stack-full","space in the red bolt does not accept green output");
  assert.deepEqual(inventory,before);
  inventory.set(3338,199);
  const green=convert(inventory,3320);
  assert.equal(green.inventory.get(3320),100);
  assert.equal(green.inventory.get(3338),200);
  assert.equal(green.inventory.get(3318),99);
  assert.equal(green.inventory.get(3336),17);
  assert.equal(green.inventory.has(4804),false,"ordinary threads cannot craft Floral bolts");
});

test("crafting validates target family and equip slot before consuming ingredients", () => {
  for (const changed of [{ type: 8 }, { bodyPart: 99 }, { maxAmount: 0 }]) {
    const target = { ...item(1998), ...changed };
    const inventory = new Map([[2000, 20]]);
    const staged = stageInventoryConversion(inventory, item(2000), { byID: new Map([[1998, target]]) });
    assert.equal(staged.reason, "conversion-catalogue-mismatch");
    assert.equal(inventory.get(2000), 20);
  }
});

test("crafted clothing and inventory persist together, with failed writes leaving both unchanged", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-crafting-"));
  try {
    const store = new LocalSandboxStore(directory);
    const inventory = new Map([[2000, 20], [98, 1]]);
    const clothing = createClothingSlots({ hand: 98 });
    store.savePlayerState(inventory, clothing, {}, null, { displayName: "Crafter" }, 57, 101);
    const before = store.loadPlayerState();
    const staged = convert(inventory, 2000, { clothing });
    const blocked = join(directory, "player.json.tmp");
    mkdirSync(blocked);
    const save = () => store.savePlayerState(staged.inventory, staged.clothing, before.controls, before.respawn, before.profile, before.gems, before.firesExtinguished);
    assert.throws(save);
    assert.deepEqual(store.loadPlayerState(), before);
    assert.equal(clothing.hand, 98);
    assert.equal(inventory.get(2000), 20);
    rmSync(blocked, { recursive: true });
    save();
    const restored = new LocalSandboxStore(directory).loadPlayerState();
    assert.equal(restored.clothing.hand, 1998);
    assert.deepEqual(restored.inventory, new Map([[98, 1], [1998, 1]]));
    assert.equal(restored.gems, 57);
    assert.equal(restored.firesExtinguished, 101);
    assert.equal(restored.profile.displayName, "Crafter");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("all six currency pairs and three bucket openings match their exact catalogue descriptions", () => {
  const expectedNames = [
    ["Growtoken", "Mega Growtoken"], ["Caduceus", "Golden Caduceus"],
    ["Wolf Ticket", "Enchanted Wolf Ticket"], ["Zombie Brain", "Pile of Zombie Brains"],
    ["Mac n' Cheese Star", "Plethora Of Mac n' Cheese Stars"], ["Buckazoid", "Mega Buckazoid"],
  ];
  assert.deepEqual(TOKEN_CURRENCY_PAIRS.map((pair) => pair.map((id) => item(id).name)), expectedNames);
  for (const pair of TOKEN_CURRENCY_PAIRS) for (const id of pair) {
    assert.equal(item(id).type, 37);
    assert.equal(item(id).maxAmount, 200);
    assert.match(item(id).description, /100/u);
    assert.match(item(id).description, /tap.*inventory/iu);
  }
  for (const [bucket, balloon] of WAR_BALLOON_BUCKET_PAIRS) {
    assert.equal(item(bucket).name, `Bucket of ${item(balloon).name}s`);
    assert.ok(item(bucket).description.includes(`100 ${item(balloon).name}s`));
    assert.match(item(bucket).description, /Double-tap.*inventory.*convert/iu);
    assert.equal(inventoryConversionSpec(item(balloon)), null);
  }
});

test("every currency conserves value through compression and expansion without changing its input", () => {
  for (const [small, large] of TOKEN_CURRENCY_PAIRS) {
    const original = new Map([[small, 150], [large, 1], [2, 17]]);
    const compressed = convert(original, small);
    assert.equal(compressed.changed, true);
    assert.deepEqual([...compressed.inventory], [[small, 50], [large, 2], [2, 17]]);
    assert.deepEqual([...original], [[small, 150], [large, 1], [2, 17]]);
    const expanded = convert(compressed.inventory, large);
    assert.equal(expanded.changed, true);
    assert.deepEqual(expanded.inventory, original);
    assert.equal(convert(new Map([[small, 99]]), small).reason, "insufficient-source");
    assert.equal(convert(new Map(), large).reason, "insufficient-source");
  }
});

test("conversion accounts for freed source slots and rejects partial or overflowing results", () => {
  const full = new Map(Array.from({ length: MAX_INVENTORY_ENTRIES - 1 }, (_, index) => [10_000 + index, 1]));
  full.set(1486, 100);
  const fits = convert(full, 1486);
  assert.equal(fits.inventory.size, MAX_INVENTORY_ENTRIES);
  assert.equal(fits.inventory.has(1486), false);
  assert.equal(fits.inventory.get(6802), 1);
  full.set(1486, 101);
  assert.equal(convert(full, 1486).reason, "inventory-full");
  assert.equal(full.get(1486), 101);
  assert.equal(full.has(6802), false);
  assert.equal(convert(new Map([[1486, 100], [6802, 200]]), 1486).reason, "target-stack-full");
  assert.equal(convert(new Map([[1486, 101], [6802, 1]]), 6802).reason, "target-stack-full");
  for (const count of [-1, 0, 201, NaN, 1.5, "100"]) {
    assert.equal(convert(new Map([[1486, count]]), 1486).reason, "invalid-inventory");
  }
  assert.equal(stageInventoryConversion(new Map([[1486, 100]]), { ...item(1486), type: 8 }, lookup).handled, false);
  assert.equal(stageInventoryConversion(new Map([[1486, 100]]), item(1486), { byID: new Map([[6802, { ...item(6802), type: 8 }]]) }).reason, "conversion-catalogue-mismatch");
});

test("each bucket consumes exactly one bucket for 100 matching balloons and never creates the reverse action", () => {
  for (const [bucket, balloon] of WAR_BALLOON_BUCKET_PAIRS) {
    const source = new Map([[bucket, 2], [balloon, 100]]);
    const opened = convert(source, bucket);
    assert.equal(opened.inventory.get(bucket), 1);
    assert.equal(opened.inventory.get(balloon), 200);
    assert.equal(convert(opened.inventory, bucket).reason, "target-stack-full");
    assert.deepEqual([...source], [[bucket, 2], [balloon, 100]]);
    assert.equal(convert(source, balloon).handled, false);
    assert.deepEqual([...convert(new Map([[bucket, 1]]), bucket).inventory], [[balloon, 100]]);
  }
});

test("conversion after-images survive reload and failed writes preserve live inventory and gems", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-conversion-"));
  try {
    const store = new LocalSandboxStore(directory, { itemLookup: lookup });
    const original = new Map([[1486, 100], [2, 17]]);
    store.savePlayerState(original, {}, {}, null, { displayName: "Token Keeper" }, 57);
    const player = store.loadPlayerState();
    const staged = convert(player.inventory, 1486);
    const blocked = join(directory, "player.json.tmp");
    mkdirSync(blocked);
    assert.throws(() => store.savePlayerState(staged.inventory, player.clothing, player.controls, player.respawn, player.profile, player.gems));
    assert.deepEqual(player.inventory, original);
    assert.deepEqual(store.loadPlayerState().inventory, original);
    assert.equal(store.loadPlayerState().gems, 57);
    rmSync(blocked, { recursive: true });
    store.savePlayerState(staged.inventory, player.clothing, player.controls, player.respawn, player.profile, player.gems);
    const restored = new LocalSandboxStore(directory, { itemLookup: lookup }).loadPlayerState();
    assert.deepEqual(restored.inventory, staged.inventory);
    assert.equal(restored.gems, 57);
    assert.equal(restored.profile.displayName, "Token Keeper");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("all lock conversions stage independently and remain unchanged on a failed save", () => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-lock-conversion-"));
  try {
    const store = new LocalSandboxStore(directory);
    for (const [source, count, action, target, produced] of [
      [242, 100, LOCK_CURRENCY_ACTION.COMPRESS_WORLD_LOCKS, 1796, 1],
      [1796, 1, LOCK_CURRENCY_ACTION.SHATTER_DIAMOND_LOCK, 242, 100],
      [1796, 100, LOCK_CURRENCY_ACTION.COMPRESS_DIAMOND_LOCKS, 7188, 1],
      [7188, 1, LOCK_CURRENCY_ACTION.SHATTER_BLUE_GEM_LOCK, 1796, 100],
    ]) {
      const before = new Map([[source, count], [2, 17]]);
      store.savePlayerState(before, {}, {}, null, {}, 57);
      const staged = stageLockCurrency(before, action);
      assert.equal(staged.changed, true);
      assert.deepEqual([...before], [[source, count], [2, 17]]);
      assert.equal(staged.inventory.has(source), false);
      assert.equal(staged.inventory.get(target), produced);
      const blocked = join(directory, "player.json.tmp");
      mkdirSync(blocked);
      assert.throws(() => store.savePlayerState(staged.inventory));
      assert.deepEqual(store.loadPlayerState().inventory, before);
      assert.equal(store.loadPlayerState().gems, 57);
      rmSync(blocked, { recursive: true });
      store.savePlayerState(staged.inventory);
      assert.deepEqual(store.loadPlayerState().inventory, staged.inventory);
      assert.equal(store.loadPlayerState().gems, 57);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});


test("radioactive bits require every owned Hazmat piece in its actual catalogue slot", () => {
  assert.deepEqual(RADIOACTIVE_BIT_RECIPES.map(({sourceID, sourceAmount}) => [item(sourceID).name, sourceAmount]), [
    ["Tiny Radioactive Bit", 50], ["Small Radioactive Bit", 25], ["Large Radioactive Bit", 10],
  ]);
  assert.equal(item(5526).name, "Uranium Glowing Lure");
  const clothing = createClothingSlots({ ...HAZMAT_CRAFTING_OUTFIT, hand: 98 });
  for (const {sourceID, sourceAmount} of RADIOACTIVE_BIT_RECIPES) {
    const inventory = new Map([...Object.values(HAZMAT_CRAFTING_OUTFIT).map(id => [id, 1]), [sourceID, 200], [98, 1]]);
    const before = new Map(inventory);
    for (const [slot, id] of Object.entries(HAZMAT_CRAFTING_OUTFIT)) {
      assert.equal(clothingSlotForItem(item(id)), slot);
      assert.equal(convert(inventory, sourceID, { clothing: {...clothing, [slot]: 0} }).reason, "missing-required-clothing");
      const unowned = new Map(inventory);
      unowned.delete(id);
      assert.equal(convert(unowned, sourceID, {clothing}).reason, "missing-required-clothing");
    }
    assert.equal(convert(inventory, sourceID).reason, "missing-required-clothing", "carrying the full suit is insufficient");
    const crafted = convert(inventory, sourceID, {clothing});
    assert.equal(crafted.changed, true);
    assert.equal(crafted.inventory.get(sourceID), 200 - sourceAmount);
    assert.equal(crafted.inventory.get(5526), 1);
    assert.equal(crafted.clothing, undefined);
    for (const id of Object.values(HAZMAT_CRAFTING_OUTFIT)) assert.equal(crafted.inventory.get(id), 1);
    assert.deepEqual(inventory, before);
    const overflow = new Map([...inventory, [5526, 200]]);
    assert.equal(convert(overflow, sourceID, {clothing}).reason, "target-stack-full");
    assert.equal(convert(inventory, sourceID, {clothing, maximumEntries: inventory.size}).reason, "inventory-full");
    const exact = new Map(inventory); exact.set(sourceID, sourceAmount);
    const freed = convert(exact, sourceID, {clothing, maximumEntries: exact.size});
    assert.equal(freed.inventory.has(sourceID), false);
    assert.equal(freed.inventory.get(5526), 1);
    exact.set(sourceID, sourceAmount - 1);
    assert.equal(convert(exact, sourceID, {clothing}).reason, "insufficient-source");
  }
  assert.deepEqual(clothing, createClothingSlots({...HAZMAT_CRAFTING_OUTFIT, hand: 98}));
});
