import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeItemCatalog, buildItemLookup } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { applyBasicTileAction, sanitizeBasicWorld, localRequiredBreakHits } from '../src/sandbox-protocol.mjs';
import { convertPlannerWorld } from '../src/planner-world-import.mjs';
import { applyLocalContactDamage, LOCAL_ACID_CONTACT_STATE_FLAG } from '../src/contact-damage.mjs';
import { planPlannerAcidRestoration } from '../src/planner-acid-restoration.mjs';
import { PLANNER_PRESETS, REFERENCE_APP } from "./fixtures.mjs";

test('recorded Acid restoration is repeatable and preserves edited tiles and unrelated world state',()=>{
  const tile={fg:726,bg:14,parent:0,flags:0};
  const imported={name:'TEST',width:3,height:1,tiles:[tile,tile,tile]};
  const saved={...imported,customMetadata:'keep',tiles:[{...tile,fg:778},{...tile,fg:778,flags:0x2000},{...tile,fg:2}]};
  const before=structuredClone(saved);
  const substitutions=[0,1,2].map(x=>({x,y:0,layer:'fg',originalID:726,replacementID:778}));
  const result=planPlannerAcidRestoration(saved,imported,substitutions);
  assert.deepEqual(result.restored,[{x:0,y:0}]);assert.equal(result.skipped.length,2);
  assert.deepEqual(saved,before);assert.equal(result.after.customMetadata,'keep');
  assert.deepEqual(result.after.tiles.slice(1),saved.tiles.slice(1));
  assert.equal(planPlannerAcidRestoration(result.after,imported,substitutions).restored.length,0);
  assert.throws(()=>planPlannerAcidRestoration(saved,imported,[{...substitutions[0],x:99}]),/coordinate/);
  assert.throws(()=>planPlannerAcidRestoration(saved,{...imported,name:'OTHER'},substitutions),/mismatch/);
});

const executable=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned native client assigns Acid the same no-extra constructor branch as lava and pain blocks', {skip:!existsSync(executable)},()=>{
  const binary=readFileSync(executable);
  assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');
  let arm;
  for(let i=0;i<binary.readUInt32BE(4);i++) {
    const row=8+i*20;
    if(binary.readUInt32BE(row)===0x0100000c) arm=binary.subarray(binary.readUInt32BE(row+8),binary.readUInt32BE(row+8)+binary.readUInt32BE(row+12));
  }
  assert.ok(arm);
  for(const type of [16,25,136]) assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+(type-2)*2),0xaa42c0);
  assert.equal(arm.subarray(0xaa42c0,0xaa42c4).toString('hex'),'a8835df8'); // epilogue, no extra state initialized
  assert.equal(arm.subarray(0x9beb14,0x9beb20).toString('hex'),'682641b908010432682601b9'); // OR 0x10000000 into native movement state
});

test('Acid has its own native contact bit, five-hit death and recovery unaffected by heat resistance',()=>{
  for(const profile of [{},{fireDamageMultiplier:0.5}]) {
    let health=null;
    for(let hit=1;hit<=5;hit++) {
      const result=applyLocalContactDamage(health,LOCAL_ACID_CONTACT_STATE_FLAG,profile,{nowMs:hit*200,heatImmune:true});
      assert.equal(result.contact.acid,true);assert.equal(result.contact.heat,false);
      assert.equal(result.currentHealth,10-2*hit);assert.equal(result.died,hit===5);health=result.health;
    }
    const first=applyLocalContactDamage(null,LOCAL_ACID_CONTACT_STATE_FLAG,profile,{nowMs:100});
    const recovered=applyLocalContactDamage(first.health,LOCAL_ACID_CONTACT_STATE_FLAG,profile,{nowMs:5100});
    assert.equal(recovered.recovered,true);assert.equal(recovered.currentHealth,8);
  }
});

const catalogue=new URL('../runtime/items-v5.33-osx.dat',import.meta.url);
test('Acid placement, four/three-hit hardness, normalization and save/wire round trip', {skip:!existsSync(catalogue)},()=>{
  const lookup=buildItemLookup(decodeItemCatalog(readFileSync(catalogue)).items), acid=lookup.byID.get(726);
  assert.equal(acid.type,136);
  const world=LocalWorld.create('ACID',10,10,{itemLookup:lookup});
  Object.assign(world.tileAt(2,2),{fg:0,bg:14,flags:0x400,parent:0});delete world.tileAt(2,2).extra;
  assert.equal(applyBasicTileAction(world.tileAt(2,2),acid,{world}).changed,true);
  assert.equal(sanitizeBasicWorld(world,lookup),0);
  assert.equal(world.serializeTile(2,2).toString('hex'),'d6020e0000000004');
  const copy=LocalWorld.fromJSON(structuredClone(world.toJSON()),{itemLookup:lookup});
  assert.deepEqual(copy.serialize(),world.serialize());
  assert.equal(localRequiredBreakHits(acid),4);
  assert.equal(localRequiredBreakHits(acid,{blockDamage:2}),3);
});

const presets=JSON.parse(readFileSync(new URL('../src/planner-presets.json',import.meta.url)));
test('all pinned planner presets preserve their 700 Acid tiles without substitutions', PLANNER_PRESETS, {skip:!existsSync(catalogue)||!presets.every(p=>existsSync(new URL(`../runtime/planner-presets/${p.file}`,import.meta.url)))},()=>{
  const lookup=buildItemLookup(decodeItemCatalog(readFileSync(catalogue)).items);
  let acid=0,substitutions=0;
  for(const preset of presets) {
    const path=new URL(`../runtime/planner-presets/${preset.file}`,import.meta.url);
    if(!existsSync(path)) continue;
    const {world,report}=convertPlannerWorld(readFileSync(path,'utf8'),{name:preset.name,itemLookup:lookup});
    assert.equal(report.substitutions.some(row=>row.originalID===726),false);
    acid+=world.tiles.filter(tile=>tile.fg===726).length;
    substitutions+=report.substitutions.length;
  }
  assert.equal(acid,700);assert.equal(substitutions,7);
});
