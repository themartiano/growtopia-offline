import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld, localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { sanitizeHeartMonitorExtra, serializeHeartMonitorExtra } from '../src/heart-monitor-extra.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { planPlannerRestoration } from '../src/planner-restoration.mjs';
import { applyRectangleEdit } from '../src/world-edit.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";
const lookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat', import.meta.url))).items);
const monitor = lookup.byID.get(1240);
function fixture() {
  const world = LocalWorld.create('MONITOR', 40, 24, { itemLookup: lookup });
  applyBasicTileAction(world.tileAt(3,2), monitor, { world, playerUserID: 17, playerDisplayName: 'Alice', tankState: 16 });
  return world;
}
test('Heart Monitor native owner/name record, framing, facing, parent and eight/six hits', () => {
  const world = fixture();
  assert.equal(world.serializeTile(3,2).toString('hex'), 'd8040000000021000b110000000500416c696365');
  assert.equal(localRequiredBreakHits(monitor), 8);
  assert.equal(localRequiredBreakHits(monitor, {blockDamage:2}), 6);
  assert.equal(sanitizeBasicWorld(world, lookup), 0);
  assert.deepEqual(LocalWorld.fromJSON(world.toJSON(), {itemLookup:lookup}).toJSON(), world.toJSON());
  world.tileAt(3,2).parent = 4;
  const bytes = world.serializeTile(3,2);
  assert.equal(bytes.readUInt16LE(6), 0x23);assert.equal(bytes.readUInt16LE(8),4);assert.equal(bytes[10],11);
  assert.deepEqual(sanitizeHeartMonitorExtra({ownerUserID:-1,displayName:'x\n|y'}), {kind:'heart-monitor',ownerUserID:0,displayName:'x  y'});
  const unicode = serializeHeartMonitorExtra({ownerUserID:1,displayName:'José'});
  assert.equal(unicode.readUInt16LE(5),5);assert.equal(unicode.subarray(7).toString(),'José');
});
test('presence is projected without persisting online state, and missing owners stay offline', () => {
  const world = fixture(), before = world.toJSON();
  const presence = new Map([[17,{online:true,displayName:'Renamed'}]]);
  const data = world.serializeTile(3,2,{heartMonitorPresence:presence});
  assert.equal(data.readUInt16LE(6),0x61);assert.equal(data.subarray(15).toString(),'Renamed');
  assert.notDeepEqual(world.serialize({heartMonitorPresence:presence}),world.serialize());
  assert.deepEqual(world.toJSON(),before);
  // Old saved online flags cannot make a disconnected player appear online.
  world.tileAt(3,2).flags |= 0x40;
  assert.equal(world.serializeTile(3,2).readUInt16LE(6),0x21);
  assert.equal(sanitizeBasicWorld(world,lookup),1);
  assert.equal(world.tileAt(3,2).flags & 0x40,0);
  assert.deepEqual(world.toJSON(),before);
});
test('32-monitor world cap includes other owners and applies to bulk building without deleting targets', () => {
  const world = LocalWorld.create('LIMIT',40,24,{itemLookup:lookup});
  const result = applyRectangleEdit(world,{accepted:true,x1:1,y1:2,x2:33,y2:2},monitor,{playerUserID:7,playerDisplayName:'Builder'});
  assert.equal(result.changedTileIndices.length,32);
  assert.equal(world.tileAt(33,2).fg,0);
  assert.equal(world.tileAt(32,2).extra.ownerUserID,7);
  assert.equal(world.tileAt(32,2).extra.displayName,'Builder');
  world.tileAt(34,2).fg=2;const before=world.toJSON();
  assert.equal(applyBasicTileAction(world.tileAt(34,2),monitor,{world,playerUserID:9}).reason,'heart-monitor-world-full');
  assert.deepEqual(world.toJSON(),before);
  applyBasicTileAction(world.tileAt(1,2),lookup.byID.get(18),{world});
  assert.equal(applyBasicTileAction(world.tileAt(33,2),monitor,{world,playerUserID:9}).changed,true);
  assert.equal(world.tileAt(33,2).extra.ownerUserID,9);
});
test('18 imported Heart Monitors use the importer account and restore without touching player edits', PLANNER_PRESETS, () => {
  const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));let total=0;
  for(const preset of presets) {
    const {world,report}=convertPlannerWorld(readFileSync(new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url),'utf8'),{name:preset.name,itemLookup:lookup,ownerUserID:23});
    assert.equal(report.substitutions.some(r=>r.originalID===1240),false);
    const desired=world.toJSON(),saved=structuredClone(desired),rows=[];
    desired.tiles.forEach((tile,index)=>{if(tile.fg===1240){
      total++;assert.equal(tile.extra.ownerUserID,23);
      saved.tiles[index].fg=1448;delete saved.tiles[index].extra;
      rows.push({x:index%world.width,y:Math.floor(index/world.width),layer:'fg',originalID:1240,replacementID:1448});
    }});
    const plan=planPlannerRestoration(saved,desired,rows);assert.equal(plan.restored.length,rows.length);assert.deepEqual(plan.after,desired);
    if(rows.length){const i=rows[0].x+rows[0].y*world.width;plan.after.tiles[i].extra.ownerUserID=99;assert.equal(planPlannerRestoration(plan.after,desired,rows).restored.length,0);saved.tiles[i].bg=14;assert.equal(planPlannerRestoration(saved,desired,rows).skipped.length,1);}
  }
  assert.equal(total,18);
});
const exe=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned native Heart Monitor discriminator, owner/name codec, online flag and animation evidence',{skip:!existsSync(exe)},()=>{
  const binary=readFileSync(exe);assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');
  let arm;for(let i=0;i<binary.readUInt32BE(4);i++){const row=8+i*20;if(binary.readUInt32BE(row)===0x100000c)arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));}
  assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+44*2),0xaa3f6c);
  assert.equal(0xaa01f8+4*arm.readUInt16LE(0x12be340+10*2),0xaa1158);
  assert.equal(0xb3c228+4*arm.readUInt16LE(0x12c5954+43*2),0xb3c3f4);
  for(const [offset,hex] of [[0xaa3f6c,'68018052'],[0xaa1e38,'08110011'],[0xaa1e40,'80a20091'],[0x9b639c,'1f011a72'],[0x9b63a0,'4101899a'],[0xb3c3fc,'17011f12']])assert.equal(arm.subarray(offset,offset+4).toString('hex'),hex);
});
