import {createWorldEditSnapshot, restoreWorldEditSnapshot} from "../src/world-edit.mjs";
import assert from "node:assert/strict";
import {readFileSync, mkdtempSync, mkdirSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {buildItemLookup, decodeItemCatalog} from "../src/item-catalog.mjs";
import {LocalWorld, LocalSandboxStore} from "../src/local-sandbox.mjs";
import {applyBasicTileAction, sanitizeBasicWorld} from "../src/sandbox-protocol.mjs";
import {serializeTileExtra} from "../src/tile-extra.mjs";
import {forgeTemperature, sanitizeForgeExtra, serializeForgeExtra} from "../src/forge-extra.mjs";
import {SMITHING_RECIPES, SMITHING_OUTFIT, stageSmithing} from "../src/smithing.mjs";
import {createLocalEventState, localEventSnapshot, parseLocalEventCommand, stageLocalEventCommand, HOUR_MS} from "../src/local-events.mjs";
const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const now = 1700000000000;
function fixture() {
  const world = LocalWorld.create("SMITH",20,20,{itemLookup:lookup});
  applyBasicTileAction(world.tileAt(3,3),lookup.byID.get(3176),{world});
  applyBasicTileAction(world.tileAt(4,3),lookup.byID.get(3194),{world});
  world.tileAt(4,3).extra = {kind:"forge",temperature:1100,updatedAtMs:now};
  return {world, inventory:new Map([[3612,100],[4542,100],[4538,2],[4334,100],[3762,100],[6838,100],[3420,100],[11656,100],[6330,100],[3302,100],[3186,100],[4172,100],[5282,100],[4178,100],[3242,100],[3210,2],[3180,2],[3174,1],[3178,1],[3196,20]]), clothing:{...SMITHING_OUTFIT}};
}
const use = (f,id,x=3,y=3, options={}) => stageSmithing(f.world,f.inventory,f.clothing,lookup.byID.get(id),x,y,{nowMs:now,lunarNewYearActive:true,...options});
test("Lucky Golden Crest requires the active local Lunar New Year window without spending items or heat on rejection", () => {
  const f=fixture(), beforeWorld=structuredClone(f.world.toJSON()), beforeInventory=new Map(f.inventory);
  const state=stageLocalEventCommand(createLocalEventState(),parseLocalEventCommand("lunarnewyear start 1",now));
  for(const clock of [now-1,now,now+HOUR_MS-1,now+HOUR_MS]) {
    const active=localEventSnapshot(state,clock).find(event=>event.id==="lunarnewyear").active;
    // Keep the fixture forge hot; only the event snapshot's clock varies here.
    const result=use(f,11656,3,3,{lunarNewYearActive:active});
    assert.equal(result.accepted,clock>=now&&clock<now+HOUR_MS);
    if(result.accepted) {assert.equal(result.inventory.get(11658),1);assert.equal(result.inventory.has(11656),false);}
    else assert.equal(result.reason,"lunar-new-year-required");
    assert.deepEqual(f.world.toJSON(),beforeWorld);assert.deepEqual(f.inventory,beforeInventory);
  }
  for(const value of [false,undefined,1,"true"]) assert.equal(use(f,11656,3,3,{lunarNewYearActive:value}).reason,"lunar-new-year-required");
  assert.equal(use(f,6330,3,3,{lunarNewYearActive:false}).accepted,true,"ordinary forging has no Lunar New Year requirement");
});
test("Buckle Design selects Iron Buckle, consumes one design and never falls back to Pick Blade on failure", () => {
  const f=fixture();
  assert.equal(use(f,3612).recipe.targetID,3614);
  f.inventory.set(3690,2);f.inventory.set(3612,200);
  const before=new Map(f.inventory), beforeWorld=structuredClone(f.world.toJSON());
  const result=use(f,3612);
  assert.equal(result.recipe.targetID,3692);
  assert.equal(result.inventory.get(3612),100);assert.equal(result.inventory.get(3690),1);
  assert.equal(result.inventory.get(3692),1);assert.equal(result.inventory.has(3614),false);
  assert.equal(result.inventory.get(3180),1);
  assert.deepEqual(f.inventory,before);assert.deepEqual(f.world.toJSON(),beforeWorld);
  f.inventory.set(3692,200);
  assert.equal(use(f,3612).reason,"result-stack-full");
  assert.equal(f.inventory.has(3614),false);assert.equal(f.inventory.get(3690),2);
  f.inventory.delete(3692);
  for(const count of [0,-1,1.5,201,NaN,"1"]) {
    f.inventory.set(3690,count);
    assert.equal(use(f,3612).reason,"additional-ingredient-required");
  }
  f.inventory.set(3690,1);
  const freed=use(f,3612,3,3,{maximumEntries:f.inventory.size});
  assert.equal(freed.accepted,true,"the consumed design frees the output slot");
  assert.equal(freed.inventory.has(3690),false);
  const mismatched={byID:new Map(lookup.byID)};
  mismatched.byID.set(3690,{...lookup.byID.get(3690),type:8});
  assert.equal(use(f,3612,3,3,{itemLookup:mismatched}).reason,"catalogue-mismatch");
});
test("Forge codec preserves framing and uses the native one-degree-per-second countdown", () => {
  const f=fixture();
  assert.equal(sanitizeBasicWorld(f.world,lookup),0);
  assert.deepEqual(serializeForgeExtra(f.world.tileAt(4,3).extra,{nowMs:now+1000}),Buffer.from([27,75,4,0,0]));
  assert.deepEqual(serializeTileExtra(f.world.tileAt(4,3).extra,3194,{nowMs:now+1000}),Buffer.from([27,75,4,0,0]));
  assert.equal(forgeTemperature(f.world.tileAt(4,3).extra,now+999),1100);
  assert.equal(forgeTemperature(f.world.tileAt(4,3).extra,now+1100000),0);
  assert.equal(forgeTemperature(f.world.tileAt(4,3).extra,now-1000),1100);
  assert.deepEqual(sanitizeForgeExtra({temperature:NaN,updatedAtMs:now}),{kind:"forge",temperature:0,updatedAtMs:0});
  const restored=LocalWorld.fromJSON(structuredClone(f.world.toJSON()),{itemLookup:lookup});
  assert.deepEqual(restored.tileAt(4,3),f.world.tileAt(4,3));
  assert.equal(restored.serializeTile(4,3).length,13);
});
test("fuel consumes exactly one item and heats only a Forge using its cooled temperature", () => {
  const f=fixture(), before=structuredClone(f.world.toJSON());
  assert.equal(use(f,3196).reason,"fuel-needs-forge");
  const result=use(f,3196,4,3,{nowMs:now+2000});
  assert.equal(result.temperature,1198);
  assert.equal(result.inventory.get(3196),19);
  assert.deepEqual(f.world.toJSON(),before);
  assert.equal(f.inventory.get(3196),20);
  const partial=use(f,3196,4,3,{nowMs:now+500});
  const next=use({...f,world:partial.world,inventory:partial.inventory},3196,4,3,{nowMs:now+1100});
  assert.equal(next.temperature,1299,"rapid fuel use must not reset fractional cooling time");
  f.inventory.set(3196,1);
  assert.equal(use(f,3196,4,3).inventory.has(3196),false);
  f.inventory.delete(3196);
  assert.equal(use(f,3196,4,3).reason,"ingredient-not-owned");
});
test("smithing consumes exact ingredients and one tool, empties only the selected adjacent Forge, and preserves clothing", () => {
  for(const recipe of SMITHING_RECIPES) {
    const f=fixture(), before=structuredClone(f.world.toJSON());
    const result=use(f,recipe.sourceID);
    assert.equal(result.accepted,true);
    assert.equal(result.inventory.has(recipe.sourceID),false);
    assert.equal(result.inventory.get(recipe.targetID),1);
    assert.equal(result.inventory.get(3180),1);
    for (const ingredient of recipe.additionalIngredients) assert.equal(result.inventory.get(ingredient.itemID)??0,f.inventory.get(ingredient.itemID)-ingredient.amount);
    assert.equal(result.world.tileAt(4,3).extra.temperature,0);
    assert.deepEqual(f.clothing,SMITHING_OUTFIT);
    assert.deepEqual(f.world.toJSON(),before);
    assert.equal(use({...f,world:result.world,inventory:result.inventory},recipe.sourceID).accepted,false);
  }
});
test("smithing rejects missing outfit/tools, insufficient quantities, diagonal or cooled forges and full results without mutation", () => {
  for(const recipe of SMITHING_RECIPES) {
    const f=fixture();
    for(const slot of Object.keys(SMITHING_OUTFIT)) {
      assert.equal(use({...f,clothing:{...f.clothing,[slot]:0}},recipe.sourceID).reason,"smithing-outfit-required");
    }
    const noTools=new Map(f.inventory);noTools.delete(3180);
    assert.equal(use({...f,inventory:noTools},recipe.sourceID).reason,"smithing-tools-required");
    const few=new Map(f.inventory);few.set(recipe.sourceID,99);
    assert.equal(use({...f,inventory:few},recipe.sourceID).reason,"insufficient-ingredients");
    assert.equal(use(f,recipe.sourceID,4,3).reason,"ingredient-needs-anvil");
    assert.equal(use(f,recipe.sourceID,3,3,{nowMs:now+101000}).reason,"hot-adjacent-forge-required");
    const full=new Map([...f.inventory,[recipe.targetID,200]]);
    assert.equal(use({...f,inventory:full},recipe.sourceID).reason,"result-stack-full");
    const held=new Map(f.inventory);held.set(recipe.sourceID,101);
    assert.equal(use({...f,inventory:held},recipe.sourceID,3,3,{maximumEntries:held.size}).reason,"backpack-full");
    assert.equal(use(f,recipe.sourceID,3,3,{maximumEntries:f.inventory.size}).accepted,true,"last source stack frees result slot");
    f.world.tileAt(4,4).fg=3194;f.world.tileAt(4,4).extra={...f.world.tileAt(4,3).extra};
    f.world.tileAt(4,3).extra.temperature=0;
    assert.equal(use(f,recipe.sourceID).reason,"hot-adjacent-forge-required");
    assert.equal(f.inventory.get(recipe.sourceID),100);
    assert.equal(f.inventory.get(3180),2);
  }
});
test("smithing world/player journal recovers both consumed heat and inventory after an interrupted player write", () => {
  const dir=mkdtempSync(join(tmpdir(),"growtopia-smithing-"));
  try {
    const f=fixture(), store=new LocalSandboxStore(dir,{itemLookup:lookup});
    store.saveWorldAndPlayerState(f.world,{inventory:f.inventory,clothing:f.clothing,profile:{displayName:"Smith"},gems:57});
    const result=use(f,3186);
    const blocked=join(dir,"player.json.tmp");mkdirSync(blocked);
    assert.throws(()=>store.saveWorldAndPlayerState(result.world,{inventory:result.inventory,clothing:f.clothing,profile:{displayName:"Smith"},gems:57}));
    assert.equal(f.world.tileAt(4,3).extra.temperature,1100);
    assert.equal(f.inventory.get(3186),100);
    rmSync(blocked,{recursive:true});
    const restored=new LocalSandboxStore(dir,{itemLookup:lookup});
    assert.equal(restored.recoverPendingTransaction().recovered,true);
    assert.equal(restored.loadWorld("SMITH").tileAt(4,3).extra.temperature,0);
    assert.equal(restored.loadPlayerState().inventory.has(3186),false);
    assert.equal(restored.loadPlayerState().inventory.get(3190),1);
    assert.equal(restored.loadPlayerState().inventory.get(3180),1);
    assert.equal(restored.loadPlayerState().gems,57);
  } finally {rmSync(dir,{recursive:true,force:true});}
});


test("Undo restores Forge construction without restoring consumed heat or erasing newly added fuel", () => {
  const f=fixture(), hotSnapshot=createWorldEditSnapshot(f.world);
  f.world.tileAt(4,3).extra={kind:"forge",temperature:0,updatedAtMs:now+1000};
  assert.equal(restoreWorldEditSnapshot(f.world,hotSnapshot).accepted,true);
  assert.equal(f.world.tileAt(4,3).extra.temperature,0);
  f.world.tileAt(4,3).extra={kind:"forge",temperature:1200,updatedAtMs:now+2000};
  assert.equal(restoreWorldEditSnapshot(f.world,hotSnapshot).accepted,true);
  assert.equal(f.world.tileAt(4,3).extra.temperature,1200);
  f.world.tileAt(4,3).fg=0;delete f.world.tileAt(4,3).extra;
  assert.equal(restoreWorldEditSnapshot(f.world,hotSnapshot).accepted,true);
  assert.equal(f.world.tileAt(4,3).fg,3194);
  assert.equal(f.world.tileAt(4,3).extra.temperature,0);
  assert.equal(hotSnapshot.tiles[3*f.world.width+4].extra.temperature,1100);
});


test("smithing recipes match named catalogue results and the Icy Axe consumes one additional heart atomically", () => {
  assert.deepEqual(SMITHING_RECIPES.map(r=>[lookup.byID.get(r.sourceID).name,r.sourceAmount,lookup.byID.get(r.targetID).name]),[
    ["Tempered Steel Fragment",100,"Sword Blade"], ["Demonic Skull",100,"Death Metal Block"],
    ["Celestial Dust",100,"Celestial Blade"], ["Tempered Steel Spike",100,"Spiked Collar"],
    ["Tempered Axe Fragment",100,"Icy Axe Blade"],
    ["Embers",100,"Flaming Feathers"], ["Tempered Party Tunes",100,"80's Tape Deck"],
    ["Shark Tooth",100,"Shark-Tooth Necklace"], ["Amber Resin",100,"Amber Necklace"],
    ["Roasted Cobra",100,"Cobra Statuette"], ["Deep Iron Ingot",100,"Pick Blade"],
    ["Star Iron Ingot",100,"Cosmic Bridle"], ["Spare Body Part",100,"Spare Body"],
    ["Lucky Golden Ingot",100,"Lucky Golden Crest"],
  ]);
  const f=fixture(), before=structuredClone(f.world.toJSON());
  for(const count of [undefined,0,-1,1.5,201,NaN,"1"]) {
    const inventory=new Map(f.inventory);
    if(count===undefined) inventory.delete(3210); else inventory.set(3210,count);
    const result=use({...f,inventory},3242);
    assert.equal(result.reason,"additional-ingredient-required");
    assert.equal(result.missingItemID,3210);
    assert.equal(result.missingAmount,1);
    assert.equal(inventory.get(3242),100);assert.equal(inventory.get(3180),2);
    assert.deepEqual(f.world.toJSON(),before);
  }
  f.inventory.set(3210,1);f.inventory.set(3244,200);
  assert.equal(use(f,3242).reason,"result-stack-full");
  assert.equal(f.inventory.get(3210),1);
  f.inventory.delete(3244);f.inventory.set(3242,101);
  const crafted=use(f,3242,3,3,{maximumEntries:f.inventory.size});
  assert.equal(crafted.accepted,true,"the consumed heart can free the result slot");
  assert.equal(crafted.inventory.has(3210),false);
  assert.equal(crafted.inventory.get(3242),1);
  assert.equal(crafted.inventory.get(3244),1);
  assert.equal(crafted.inventory.get(3180),1);
  assert.equal(crafted.world.tileAt(4,3).extra.temperature,0);
  assert.equal(f.inventory.get(3210),1);
  const mismatched={byID:new Map(lookup.byID)};
  mismatched.byID.set(3210,{...lookup.byID.get(3210),type:8});
  assert.equal(use(f,3242,3,3,{itemLookup:mismatched}).reason,"catalogue-mismatch");
});
