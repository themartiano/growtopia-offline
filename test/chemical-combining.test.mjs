import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { decodeItemCatalog, buildItemLookup } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld, localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { CHEMICAL_COMBINER_IDS } from '../src/chemical-combiner-items.mjs';
import { COMBINING_RECIPES, stageChemicalCombination } from '../src/chemical-combining.mjs';
import { planMechanicalPunch, mechanicalDialogName } from '../src/mechanical-interactions.mjs';
import { pickupTilePassage } from '../src/object-pickup-access.mjs';
import { MAX_DROPPED_OBJECT_UID } from '../src/dropped-objects.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const recipe=name=>COMBINING_RECIPES.find(r=>r.name===name);
const fixture=(name='Bread',machineID=912)=>{
 const w=LocalWorld.create('COMBINE',40,24,{itemLookup});applyBasicTileAction(w.tileAt(3,2),itemLookup.byID.get(machineID),{world:w});w.tileAt(3,2).flags|=64;
 w.droppedObjects=recipe(name).ingredients.map(([itemID,count],i)=>({uid:i+1,itemID,count,x:104+i,y:72,flags:0}));w.lastDroppedObjectUID=3;return w;
};
test('all five native combiners use plain framing, toggle collision, preserve water/facing and restore after two seconds',()=>{
 for(const id of CHEMICAL_COMBINER_IDS){
  const w=fixture('Bread',id),tile=w.tileAt(3,2),item=itemLookup.byID.get(id);tile.flags|=1024;if(item.flags&1)tile.flags|=32;
  assert.equal(sanitizeBasicWorld(w,itemLookup),0);assert.equal(w.serializeTile(3,2).length,8);assert.equal(w.serializeTile(3,2).readUInt16LE(6),tile.flags);
  assert.equal(pickupTilePassage(w,tile,itemLookup).passable,true);tile.flags^=64;assert.equal(pickupTilePassage(w,tile,itemLookup).passable,false);
  assert.equal(mechanicalDialogName(item),null);assert.equal(localRequiredBreakHits(item),10);assert.equal(localRequiredBreakHits(item,{blockDamage:2}),8);assert.equal(item.restoreTime,2);
  assert.deepEqual(LocalWorld.fromJSON(w.toJSON(),{itemLookup}).serialize(),w.serialize());
 }
});
test('known common recipes retain independent source quantities and yields',()=>{
 // Literal IDs/amounts from the pinned individual wiki pages, not computed recipes.
 assert.deepEqual(recipe('Bread').ingredients,[[868,1],[874,1],[956,4]]);
 assert.equal(recipe('Bread').count,1);assert.equal(recipe('Block Glue').count,10);assert.equal(recipe('Slime').count,4);
 assert.deepEqual(recipe('Crystallized Time').ingredients,[[5028,5],[7162,200],[7184,4]]);
 assert.equal(COMBINING_RECIPES.length,415);
});
test('wiki import retains prerequisite wrappers, excludes possibility rows and resolves tabbed item names',()=>{
 const root=mkdtempSync(join(tmpdir(),'combining-import-'));
 try{
  const page=(title,content)=>({title,revisions:[{revid:1,slots:{main:{content}}}]});
  writeFileSync(join(root,'pages.json'),JSON.stringify([
   page('Bread','{{Item|A description}}{{RecipeCombine|Milk|1|Egg|1|Dough|4}}{{TableRecipeCombine|Dirt|1|Rock|1|Lava|1|1}}'),
   page('Slime','{{RequireBuilder|7|{{RecipeCombine|Chemical G|15|Chemical P|2|Chemical B|4|4}}}}'),
   page('Block Glue','{{RequireWinterFest|{{RecipeCombine|Mysterious Chemical|1|Chemical R|1|Chemical P|1|10}}}}'),
   page('Bots (disambiguation)','{{Item|name=FlameBot - Level 2}}{{RecipeCombine|FlameBot - Level 1|1|World Lock|2|Fire Essence|100}}'),
  ]));
  execFileSync(process.execPath,[new URL('../tools/import-combining-recipes.mjs',import.meta.url).pathname,join(root,'pages.json'),join(root,'out.json')]);
  const data=JSON.parse(readFileSync(join(root,'out.json')));assert.equal(data.recipes.length,3);assert.equal(data.deferred.length,1);assert.equal(data.deferred[0].reason,'unsupported-requirement:RequireBuilder');
  assert.equal(data.recipes.find(r=>r.name==='Block Glue').requires.event,'winterfest');assert.ok(data.recipes.some(r=>r.name==='FlameBot - Level 2'));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('every admitted recipe stages one exact batch, preserves unrelated objects and round trips its output',()=>{
 for(const r of COMBINING_RECIPES){
  const w=fixture(r.name,r.machineID??912);const tile=w.tileAt(3,2);if(r.requires?.wet)tile.flags|=1024;
  if(r.requires?.aboveID)applyBasicTileAction(w.tileAt(3,1),itemLookup.byID.get(r.requires.aboveID),{world:w});
  if(r.requires?.belowID)applyBasicTileAction(w.tileAt(3,3),itemLookup.byID.get(r.requires.belowID),{world:w});
  w.droppedObjects.push({uid:4,itemID:2,count:17,x:24,y:72,flags:4});w.lastDroppedObjectUID=4;
  const before=w.toJSON(),result=stageChemicalCombination(w,3,2,{activeEvents:['winterfest','lunarnewyear']});
  assert.equal(result.accepted,true,r.name);assert.equal(result.object.itemID,r.itemID);assert.equal(result.object.count,r.count);assert.equal(result.object.uid,5);
  assert.deepEqual(w.toJSON(),before);assert.deepEqual(result.droppedObjects[0],w.droppedObjects[3]);assert.equal(result.droppedObjects.length,2);
  w.droppedObjects=result.droppedObjects;w.lastDroppedObjectUID=result.lastDroppedObjectUID;tile.flags^=64;
  assert.deepEqual(LocalWorld.fromJSON(w.toJSON(),{itemLookup}).serialize(),w.serialize());
 }
});
test('wrong stacks, extra stacks, unverified surplus, duplicate items, UID exhaustion and opening preserve ingredients',()=>{
 for(const mutate of [w=>w.droppedObjects.pop(),w=>w.droppedObjects.push({...w.droppedObjects[0],uid:4}),w=>w.droppedObjects[0].count++,w=>w.droppedObjects[0].itemID=w.droppedObjects[1].itemID,w=>w.lastDroppedObjectUID=MAX_DROPPED_OBJECT_UID,w=>w.tileAt(3,2).flags=0]){
  const w=fixture();mutate(w);const before=w.toJSON();assert.equal(stageChemicalCombination(w,3,2).accepted,false);assert.deepEqual(w.toJSON(),before);
 }
});
test('combining selects sprite centers, excludes adjacent objects and handles left edge origins',()=>{
 const w=fixture();for(const o of w.droppedObjects)o.x=88;assert.equal(stageChemicalCombination(w,3,2).accepted,true);
 w.droppedObjects[0].x=87.99;assert.equal(stageChemicalCombination(w,3,2).accepted,false);
 w.tileAt(0,2).fg=912;w.tileAt(0,2).flags=64;for(const o of w.droppedObjects)o.x=-8;assert.equal(stageChemicalCombination(w,0,2).accepted,true);
});
test('machine, water, adjacent blocks and active event gates are checked before consuming',()=>{
 for(const [name,id,reason,prepare] of [
  ['Blueberry Jelly Block',952,'combiner-wrong-machine',()=>{}],
  ['Lemon Jelly Block',912,'combiner-water-required',w=>w.tileAt(3,2).flags|=1024],
  ["S'mores Block",952,'combiner-campfire-required',w=>applyBasicTileAction(w.tileAt(3,1),itemLookup.byID.get(1048),{world:w})],
  ['Chocolate Sprinkles Block',1472,'combiner-chocolate-required',w=>applyBasicTileAction(w.tileAt(3,3),itemLookup.byID.get(2564),{world:w})],
  ['The Runaway',912,'combiner-wrong-machine',w=>w.tileAt(3,2).fg=12148],
 ]){const w=fixture(name,id);assert.equal(stageChemicalCombination(w,3,2).reason,reason);prepare(w);if(name!=='Blueberry Jelly Block')assert.equal(stageChemicalCombination(w,3,2).accepted,true);}
 for(const name of ['Ice Skates of Winter',"Growch's Nose",'Ghost of WinterFest Present Robe','Ta Couch']){
  const w=fixture(name);assert.equal(stageChemicalCombination(w,3,2).reason,'combiner-event-inactive');assert.equal(stageChemicalCombination(w,3,2,{activeEvents:[recipe(name).requires.event]}).accepted,true);
 }
});
test('Art Wall grants public operation without granting break damage or bypassing normal hardness',()=>{
 const w=fixture(),tile=w.tileAt(3,2),item=itemLookup.byID.get(912);
 applyBasicTileAction(w.tileAt(30,0),itemLookup.byID.get(242),{world:w,playerUserID:1});
 assert.equal(planMechanicalPunch(w,tile,item,null,{}, {playerUserID:2}).accepted,false);
 tile.bg=334;const publicHit=planMechanicalPunch(w,tile,item,null,{}, {playerUserID:2,instantBreak:true});assert.equal(publicHit.accepted,true);assert.equal(publicHit.breaks,false);assert.equal(publicHit.damage,0);assert.equal(publicHit.flags&64,0);
 let progress;for(let i=1;i<=10;i++){const hit=planMechanicalPunch(w,tile,item,progress,{}, {playerUserID:1,nowMs:1000+i*100});assert.equal(hit.breaks,i===10);progress=hit.progress;}
});
test('thirteen original laboratories/ovens replace only unchanged Stove placeholders', PLANNER_PRESETS,()=>{
 const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));let count=0;
 for(const preset of presets){const {world:w,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup});assert.equal(report.substitutions.some(r=>[912,952].includes(r.originalID)),false);
  const desired=w.toJSON(),saved=structuredClone(desired),rows=[];desired.tiles.forEach((tile,i)=>{if([912,952].includes(tile.fg)){count++;saved.tiles[i].fg=398;saved.tiles[i].flags&=~32;rows.push({x:i%w.width,y:Math.floor(i/w.width),layer:'fg',originalID:tile.fg,replacementID:398});}});
  const plan=planPlannerRestoration(saved,desired,rows);assert.equal(plan.restored.length,rows.length);assert.deepEqual(plan.after,desired);
  if(rows.length){const i=rows[0].x+rows[0].y*w.width;plan.after.tiles[i].flags|=64;assert.equal(planPlannerRestoration(plan.after,desired,rows).restored.length,0);saved.tiles[i].flags|=1024;assert.equal(planPlannerRestoration(saved,desired,rows).skipped.length,1);}
 }assert.equal(count,13);
});
const exe=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned native type39 constructor requires no TileExtra and type8 routes to the native toggle',{skip:!existsSync(exe)},()=>{
 const binary=readFileSync(exe);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');let arm;
 for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
 assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+37*2),0xaa42c0);
 assert.equal(arm.subarray(0xa8f198,0xa8f1a0).toString('hex'),'1f9d007100010054');
 assert.equal(arm.subarray(0xa8f1bc,0xa8f1c0).toString('hex'),'feb0fd97');
});
