import { applyBasicTileAction, sanitizeBasicWorld } from "../src/sandbox-protocol.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalWorld } from "../src/local-sandbox.mjs";
import { hasSeedSupport } from "../src/seed-support.mjs";
import { stageOwnedPlacement } from "../src/owned-placement.mjs";
import { stageOwnedSeedSplice } from "../src/seed-splicing.mjs";
import { buildSeedSpliceRecipeLookup } from "../src/seed-splice-recipes.mjs";
const itemLookup=buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat",import.meta.url))).items);
const recipeLookup=buildSeedSpliceRecipeLookup(itemLookup);

const CASES=[
  [0,0,0,false],[2,0,0,true],[102,0,0,true],[3796,0,0,false],
  [12,0,0,false],[598,0,0,true],[598,0,0x40,false],
  [1226,0,0,false],[1226,0,0x40,true],[0,14,0,false],
  [12,2,0,false],[0,2,0,true],[65535,0,0,false],
];

test("plant support uses displayed collision including platforms, one-way blocks and on/off gates",()=>{
  for(const [fg,bg,flags,expected] of CASES) {
    const world=LocalWorld.create("SUPPORT",40,24,{itemLookup});
    Object.assign(world.tileAt(3,1),{fg,bg,flags});
    assert.equal(hasSeedSupport(world,itemLookup,3,0),expected,`support ${fg}/${bg} flags ${flags}`);
  }
  const world=LocalWorld.create("SUPPORT",40,24,{itemLookup});
  for(const [x,y] of [[3,23],[-1,0],[3,-1],[40,0],[1.5,0],[3,NaN]])assert.equal(hasSeedSupport(world,itemLookup,x,y),false);
});

test("normal owned seeds reject unsupported placement before invoking mutation or consuming seed",()=>{
  for(const [fg,bg,flags,expected] of CASES.filter(c=>!c[3])) {
    const world=LocalWorld.create("SUPPORT",40,24,{itemLookup});
    Object.assign(world.tileAt(3,1),{fg,bg,flags});
    const inventory=new Map([[3,1]]),before=structuredClone(world.toJSON());let invoked=false;
    const result=stageOwnedPlacement(world,inventory,itemLookup.byID.get(3),3,0,{applyPlacement:()=>{invoked=true;throw Error("must reject before mutation");}});
    assert.equal(result.reason,"seed-needs-support");assert.equal(result.changed,false);assert.equal(invoked,false);
    assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(3),1);
  }
});

test("splicing rechecks support after it is removed or switched off and succeeds after restoration",()=>{
  const world=LocalWorld.create("SUPPORT",40,24,{itemLookup});
  Object.assign(world.tileAt(3,0),{fg:3,flags:0,extra:{kind:"seed",placedAtMs:1000000,fruitCount:3,willSpawnSeed:true}});
  const inventory=new Map([[15,1]]),options={itemLookup,recipeLookup,nowMs:1000000};
  const before=structuredClone(world.toJSON());
  const rejected=stageOwnedSeedSplice(world,inventory,itemLookup.byID.get(15),3,0,options);
  assert.equal(rejected.handled,true);assert.equal(rejected.reason,"seed-needs-support");
  assert.deepEqual(world.toJSON(),before);assert.equal(inventory.get(15),1);
  Object.assign(world.tileAt(3,1),{fg:598,flags:0x40});
  assert.equal(stageOwnedSeedSplice(world,inventory,itemLookup.byID.get(15),3,0,options).reason,"seed-needs-support");
  world.tileAt(3,1).flags=0;
  const restored=stageOwnedSeedSplice(world,inventory,itemLookup.byID.get(15),3,0,options);
  assert.equal(restored.changed,true);assert.equal(restored.world.tileAt(3,0).fg,13);assert.equal(restored.inventory.has(15),false);
});


test("conditional collision state survives sanitization and tile encoding",()=>{
  for(const id of [598])for(const flags of [0,0x40]) {
    const world=LocalWorld.create("SUPPORT",40,24,{itemLookup});
    applyBasicTileAction(world.tileAt(3,1),itemLookup.byID.get(id),{world});
    world.tileAt(3,1).flags=flags;
    const expected=hasSeedSupport(world,itemLookup,3,0);
    assert.equal(sanitizeBasicWorld(world,itemLookup),0);
    assert.equal(world.tileAt(3,1).flags,flags);
    assert.equal(world.serializeTile(3,1).readUInt16LE(6)&0x40,flags);
    assert.equal(hasSeedSupport(world,itemLookup,3,0),expected);
  }
});
