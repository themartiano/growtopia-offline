import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {validateHeadlessArguments} from '../tools/headless-filters.mjs';
test('headless regression requires either one supported filter or an explicit unfiltered run',()=>{
 assert.equal(validateHeadlessArguments([]),null);
 assert.equal(validateHeadlessArguments(['--player-trading-only']),'--player-trading-only');
 assert.throws(()=>validateHeadlessArguments(['--trading-only']),/Unknown headless filter/);
 assert.throws(()=>validateHeadlessArguments(['--world-chat-only','--wide-inventory-only']),/Use one headless filter/);
});
test('headless CLI rejects mistakes and lists checks before reading catalogue or starting a server',()=>{
 for(const args of [['--trading-only'],['--world-chat-only','--wide-inventory-only']]){
  const result=spawnSync(process.execPath,['tools/headless-integration.mjs',...args],{cwd:new URL('..',import.meta.url),encoding:'utf8',timeout:5000});
  assert.equal(result.status,2);assert.match(result.stderr,/headless filter/);assert.equal(result.stdout,'');
 }
 const listed=spawnSync(process.execPath,['tools/headless-integration.mjs','--list-checks'],{cwd:new URL('..',import.meta.url),encoding:'utf8',timeout:5000});
 assert.equal(listed.status,0);assert.match(listed.stdout,/--wide-inventory-only/);assert.match(listed.stdout,/--player-trading-only/);assert.doesNotMatch(listed.stdout,/passed|checks.*:/);
});
