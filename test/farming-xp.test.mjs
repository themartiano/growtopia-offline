import test from 'node:test';
import assert from 'node:assert/strict';
import { baseFarmingXP } from '../src/farming-xp.mjs';

test('base farming XP follows the explicit rarity formula, including exact multiples of five', () => {
  for (const [rarity,xp] of [[0,1],[1,1],[4,1],[5,2],[15,4],[49,10],[53,11],[100,21]]) {
    assert.equal(baseFarmingXP({id:2,type:17,rarity,flags:0},'break'),xp);
    assert.equal(baseFarmingXP({id:3,type:19,rarity,flags:0},'harvest'),xp);
  }
});

test('special rarity, permanent blocks, growing-tree destruction and unrelated actions grant no farming XP', () => {
  const block = {id:2,type:17,rarity:1,flags:0};
  for (const rarity of [-1,999,1000,NaN,Infinity,1.5,undefined]) assert.equal(baseFarmingXP({...block,rarity},'break'),0);
  assert.equal(baseFarmingXP({...block,flags:0x8},'break'),0);
  assert.equal(baseFarmingXP({...block,id:3,type:19},'break'),0);
  assert.equal(baseFarmingXP(block,'harvest'),0);
  for (const action of ['place','punch','collect','plant',undefined]) assert.equal(baseFarmingXP(block,action),0);
  assert.equal(baseFarmingXP(null,'break'),0);
});
