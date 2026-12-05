import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeItemCatalog, buildItemLookup } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld, localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
test('Western Banner uses ordinary sign framing, horizontal rendering and three hits',()=>{
 const w=LocalWorld.create('BANNER',40,24,{itemLookup}),tile=w.tileAt(3,2),item=itemLookup.byID.get(1042);
 assert.equal(applyBasicTileAction(tile,item,{world:w}).changed,true);assert.equal(sanitizeBasicWorld(w,itemLookup),0);
 assert.equal(w.serializeTile(3,2).toString('hex'),'1204000000000100020000ffffffff');
 tile.extra.text='雪';tile.parent=1;assert.equal(w.serializeTile(3,2).toString('hex'),'12040000010003000100020300e99baaffffffff');
 assert.equal(item.storage,3);assert.equal(item.collisionType,0);assert.equal(item.restoreTime,2);
 assert.equal(localRequiredBreakHits(item),3);assert.equal(localRequiredBreakHits(item,{blockDamage:2}),3);
 assert.deepEqual(LocalWorld.fromJSON(w.toJSON(),{itemLookup}).serialize(),w.serialize());
});
test('twelve original banners restore while written replacement signs and later banner messages are retained', PLANNER_PRESETS,()=>{
 let count=0;const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));
 for(const preset of presets){const {world:w,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup});assert.equal(report.substitutions.some(r=>r.originalID===1042),false);
  const desired=w.toJSON(),saved=structuredClone(desired),rows=[];desired.tiles.forEach((tile,i)=>{if(tile.fg===1042){count++;saved.tiles[i].fg=20;rows.push({x:i%w.width,y:Math.floor(i/w.width),layer:'fg',originalID:1042,replacementID:20});}});
  const result=planPlannerRestoration(saved,desired,rows);assert.equal(result.restored.length,rows.length);assert.deepEqual(result.after,desired);
  if(rows.length){const i=rows[0].x+rows[0].y*w.width;saved.tiles[i].extra.text='My note';const edited=planPlannerRestoration(saved,desired,rows);assert.equal(edited.skipped.length,1);assert.equal(edited.after.tiles[i].extra.text,'My note');result.after.tiles[i].extra.text='New banner text';assert.equal(planPlannerRestoration(result.after,desired,rows).restored.length,0);}
 }assert.equal(count,12);
});
const exe=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('native type10 constructor uses sign discriminator2',{skip:!existsSync(exe)},()=>{
 const binary=readFileSync(exe);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');let arm;
 for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
 assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+8*2),0xaa3d7c);assert.equal(arm.subarray(0xaa3d7c,0xaa3d84).toString('hex'),'4800805251ffff17');
});
