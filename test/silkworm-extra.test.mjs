import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { silkwormHarvestReady, isSilkwormItem, sanitizeSilkwormExtra, projectSilkwormExtra, serializeSilkwormExtra,
  SILKWORM_DAY_SECONDS as DAY } from '../src/silkworm-extra.mjs';

const state = values => sanitizeSilkwormExtra({ updatedAtMs: 0, ...values }, { nowMs: 0 });
const advance = (extra, seconds) => projectSilkwormExtra(extra, { nowMs: extra.updatedAtMs + seconds * 1000 });

test('Silkworm codec encodes every field in native order and uses UTF-8 byte lengths', () => {
  const extra = state({name:'糸',flags:5,ageSeconds:0x01020304,silkSeconds:0x1122,
    activitySeconds:0x0a0b0c0d,activity:7,foodSeconds:0x10203040,
    waterSeconds:0x50607080,color:0x90a0b0ff,sickSeconds:0x21314151});
  assert.equal(serializeSilkwormExtra(extra,{nowMs:0}).toString('hex'),
    '1f050300e7b3b804030201221100000d0c0b0a074030201080706050ffb0a09051413121');
  const initial=state();
  assert.equal(initial.foodSeconds,21600);assert.equal(initial.waterSeconds,21600);
  assert.equal(initial.flags,0);assert.equal(initial.sickSeconds,0);assert.equal(initial.ageSeconds,0);
  assert.equal(serializeSilkwormExtra(initial,{nowMs:0}).length,41);
  const lookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
  assert.deepEqual([...lookup.byID.values()].filter(isSilkwormItem).map(i=>i.id),[3316]);
  assert.equal(isSilkwormItem({id:3316,type:19}),false);
});

test('healthy growth first matures at 48 hours, caps one harvest, and pauses its silk clock during illness',()=>{
  const healthy=state({foodSeconds:10*DAY,waterSeconds:10*DAY});
  assert.equal(advance(healthy,DAY-1).silkSeconds,0);
  assert.equal(advance(healthy,DAY).silkSeconds,0);
  assert.equal(advance(healthy,DAY+1).silkSeconds,1);
  assert.equal(advance(healthy,2*DAY).silkSeconds,DAY);
  assert.equal(advance(healthy,3*DAY).silkSeconds,DAY);
  const sick=state({ageSeconds:2*DAY,silkSeconds:20,foodSeconds:DAY,waterSeconds:DAY,sickSeconds:1});
  assert.equal(advance(sick,100).silkSeconds,20);
  assert.equal(advance(sick,100).ageSeconds,2*DAY+100);
});

test('food and water depletion cause illness independently, with a strict one-day death boundary',()=>{
  for(const supplies of [{foodSeconds:10,waterSeconds:200},{foodSeconds:200,waterSeconds:10},{foodSeconds:10,waterSeconds:10}]) {
    const worm=state({ageSeconds:2*DAY,...supplies});
    assert.equal(advance(worm,10).sickSeconds,0);
    assert.equal(advance(worm,11).sickSeconds,1);
    assert.equal(advance(worm,DAY+10).flags&1,0);
    assert.equal(advance(worm,DAY+11).flags&1,1);
    const partial=advance(worm,11);
    assert.equal(partial.silkSeconds,10);
    assert.equal(partial.foodSeconds,Math.max(0,supplies.foodSeconds-11));
    assert.equal(partial.waterSeconds,Math.max(0,supplies.waterSeconds-11));
  }
});

test('native young-worm projection may credit pre-illness time and is not by itself harvest eligibility',()=>{
  const young=advance(state(),21601);
  assert.equal(young.ageSeconds,21601);assert.equal(young.sickSeconds,1);
  assert.equal(young.silkSeconds,21600);
  const longInterval=advance(state({foodSeconds:100000,waterSeconds:200000}),100001);
  assert.equal(longInterval.silkSeconds,100000,'the native deprivation branch does not apply the healthy-path cap');
});

test('old age sets death after twenty days, and already-dead worms preserve their recorded age',()=>{
  const old=state({ageSeconds:20*DAY-1,foodSeconds:10*DAY,waterSeconds:10*DAY});
  assert.equal(advance(old,1).flags&1,0);
  const dead=advance(old,2);assert.equal(dead.flags&1,1);
  assert.equal(advance(dead,DAY).ageSeconds,20*DAY+1);
  assert.equal(advance(dead,DAY).silkSeconds,dead.silkSeconds);
});

test('activity expires, projections preserve flags and subsecond time, and rollback cannot age a worm backwards',()=>{
  const original=state({flags:0x8c,activitySeconds:2,activity:4});
  const before=structuredClone(original);
  const next=projectSilkwormExtra(original,{nowMs:1999});
  assert.equal(next.activitySeconds,1);assert.equal(next.activity,4);assert.equal(next.updatedAtMs,1000);
  assert.equal(next.flags,0x8c);assert.deepEqual(original,before);
  const expired=projectSilkwormExtra(next,{nowMs:2000});assert.equal(expired.activity,0);assert.equal(expired.activitySeconds,0);
  assert.deepEqual(projectSilkwormExtra(next,{nowMs:999}),next);
  const roundTrip=JSON.parse(JSON.stringify(next));assert.deepEqual(projectSilkwormExtra(roundTrip,{nowMs:2500}),projectSilkwormExtra(original,{nowMs:2500}));
  assert.equal(advance(state({flags:1,activity:2,activitySeconds:100}),1).activity,0);
});

test('malformed saved values are bounded, and names cannot inject native dialog fields',()=>{
  const extra=sanitizeSilkwormExtra({name:'|`\n'+ '糸'.repeat(100),flags:-1,ageSeconds:Infinity,
    silkSeconds:0xffffffff,foodSeconds:-1,waterSeconds:1.5,color:-1,sickSeconds:NaN,updatedAtMs:-1},{nowMs:100});
  assert.equal(Buffer.byteLength(extra.name),63);assert.equal(extra.name.includes('|'),false);
  assert.equal(extra.flags,0);assert.equal(extra.ageSeconds,0);assert.equal(extra.silkSeconds,0xffffffff);
  assert.equal(extra.foodSeconds,21600);assert.equal(extra.waterSeconds,21600);assert.equal(extra.color,0x808080ff);
  assert.equal(extra.updatedAtMs,100);
  assert.doesNotThrow(()=>serializeSilkwormExtra(extra,{nowMs:Number.MAX_SAFE_INTEGER}));
});

const executable='/Users/dudas/Downloads/Growtopia.app/Contents/MacOS/Growtopia';
test('pinned original client independently establishes Silkworm constructor, wire order and timer constants',{skip:!existsSync(executable)},()=>{
  const binary=readFileSync(executable);
  assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');
  let arm;
  for(let i=0;i<binary.readUInt32BE(4);i++){const r=8+i*20;if(binary.readUInt32BE(r)===0x0100000c)arm=binary.subarray(binary.readUInt32BE(r+8),binary.readUInt32BE(r+8)+binary.readUInt32BE(r+12));}
  const bytes=(offset,expected)=>assert.equal(arm.subarray(offset,offset+expected.length/2).toString('hex'),expected);
  assert.equal(0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+70*2),0xaa3fb8);
  bytes(0xaa3fb8,'e803805268220039');
  bytes(0xaa40bc,'0a8c8a52400d040e200100fd'); // duplicate 21600 into food/water
  assert.equal(0xaa01f8+4*arm.readUInt16LE(0x12be340+30*2),0xaa12e4);
  bytes(0xaa1330,'895e40b9a96a28b8'); // age
  bytes(0xaa1344,'896640b9a9ca28b8'); // silk
  bytes(0xaa1358,'890e40b9a9ca28b8'); // activity duration
  bytes(0xaa21a4,'89820191'); // activity byte offset +0x60
  bytes(0xaa21d8,'290140b9a9ca28b8'); // food
  bytes(0xaa21f0,'290540b9a9ca28b8'); // water
  bytes(0xaa2208,'290940b9a9ca28b8'); // color
  bytes(0xaa2220,'290d40b9b5030014'); // illness
  bytes(0xaa3838,'210d040e012ca12e'); // saturating supply subtraction
  bytes(0xaa3858,'ea2f8a522a00a072'); // 86399
  bytes(0xaa391c,'2fc08b524f03a072'); // 1728001
  bytes(0xaa395c,'0b308a522b00a072'); // 86400 silk cap
});

test('Silkworm extra is wired into tile framing and JSON persistence without admitting incomplete placement',async()=>{
  const {LocalWorld}=await import('../src/local-sandbox.mjs');
  const {applyBasicTileAction}=await import('../src/sandbox-protocol.mjs');
  const lookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
  const world=LocalWorld.create('WORMS',10,10,{itemLookup:lookup});
  const tile=world.tileAt(2,2);
  // Codec coverage is not permission to place a living pet without its care UI.
  assert.equal(applyBasicTileAction(tile,lookup.byID.get(3316),{world}).supported,false);
  Object.assign(tile,{fg:3316,bg:14,parent:0,flags:0x2000,extra:state({name:'Worm',updatedAtMs:1000})});
  const packet=world.serializeTile(2,2,{nowMs:2000});
  assert.equal(packet.subarray(0,8).toString('hex'),'f40c0e0000000120');
  assert.deepEqual(packet.subarray(8),serializeSilkwormExtra(tile.extra,{nowMs:2000}));
  const saved=structuredClone(world.toJSON());
  const restarted=LocalWorld.fromJSON(saved,{itemLookup:lookup});
  assert.deepEqual(restarted.serializeTile(2,2,{nowMs:5000}),world.serializeTile(2,2,{nowMs:5000}));
  assert.deepEqual(world.toJSON(),saved,'serialization cannot repeatedly consume stored timers');
});


test('harvest eligibility requires maturity and health independently of the client silk counter',()=>{
  const healthy=state({ageSeconds:2*DAY,silkSeconds:DAY,foodSeconds:DAY,waterSeconds:DAY});
  assert.equal(silkwormHarvestReady(healthy,{nowMs:0}),true);
  for(const override of [{ageSeconds:2*DAY-1},{silkSeconds:DAY-1},{flags:1},{sickSeconds:1}]) {
    assert.equal(silkwormHarvestReady({...healthy,...override},{nowMs:0}),false);
  }
  assert.equal(silkwormHarvestReady(state({ageSeconds:100,silkSeconds:0xffffffff}),{nowMs:0}),false);
  assert.equal(silkwormHarvestReady({...healthy,foodSeconds:0},{nowMs:1000}),false);
});
