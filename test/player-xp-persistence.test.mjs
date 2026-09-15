import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildItemLookup, decodeItemCatalog } from "../src/item-catalog.mjs";
import { LocalSandboxStore, LocalWorld } from "../src/local-sandbox.mjs";
const itemLookup = buildItemLookup(decodeItemCatalog(readFileSync(new URL("../runtime/items-v5.33-osx.dat", import.meta.url))).items);
const setup = t => {
  const directory = mkdtempSync(join(tmpdir(), "growtopia-xp-save-"));
  t.after(() => rmSync(directory, {recursive:true,force:true}));
  const fresh = () => new LocalSandboxStore(directory, {itemLookup});
  const store = fresh(), world = LocalWorld.create("XP", 20, 20, {itemLookup});
  store.saveWorld(world);
  store.savePlayerState(new Map([[18,1],[32,1],[2,5]]), {}, {}, null, {level:2}, 123, 45, {level:2,xp:299});
  return {store,fresh,world,path:store.playerPath("player.json")};
};

test("schema-6 XP migration preserves legacy level and unknown credit, including pending journals", t => {
  const {store,fresh,world,path} = setup(t);
  const legacy = JSON.parse(readFileSync(path)); legacy.schema=6; delete legacy.progression;
  writeFileSync(path, JSON.stringify(legacy));
  const saved = fresh().loadPlayerState();
  assert.equal(saved.profile.level,2); assert.equal(saved.progression,null);
  assert.deepEqual(JSON.parse(readFileSync(path+'.pre-schema7.json')),legacy);
  store.saveInventory(saved.inventory);
  assert.equal(JSON.parse(readFileSync(path)).schema,7);
  writeFileSync(store.transactionJournalPath(),JSON.stringify({schema:1,transactionID:'12345678-1234-4123-8123-123456789abc',world:{name:world.name,value:world.toJSON()},player:legacy}));
  assert.equal(fresh().recoverPendingTransaction().recovered,true);
  assert.deepEqual(fresh().loadPlayerState(),saved);
});

test("XP survives ordinary saves, paired-player transactions and interrupted action recovery", t => {
  const {store,fresh,world,path} = setup(t);
  store.saveInventory(new Map([[18,1],[32,1],[2,4]]));
  const player = store.loadPlayerState();
  store.savePlayerState(player.inventory,player.clothing,player.controls,player.respawn,{...player.profile,displayName:'XP Keeper'});
  assert.deepEqual(fresh().loadPlayerState().progression,{level:2,xp:299});
  store.savePlayerState(player.inventory);
  store.saveWorldAndPlayerState(world,{inventory:player.inventory});
  assert.equal(fresh().loadPlayerState().profile.displayName,'XP Keeper');
  assert.equal(fresh().loadPlayerState().profile.level,2);
  assert.deepEqual(fresh().loadPlayerState().progression,{level:2,xp:299});
  const peer = store.forPlayer(2);
  peer.savePlayerState(new Map([[18,1],[32,1]]),{}, {},null,{level:3},0,0,{level:3,xp:42});
  store.saveWorldAndPlayersState(world,[{userID:1,inventory:player.inventory},{userID:2,inventory:peer.loadInventory()}]);
  assert.deepEqual(peer.loadPlayerState().progression,{level:3,xp:42});
  assert.deepEqual(store.loadPlayerState().progression,{level:2,xp:299});
  const before=readFileSync(path,'utf8');
  const blocked=store.worldPath(world.name)+'.tmp'; mkdirSync(blocked);
  assert.throws(()=>store.saveWorldAndPlayerState(world,{...store.loadPlayerState(),profile:{...player.profile,level:3},progression:{level:3,xp:0}}));
  assert.equal(readFileSync(path,'utf8'),before); assert.equal(existsSync(store.transactionJournalPath()),true);
  rmSync(blocked,{recursive:true}); assert.equal(fresh().recoverPendingTransaction().recovered,true);
  assert.deepEqual(fresh().loadPlayerState().progression,{level:3,xp:0});
  assert.equal(fresh().loadPlayerState().profile.level,3);
  assert.equal(fresh().recoverPendingTransaction().recovered,false);
});

test("invalid XP and profile-level mismatches reject before any save or journal recovery write", t => {
  const {store,fresh,world,path}=setup(t),valid=JSON.parse(readFileSync(path));
  for(const progression of [undefined,{level:2,xp:300},{level:3,xp:0},{level:2,xp:-1},{level:2,xp:0,extra:1}]){
    const corrupt={...valid,progression}; writeFileSync(path,JSON.stringify(corrupt));
    const before=readFileSync(path,'utf8'); assert.throws(()=>fresh().loadPlayerState(),/XP/);
    assert.equal(readFileSync(path,'utf8'),before);
    const worldBefore=readFileSync(store.worldPath(world.name),'utf8');
    writeFileSync(store.transactionJournalPath(),JSON.stringify({schema:1,transactionID:'12345678-1234-4123-8123-123456789abc',world:{name:world.name,value:world.toJSON()},player:corrupt}));
    assert.throws(()=>fresh().recoverPendingTransaction(),/player payload/);
    assert.equal(readFileSync(path,'utf8'),before); assert.equal(readFileSync(store.worldPath(world.name),'utf8'),worldBefore);
    rmSync(store.transactionJournalPath());
  }
  writeFileSync(path,JSON.stringify(valid)); const before=readFileSync(path,'utf8');
  assert.throws(()=>store.savePlayerState(new Map(valid.inventory),{}, {},null,{level:3}),/does not match/);
  assert.equal(readFileSync(path,'utf8'),before);
});
