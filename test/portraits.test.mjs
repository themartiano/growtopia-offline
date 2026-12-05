import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeItemCatalog, buildItemLookup } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld, localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { sanitizePortraitExtra, serializePortraitExtra, PORTRAIT_IDS } from '../src/portrait-extra.mjs';
import { PORTRAIT_PAINT_IDS, buildPortraitDialog, buildPortraitExpressionDialog } from '../src/portraits.mjs';
import { stageInteractiveDialogReturn } from '../src/interactive-transactions.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
const make=(id=3818)=>{const w=LocalWorld.create('PORTRAIT',40,24,{itemLookup});assert.equal(applyBasicTileAction(w.tileAt(3,2),itemLookup.byID.get(id),{world:w,tankState:16}).changed,true);return w;};
const fields={dialog_name:'portrait_edit',tilex:'3',tiley:'2',buttonClicked:'Paint'};
const subject={displayName:'雪',clothing:{hat:46,face:34,hair:44},characterProfile:{skinColor:0x123456ff,charState:2}};
const options=()=>({itemLookup,playerUserID:1,inventory:new Map([...PORTRAIT_PAINT_IDS.map(id=>[id,2]),[3492,4]]),portraitSubject:structuredClone(subject)});
test('both portrait variants use native empty extra48, facing, parent alignment and six/five hits',()=>{
 for(const id of PORTRAIT_IDS){const w=make(id),tile=w.tileAt(3,2);assert.equal(sanitizeBasicWorld(w,itemLookup),0);const bytes=w.serializeTile(3,2);assert.equal(bytes.readUInt16LE(6),0x21);assert.equal(bytes.subarray(8).toString('hex'),'300000000000000000000000000000ffffffff00000000000006000000');assert.equal(bytes.length,37);
  assert.deepEqual(LocalWorld.fromJSON(w.toJSON(),{itemLookup}).serialize(),w.serialize());assert.equal(localRequiredBreakHits(itemLookup.byID.get(id)),6);assert.equal(localRequiredBreakHits(itemLookup.byID.get(id),{blockDamage:2}),5);
  tile.parent=7;tile.flags|=2;assert.equal(w.serializeTile(3,2).readUInt16LE(8),7);assert.equal(w.serializeTile(3,2)[10],48);
 }
});
test('paint snapshots actual headwear and color, debits seven colors once and never transfers clothes',()=>{
 const w=make(),o=options(),before=w.toJSON();const p=stageInteractiveDialogReturn(w,fields,o);assert.equal(p.accepted,true);assert.equal(p.inventoryChanged,true);assert.deepEqual(w.toJSON(),before);assert.equal(o.inventory.get(3478),2);assert.equal(p.inventory.get(3492),4);for(const id of PORTRAIT_PAINT_IDS)assert.equal(p.inventory.has(id),false);
 assert.deepEqual(p.world.tileAt(3,2).extra,{kind:'portrait',label:'雪',expression:1,charState:2,hairColor:0xffffffff,skinColor:0x123456ff,face:34,hat:46,hair:44,headType:6});
 assert.equal(serializePortraitExtra(p.world.tileAt(3,2).extra,{itemLookup}).toString('hex'),'300300e99baa0100000002000000ffffffffff56341222002e002c0006000000');
 subject.clothing.hat=66;assert.equal(p.world.tileAt(3,2).extra.hat,46);subject.clothing.hat=46;
 assert.equal(stageInteractiveDialogReturn(p.world,fields,{...o,inventory:p.inventory}).accepted,false);
});
test('captions and expressions are free and erase consumes exactly four varnish',()=>{
 const o=options(),p=stageInteractiveDialogReturn(make(),fields,o);const update={...o,inventory:p.inventory};
 const caption=stageInteractiveDialogReturn(p.world,{...fields,buttonClicked:'Save',portrait_title:'Hi|\n雪'},update);assert.equal(caption.world.tileAt(3,2).extra.label,'Hi  雪');assert.equal(caption.inventoryChanged,false);
 const expression=stageInteractiveDialogReturn(caption.world,{...fields,dialog_name:'portrait_expression',buttonClicked:'emotion_15'},update);assert.equal(expression.world.tileAt(3,2).extra.expression,16);assert.equal(expression.world.tileAt(3,2).extra.hat,46);
 assert.equal(stageInteractiveDialogReturn(expression.world,{...fields,dialog_name:'portrait_expression',buttonClicked:'emotion_31'},update).accepted,false);
 const erased=stageInteractiveDialogReturn(expression.world,{...fields,buttonClicked:'erase'},update);assert.equal(erased.inventory.has(3492),false);assert.deepEqual(erased.world.tileAt(3,2).extra,sanitizePortraitExtra());assert.equal(p.inventory.get(3492),4);
 assert.equal(stageInteractiveDialogReturn(make(),{...fields,buttonClicked:'erase'},o).accepted,false);
});
test('cancel, malformed fields, absent subjects, missing colors and revoked/private access have no side effects',()=>{
 const w=make(),o=options();for(const f of [{...fields,buttonClicked:'Cancel'},{...fields,buttonClicked:'Close'},{...fields,tilex:'3oops'},{...fields,buttonClicked:'evil'}]){const before=w.toJSON(),inv=[...o.inventory];const r=stageInteractiveDialogReturn(w,f,o);assert.ok(!r.accepted||!r.changed);assert.deepEqual(w.toJSON(),before);assert.deepEqual([...o.inventory],inv);}
 assert.equal(stageInteractiveDialogReturn(w,fields,{...o,portraitSubject:null}).accepted,false);
 o.inventory.set(3488,1);assert.equal(stageInteractiveDialogReturn(w,fields,o).reason,'not-enough-portrait-paint');assert.equal(o.inventory.get(3478),2);
 applyBasicTileAction(w.tileAt(30,0),itemLookup.byID.get(242),{world:w,playerUserID:2});assert.equal(stageInteractiveDialogReturn(w,fields,o).reason,'tile-edit-access-required');assert.match(buildPortraitDialog(w,3,2,1),/Untitled portrait/);assert.doesNotMatch(buildPortraitDialog(w,3,2,1),/add_player_picker/);
 w.tileAt(30,0).extra.accessIDs=[1];o.inventory.set(3488,2);assert.equal(stageInteractiveDialogReturn(w,fields,o).accepted,true);assert.match(buildPortraitDialog(w,3,2,1),/add_player_picker/);assert.match(buildPortraitExpressionDialog(w,3,2),/emotion_30/);
});
test('native special-outfit and Infinity Crown tails stay aligned and invalid clothing is rejected',()=>{
 for(const id of [5712,10044]){const slot='hair';const specialLookup={byID:new Map(itemLookup.byID)};specialLookup.byID.set(id,{...itemLookup.byID.get(id),bodyPart:7});const e=sanitizePortraitExtra({expression:1,[slot]:id,outfitState:0x11223344,outfitState2:0x55667788},{itemLookup:specialLookup});const b=serializePortraitExtra(e,{itemLookup:specialLookup});assert.equal(b.length,37);assert.equal(b.subarray(25).toString('hex'),'443322118877665506000000');}
 const crown=serializePortraitExtra({hat:12958,infinityCrownData:'雪'},{itemLookup});assert.equal(crown.length,34);assert.equal(crown.subarray(29).toString('hex'),'0300e99baa');
 const e=sanitizePortraitExtra({expression:999,face:2,hat:44,hair:46,charState:-1,headType:100,label:'X'.repeat(200)},{itemLookup});assert.equal(e.expression,0);assert.equal(e.face+e.hat+e.hair,0);assert.equal(e.charState,0);assert.equal(e.headType,6);assert.equal(e.label.length,100);
});
const exe=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('all fourteen source Portraits restore blank with facing, preserving later artwork and edited easels', PLANNER_PRESETS,()=>{
 const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));let count=0;
 for(const preset of presets){const {world:w,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup});assert.equal(report.substitutions.some(r=>r.originalID===3818),false);
  const desired=w.toJSON(),saved=structuredClone(desired),rows=[];desired.tiles.forEach((tile,i)=>{if(tile.fg===3818){count++;assert.equal(tile.extra.expression,0);saved.tiles[i].fg=3528;saved.tiles[i].flags&=~32;saved.tiles[i].extra={displayedItemID:0};rows.push({x:i%w.width,y:Math.floor(i/w.width),layer:'fg',originalID:3818,replacementID:3528});}});
  const plan=planPlannerRestoration(saved,desired,rows);assert.equal(plan.restored.length,rows.length);assert.deepEqual(plan.after,desired);
  if(rows.length){const i=rows[0].x+rows[0].y*w.width;plan.after.tiles[i].extra.label='Keep this painting';assert.equal(planPlannerRestoration(plan.after,desired,rows).restored.length,0);saved.tiles[i].extra.displayedItemID=2;const edited=planPlannerRestoration(saved,desired,rows);assert.equal(edited.skipped.length,1);assert.deepEqual(edited.after.tiles[i],saved.tiles[i]);}
 }
 assert.equal(count,14);
});
test('pinned native constructor, codec, expression visibility and optional clothing tails',{skip:!existsSync(exe)},()=>{
 const binary=readFileSync(exe);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');let arm;
 for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
 assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+86*2),0xaa41f4);assert.equal(0xaa01f8+4*arm.readUInt16LE(0x12be340+47*2),0xaa1428);
 for(const [off,hex] of [[0xaa41f4,'08068052'],[0xaa1450,'896640b9'],[0xaa1464,'895e40b9'],[0xaa1478,'895a40b9'],[0xaa2d14,'e9534179'],[0xaa2d28,'e9434179'],[0xaa2d3c,'e95f4179'],[0xb43598,'086540b9'],[0xb43630,'29050051'],[0xaa2ffc,'c9538652']])assert.equal(arm.subarray(off,off+4).toString('hex'),hex);
});
