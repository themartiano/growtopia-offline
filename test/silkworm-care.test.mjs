import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeItemCatalog,buildItemLookup} from '../src/item-catalog.mjs';
import {LocalWorld} from '../src/local-sandbox.mjs';
import {applyBasicTileAction,sanitizeBasicWorld} from '../src/sandbox-protocol.mjs';
import {stageOwnedPlacement} from '../src/owned-placement.mjs';
import {stageInteractiveDialogReturn} from '../src/interactive-transactions.mjs';
import {sanitizeSilkwormExtra} from '../src/silkworm-extra.mjs';
import {stageSilkwormCare,buildSilkwormDialog,silkwormColorName} from '../src/silkworm-care.mjs';
import foods from '../src/silkworm-foods.json' with {type:'json'};
import { PLANNER_PRESETS } from "./fixtures.mjs";
const lookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const id=name=>[...lookup.byID.values()].find(i=>i.name===name).id;
const initial=()=>{const world=LocalWorld.create('PETS',40,24,{itemLookup:lookup});Object.assign(world.tileAt(3,2),{fg:3316,bg:14,flags:0,extra:sanitizeSilkwormExtra({updatedAtMs:1000},{nowMs:1000})});return world;};
const use=(world,inventory,itemID,options={})=>stageSilkwormCare(world,inventory,lookup.byID.get(itemID),3,2,{nowMs:1000,sample:0,...options});

test('owned placement debits once, rejects occupied tiles and enforces 40 pets without deleting imported extras',()=>{
 const world=LocalWorld.create('CAP',40,24,{itemLookup:lookup}),inv=new Map([[3316,2]]);
 const placed=stageOwnedPlacement(world,inv,lookup.byID.get(3316),3,2);assert.equal(placed.changed,true);assert.equal(placed.inventory.get(3316),1);assert.equal(world.tileAt(3,2).fg,0);
 assert.equal(stageOwnedPlacement(placed.world,placed.inventory,lookup.byID.get(3316),3,2).changed,false);
 for(let x=0;x<40;x++)Object.assign(world.tileAt(x,3),{fg:3316,extra:sanitizeSilkwormExtra()});
 assert.equal(stageOwnedPlacement(world,inv,lookup.byID.get(3316),3,2).reason,'silkworm-world-full');
 sanitizeBasicWorld(world,lookup);assert.equal(world.tiles.filter(t=>t.fg===3316).length,40);
});

test('every audited food is a real consumable and color feeding converges; Gruel and water preserve color',()=>{
 assert.equal(foods.foods.length,56);
 for(const food of foods.foods){const item=lookup.byID.get(food.id);assert.equal(item.name,food.name);assert.equal(item.type,8);}
 let world=initial();const inventory=new Map([[196,20]]);
 for(let i=0;i<5;i++){const result=use(world,inventory,196);assert.equal(result.accepted,true);assert.equal(result.xp,10);world=result.world;}
 assert.equal(silkwormColorName(world.tileAt(3,2).extra.color),'Blue');
 for(const item of [4410,822]){const before=structuredClone(world.toJSON()),inv=new Map([[item,1]]),r=use(world,inv,item);assert.equal(r.accepted,true);assert.equal(r.inventory.has(item),false);assert.equal(r.world.tileAt(3,2).extra.color,world.tileAt(3,2).extra.color);assert.deepEqual(world.toJSON(),before);assert.equal(inv.get(item),1);}
 const full=initial();full.tileAt(3,2).extra.foodSeconds=259200;
 assert.equal(use(full,new Map([[196,1]]),196).reason,'silkworm-food-full');
 assert.equal(use(initial(),new Map(),196).reason,'item-not-owned');
 assert.equal(use(initial(),new Map([[2,1]]),2).reason,'not-silkworm-food');
});

test('public locks do not grant pet-care access; owners and explicit access lists do',()=>{
 const world=initial();applyBasicTileAction(world.tileAt(30,0),lookup.byID.get(242),{world,playerUserID:2});world.tileAt(30,0).flags=0x80;
 const inv=new Map([[822,1]]);assert.equal(use(world,inv,822).reason,'silkworm-access-required');
 world.tileAt(30,0).extra.accessIDs=[1];assert.equal(use(world,inv,822).accepted,true);
});

test('illness, Antidote and Soul preserve inventory on rejection and retain pet identity through revival',()=>{
 let world=initial();let result=use(world,new Map([[id('Rotten Egg'),1]]),id('Rotten Egg'));assert.equal(result.world.tileAt(3,2).extra.sickSeconds,1);world=result.world;
 result=use(world,new Map([[782,1]]),782);assert.equal(result.world.tileAt(3,2).extra.sickSeconds,0);
 assert.equal(use(result.world,new Map([[782,1]]),782).reason,'silkworm-not-sick');
 world.tileAt(3,2).extra.flags=1;world.tileAt(3,2).extra.name='Mochi';
 assert.equal(use(world,new Map([[196,1]]),196).reason,'silkworm-dead');
 result=use(world,new Map([[3896,1]]),3896);assert.equal(result.accepted,true);assert.equal(result.world.tileAt(3,2).extra.name,'Mochi');assert.equal(result.world.tileAt(3,2).extra.flags&1,0);assert.equal(result.world.tileAt(3,2).extra.color,world.tileAt(3,2).extra.color);
 assert.equal(use(result.world,new Map([[3896,1]]),3896).reason,'silkworm-already-alive');
});

test('harvest requires mature healthy pets, consumes one charge and rolls back when backpack is full',()=>{
 const world=initial(),tile=world.tileAt(3,2);Object.assign(tile.extra,{ageSeconds:172800,silkSeconds:86400,foodSeconds:86400,waterSeconds:86400});
 const potion=id('Experience Potion');const charge=use(world,new Map([[potion,1],[18,1]]),potion);assert.equal(charge.world.tileAt(3,2).extra.supercharged,true);
 const r=use(charge.world,charge.inventory,18);assert.equal(r.accepted,true);assert.equal(r.reward.count,10);assert.equal(r.world.tileAt(3,2).extra.supercharged,false);assert.equal(r.world.tileAt(3,2).extra.silkSeconds,0);
 assert.equal(use(r.world,r.inventory,18).handled,false);
 const before=structuredClone(world.toJSON());assert.equal(use(world,new Map([[18,1],[3328,200]]),18).reason,'silkworm-backpack-full');assert.deepEqual(world.toJSON(),before);
 assert.equal(use(world,new Map([[18,1]]),18,{sample:0.999}).reward.count,10);
 assert.equal(use(world,new Map([[18,1]]),18,{sample:0}).reward.count,1);
 for(const props of [{ageSeconds:1},{sickSeconds:1},{flags:1}]){Object.assign(tile.extra,before.tiles[3+2*40].extra,props);assert.equal(use(world,new Map([[18,1]]),18).handled,false);}
});

test('leash and saddle convert the matching color with paired debit and protect a full backpack',()=>{
 for(const tool of [3628,3630]){const world=initial(),r=use(world,new Map([[tool,1]]),tool);assert.equal(r.accepted,true);assert.equal(r.world.tileAt(3,2).fg,0);assert.equal(r.world.tileAt(3,2).bg,14);assert.equal(r.inventory.get(r.reward.itemID),1);assert.equal(r.inventory.has(tool),false);assert.match(lookup.byID.get(r.reward.itemID).name,/Silkworm - Grey/);
 const before=structuredClone(world.toJSON());assert.equal(use(world,new Map([[tool,1],[r.reward.itemID,200]]),tool).reason,'silkworm-backpack-full');assert.deepEqual(world.toJSON(),before);}
});

test('pet rename stages without mutation, rejects malformed names and private visitors, and cancellation is inert',()=>{
 const world=initial(),fields={dialog_name:'silkworm_edit',tilex:'3',tiley:'2',buttonClicked:'OK',pet_name:'Mochi'};
 assert.match(buildSilkwormDialog(world,3,2,{nowMs:1000}),/add_text_input\|pet_name/);
 const r=stageInteractiveDialogReturn(world,fields,{itemLookup:lookup,inventory:new Map([[18,1]])});assert.equal(r.accepted,true);assert.equal(r.world.tileAt(3,2).extra.name,'Mochi');assert.equal(world.tileAt(3,2).extra.name,'Silkworm');
 for(const patch of [{pet_name:''},{pet_name:'a|b'},{pet_name:'糸'.repeat(30)},{buttonClicked:'Cancel'},{tilex:'bad'}])assert.equal(stageInteractiveDialogReturn(world,{...fields,...patch},{itemLookup:lookup}).accepted,false);
 applyBasicTileAction(world.tileAt(30,0),lookup.byID.get(242),{world,playerUserID:2});assert.equal(stageInteractiveDialogReturn(world,fields,{itemLookup:lookup}).accepted,false);
});

test('planner Silkworm restoration removes the Daisy baseline extra, preserves edits and never resets cared-for pets', PLANNER_PRESETS,async()=>{
 const {convertPlannerWorld}=await import('../src/planner-world-import.mjs');
 const {planPlannerRestoration}=await import('../src/planner-restoration.mjs');
 const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));
 const preset=presets.find(p=>p.name==='UGLYCOMP');
 const {world,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup:lookup});
 assert.equal(report.substitutions.some(row=>row.originalID===3316),false);
 const desired=world.toJSON(),saved=structuredClone(desired),rows=[];
 desired.tiles.forEach((tile,index)=>{if(tile.fg===3316){saved.tiles[index]={...tile,fg:22};delete saved.tiles[index].extra;rows.push({x:index%world.width,y:Math.floor(index/world.width),layer:'fg',originalID:3316,replacementID:22});}});
 assert.equal(rows.length,75);
 const restored=planPlannerRestoration(saved,desired,rows);assert.equal(restored.restored.length,75);assert.deepEqual(restored.after,desired);
 const index=rows[0].x+rows[0].y*world.width;
 restored.after.tiles[index].extra.name='Cared for';restored.after.tiles[index].extra.ageSeconds=2000;
 const repeat=planPlannerRestoration(restored.after,desired,rows);assert.equal(repeat.restored.length,0);assert.deepEqual(repeat.after,restored.after);
 saved.tiles[index].flags^=0x2000;
 const edited=planPlannerRestoration(saved,desired,rows);assert.equal(edited.restored.length,74);assert.equal(edited.skipped.length,1);assert.deepEqual(edited.after.tiles[index],saved.tiles[index]);
 const normalized=LocalWorld.fromJSON(restored.after,{itemLookup:lookup});sanitizeBasicWorld(normalized,lookup);assert.equal(normalized.tiles.filter(t=>t.fg===3316).length,75);
});
