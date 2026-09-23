import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decodeItemCatalog,buildItemLookup} from '../src/item-catalog.mjs';
import {LocalWorld} from '../src/local-sandbox.mjs';
import {applyBasicTileAction,isClientInventorySafeItem} from '../src/sandbox-protocol.mjs';
import {CHALLENGE_TIMER_ID,CHALLENGE_START_FLAG_ID,CHALLENGE_END_FLAG_ID} from '../src/challenge-extra.mjs';
import {applyChallengeDialog,buildChallengeDialog,challengeSnapshot,finishChallenge,startChallenge} from '../src/challenge-system.mjs';

const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);
function fixture(){const world=LocalWorld.create('CHALLENGE',40,24,{itemLookup});for(const [id,x] of [[CHALLENGE_TIMER_ID,3],[CHALLENGE_START_FLAG_ID,5],[CHALLENGE_END_FLAG_ID,9]])applyBasicTileAction(world.tileAt(x,2),itemLookup.byID.get(id),{world});return world;}

test('owner configuration stocks one conserved prize and flags share its ID',()=>{
  let world=fixture(),inventory=new Map([[2,10],[18,1],[32,1]]);
  for(const x of [5,9]){
    const result=applyChallengeDialog(world,x,2,{dialog_name:'challenge_flag_edit',buttonClicked:'Save',challenge_id:'PARKOUR'},{owner:true,inventory,itemLookup,isInventorySafeItem:isClientInventorySafeItem});
    assert.equal(result.accepted,true);world=result.world;
  }
  const before=challengeSnapshot(world.tileAt(3,2));
  const result=applyChallengeDialog(world,3,2,{dialog_name:'challenge_timer_edit',buttonClicked:'Save',challenge_id:'PARKOUR',duration:'45',prize_item:'2',prize_count:'5'},{owner:true,inventory,itemLookup,isInventorySafeItem:isClientInventorySafeItem});
  assert.equal(result.accepted,true);assert.equal(result.inventory.get(2),5);assert.notEqual(challengeSnapshot(result.world.tileAt(3,2)),before);
  assert.match(buildChallengeDialog(result.world,3,2,{owner:true,itemLookup}),/Stocked: 5 Dirt/);
  assert.equal(applyChallengeDialog(result.world,3,2,{dialog_name:'challenge_timer_edit',buttonClicked:'Save',challenge_id:'PARKOUR',duration:'45',prize_item:'18',prize_count:'1'},{owner:true,inventory:result.inventory,itemLookup,isInventorySafeItem:isClientInventorySafeItem}).reason,'invalid-prize');
});

test('Supporter challenge start requires one matching pair and completion awards exactly one stocked item',()=>{
  let world=fixture(),ownerInventory=new Map([[2,10]]);
  for(const x of [5,9])world=applyChallengeDialog(world,x,2,{dialog_name:'challenge_flag_edit',buttonClicked:'Save',challenge_id:'RUN'},{owner:true,inventory:ownerInventory,itemLookup,isInventorySafeItem:isClientInventorySafeItem}).world;
  const configured=applyChallengeDialog(world,3,2,{dialog_name:'challenge_timer_edit',buttonClicked:'Save',challenge_id:'RUN',duration:'30',prize_item:'2',prize_count:'3'},{owner:true,inventory:ownerInventory,itemLookup,isInventorySafeItem:isClientInventorySafeItem});world=configured.world;
  assert.equal(startChallenge(world,3,2,{accountTier:0,nowMs:100}).reason,'supporter-required');
  const started=startChallenge(world,3,2,{accountTier:1,nowMs:100});assert.equal(started.accepted,true);assert.deepEqual(started.start,{x:5,y:2});assert.equal(started.state.endsAt,30100);
  const playerInventory=new Map([[18,1],[32,1]]),finished=finishChallenge(world,started.state,playerInventory,{itemLookup});
  assert.equal(finished.accepted,true);assert.equal(finished.inventory.get(2),1);assert.equal(finished.world.tileAt(3,2).extra.prizeAmount,2);
  assert.equal(world.tileAt(3,2).extra.prizeAmount,3);assert.equal(playerInventory.has(2),false);
  assert.match(buildChallengeDialog(world,3,2,{owner:false,itemLookup,accountTier:0}),/Supporter account is required/);
});

test('timer prize withdrawal returns the full stored stack without changing its race settings',()=>{
  let world=fixture(),inventory=new Map([[2,7]]);
  const stored=applyChallengeDialog(world,3,2,{dialog_name:'challenge_timer_edit',buttonClicked:'Save',challenge_id:'A',duration:'90',prize_item:'2',prize_count:'7'},{owner:true,inventory,itemLookup,isInventorySafeItem:isClientInventorySafeItem});
  const withdrawn=applyChallengeDialog(stored.world,3,2,{dialog_name:'challenge_timer_edit',buttonClicked:'Withdraw Prize'},{owner:true,inventory:stored.inventory,itemLookup,isInventorySafeItem:isClientInventorySafeItem});
  assert.equal(withdrawn.accepted,true);assert.equal(withdrawn.inventory.get(2),7);assert.equal(withdrawn.world.tileAt(3,2).extra.durationSeconds,90);assert.equal(withdrawn.world.tileAt(3,2).extra.prizeAmount,0);
});
