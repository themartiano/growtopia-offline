import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildItemLookup, decodeItemCatalog } from '../src/item-catalog.mjs';
import { LocalWorld } from '../src/local-sandbox.mjs';
import { ORDINARY_FOOD_IDS, isOrdinaryFood, stageOrdinaryFood } from '../src/ordinary-food.mjs';
const lookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL('../runtime/items-v5.33-osx.dat',import.meta.url))).items);

test('audited ordinary foods consume exactly one without adding a timed power',()=>{
  const world=LocalWorld.create('FOOD',10,10,{itemLookup:lookup});
  for(const id of ORDINARY_FOOD_IDS){
    const item=lookup.byID.get(id),inventory=new Map([[18,1],[id,2]]);
    assert.equal(isOrdinaryFood(item),true);
    const result=stageOrdinaryFood(world,inventory,item,2,2,64,64);
    assert.equal(result.accepted,true);assert.equal(result.inventory.get(id),1);
    assert.equal(result.message,':D`#YUM!``');assert.equal(result.action,null);
    assert.equal(inventory.get(id),2);
    assert.equal(stageOrdinaryFood(world,result.inventory,item,2,2,64,64).inventory.has(id),false);
  }
  for(const id of [196,1634,1474,8520,951]) assert.equal(isOrdinaryFood(lookup.byID.get(id)),false);
});

test('ordinary food rejects absent stacks, empty targets and Guardian blocking without mutation',()=>{
  const world=LocalWorld.create('FOOD',10,10,{itemLookup:lookup}),item=lookup.byID.get(868);
  for(const amount of [0,-1,201,1.5,'1'])assert.equal(stageOrdinaryFood(world,new Map([[868,amount]]),item,2,2,64,64).accepted,false);
  const inventory=new Map([[868,1]]);
  assert.equal(stageOrdinaryFood(world,inventory,item,3,2,64,64).reason,'person-required');
  Object.assign(world.tileAt(0,0),{fg:3616,flags:0x40});
  assert.equal(stageOrdinaryFood(world,inventory,item,2,2,64,64).reason,'consumables-blocked');
  assert.equal(inventory.get(868),1);
});
