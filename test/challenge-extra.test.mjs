import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {decodeItemCatalog,buildItemLookup} from '../src/item-catalog.mjs';
import {LocalWorld} from '../src/local-sandbox.mjs';
import {applyBasicTileAction,sanitizeBasicWorld} from '../src/sandbox-protocol.mjs';
import {
  CHALLENGE_TIMER_ID,CHALLENGE_START_FLAG_ID,CHALLENGE_END_FLAG_ID,
  sanitizeChallengeFlagExtra,sanitizeChallengeTimerExtra,
  serializeChallengeFlagExtra,serializeChallengeTimerExtra,
} from '../src/challenge-extra.mjs';
import { REFERENCE_APP } from "./fixtures.mjs";

const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);

test('Challenge flags use discriminator 33 plus a bounded normalized ID',()=>{
  assert.equal(serializeChallengeFlagExtra({challengeID:' parkour_1 '}).toString('hex'),'2109005041524b4f55525f31');
  assert.deepEqual(sanitizeChallengeFlagExtra({challengeID:'bad|field'}),{kind:'challenge-flag',challengeID:''});
  for(const id of [CHALLENGE_START_FLAG_ID,CHALLENGE_END_FLAG_ID]){
    const world=LocalWorld.create('CHALLENGE',40,24,{itemLookup}),tile=world.tileAt(3,2);
    assert.equal(applyBasicTileAction(tile,itemLookup.byID.get(id),{world}).supported,true);
    assert.equal(world.serializeTile(3,2).toString('hex'),`${Buffer.from(Uint16Array.of(id).buffer).toString('hex')}000000000100210000`);
    assert.equal(sanitizeBasicWorld(world,itemLookup),0);
    assert.deepEqual(LocalWorld.fromJSON(world.toJSON(),{itemLookup}).toJSON(),world.toJSON());
  }
});

test('Challenge Timer uses discriminator 45, ID string and four exact u32 fields',()=>{
  const extra=sanitizeChallengeTimerExtra({challengeID:'A',wireValues:[1,2,0xffffffff,-1,9]});
  assert.deepEqual(extra,{kind:'challenge-timer',challengeID:'A',durationSeconds:60,prizeItemID:0,prizeAmount:0,wireValues:[1,2,0xffffffff,0]});
  assert.equal(serializeChallengeTimerExtra(extra).toString('hex'),'2d0100410100000002000000ffffffff00000000');
  const world=LocalWorld.create('CHALLENGE',40,24,{itemLookup}),tile=world.tileAt(3,2);
  assert.equal(applyBasicTileAction(tile,itemLookup.byID.get(CHALLENGE_TIMER_ID),{world}).supported,true);
  assert.equal(world.serializeTile(3,2).toString('hex'),'dc0e0000000001002d000000000000000000000000000000000000');
  assert.equal(sanitizeBasicWorld(world,itemLookup),0);
});

const executable=`${REFERENCE_APP}/Contents/MacOS/Growtopia`;
test('pinned client maps Challenge Timer/Flags to discriminators 45/33 and their codecs',{skip:!existsSync(executable)},()=>{
  const binary=readFileSync(executable);
  assert.equal(createHash('sha256').update(binary).digest('hex'),'f45d7012878df46d7f78893b97ac08134834cdabaa04d1b81c64b27bfc0e47d4');
  let arm;
  for(let index=0;index<binary.readUInt32BE(4);index++){
    const offset=8+index*20;
    if(binary.readUInt32BE(offset)===0x0100000c) arm=binary.subarray(binary.readUInt32BE(offset+8),binary.readUInt32BE(offset+8)+binary.readUInt32BE(offset+12));
  }
  const constructor=type=>0xaa3ac0+4*arm.readUInt16LE(0x12be3e2+(type-2)*2);
  const codec=extra=>0xaa01f8+4*arm.readUInt16LE(0x12be340+(extra-1)*2);
  assert.equal(constructor(85),0xaa3da8);assert.equal(constructor(86),0xaa3b74);
  assert.equal(codec(45),0xaa0da8);assert.equal(codec(33),0xaa0c04);
  assert.equal(arm.subarray(0xaa3da8,0xaa3db0).toString('hex'),'a805805268220039');
  assert.equal(arm.subarray(0xaa3b74,0xaa3b7c).toString('hex'),'2804805268220039');
  assert.equal(arm.subarray(0xaa0dd4,0xaa0e18).toString('hex'),
    '895a40b9a96a28b8680240b908110011680200b9896640b9a9ca28b8680240b908110011680200b9895e40b9a9ca28b8680240b908110011680200b9890e40b9a9ca28b8');
});
