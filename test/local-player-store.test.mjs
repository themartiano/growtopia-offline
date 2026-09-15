import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalSandboxStore, LocalWorld } from '../src/local-sandbox.mjs';
const directory = () => mkdtempSync(join(tmpdir(), 'growtopia-actor-store-'));
test('malformed actor journals are rejected before touching either player or the world', () => {
 const dir=directory(); try {
  const root=new LocalSandboxStore(dir), actor=root.forPlayer(2);
  root.savePlayerState(new Map([[2,9]])); actor.savePlayerState(new Map([[2,5]]));
  const world=root.loadWorld('ACTORS'), after=LocalWorld.fromJSON(structuredClone(world.toJSON())); after.tileAt(3,0).fg=2;
  const blocked=actor.worldPath('ACTORS')+'.tmp'; mkdirSync(blocked);
  assert.throws(()=>actor.saveWorldAndPlayerState(after,{inventory:new Map([[2,4]])}));
  rmSync(blocked,{recursive:true});
  const journal=JSON.parse(readFileSync(actor.transactionJournalPath(),'utf8'));
  const recovering=new LocalSandboxStore(dir);
  const originalFiles=[root.playerPath('player.json'),actor.playerPath('player.json'),root.worldPath('ACTORS')].map(path=>[path,existsSync(path)?readFileSync(path,'utf8'):null]);
  for(const patch of [{playerUserID:0},{playerUserID:-1},{playerUserID:2.5},{playerUserID:'2'},{playerUserID:0x80000000},{playerUserID:null},{schema:1},{schema:2},{extra:true}]) {
   const invalid={...journal,...patch}; writeFileSync(actor.transactionJournalPath(),JSON.stringify(invalid));
   assert.throws(()=>recovering.recoverPendingTransaction(),/Invalid pending world\/player transaction journal/);
   for(const [path,contents] of originalFiles) assert.equal(existsSync(path)?readFileSync(path,'utf8'):null,contents);
   assert.deepEqual(JSON.parse(readFileSync(actor.transactionJournalPath(),'utf8')),invalid);
  }
  writeFileSync(actor.transactionJournalPath(),JSON.stringify(journal));
  assert.throws(()=>root.saveWorldAndPlayerState(world,{inventory:new Map([[2,8]])}),/recovery is pending/);
  assert.equal(recovering.recoverPendingTransaction().recovered,true);
  assert.equal(root.loadPlayerState().inventory.get(2),9); assert.equal(actor.loadPlayerState().inventory.get(2),4);
  assert.equal(recovering.recoverPendingTransaction().recovered,false);
 } finally {rmSync(dir,{recursive:true,force:true});}
});
test('player files and favorites are separate while world identity and local events are shared', () => {
 const dir=directory(); try {
  const alice=new LocalSandboxStore(dir), bob=alice.forPlayer(2);
  alice.savePlayerState(new Map([[2,11]]),{hand:98},{feedbackSounds:false},{worldName:'ACTORS',x:3,y:2},{displayName:'Alice',skinColor:0xff112233},101,7);
  bob.savePlayerState(new Map([[2,22]]),{hand:3066},{feedbackSounds:true},null,{displayName:'Bob',skinColor:0xffabcdef},202,12);
  alice.saveFavoriteItemIDs([2]); bob.saveFavoriteItemIDs([14]);
  assert.equal(alice.loadPlayerState().inventory.get(2),11); assert.equal(bob.loadPlayerState().inventory.get(2),22);
  assert.equal(alice.loadPlayerState().gems,101); assert.equal(bob.loadPlayerState().gems,202);
  const aliceState=alice.loadPlayerState(), bobState=bob.loadPlayerState();
  assert.equal(aliceState.clothing.hand,98); assert.equal(bobState.clothing.hand,3066);
  assert.equal(aliceState.profile.skinColor,0xff112233); assert.equal(bobState.profile.skinColor,0xffabcdef);
  assert.equal(aliceState.controls.feedbackSounds,false); assert.equal(bobState.controls.feedbackSounds,true);
  assert.equal(aliceState.firesExtinguished,7); assert.equal(bobState.firesExtinguished,12);
  assert.deepEqual(aliceState.respawn,{worldName:'ACTORS',x:3,y:2}); assert.equal(bobState.respawn,null);
  assert.deepEqual(alice.loadFavoriteItemIDs(),[2]); assert.deepEqual(bob.loadFavoriteItemIDs(),[14]);
  assert.equal(alice.playerPath('player.json'),join(dir,'player.json')); assert.equal(bob.playerPath('player.json'),join(dir,'players','2','player.json'));
  const world=alice.loadWorld('ACTORS'); assert.equal(bob.loadWorld('ACTORS'),world);
  const after=LocalWorld.fromJSON(structuredClone(world.toJSON())); after.tileAt(3,0).fg=2;
  const committed=bob.saveWorldAndPlayerState(after,{inventory:new Map([[2,21]]),gems:202});
  assert.equal(committed.world,world); assert.equal(world.tileAt(3,0).fg,2); assert.equal(alice.loadPlayerState().inventory.get(2),11); assert.equal(bob.loadPlayerState().inventory.get(2),21);
  const events=alice.loadLocalEvents(); events.events.carnival={mode:'auto'}; alice.saveLocalEvents(events); assert.deepEqual(bob.loadLocalEvents(),events);
 } finally {rmSync(dir,{recursive:true,force:true});}
});
test('any store recovers the journal-bound player without modifying the other identity', () => {
 for(const writerID of [1,2]) for(const phase of ['journal','world','player']) {
  const dir=directory(); try {
   const root=new LocalSandboxStore(dir), writer=root.forPlayer(writerID), other=root.forPlayer(writerID===1?2:1);
   writer.savePlayerState(new Map([[2,20]]),{},{},null,{},200); other.savePlayerState(new Map([[2,99]]),{},{},null,{},999);
   const world=writer.loadWorld('ACTORS'), after=LocalWorld.fromJSON(structuredClone(world.toJSON())); after.tileAt(3,0).fg=2;
   const blocked=(phase==='journal'?writer.transactionJournalPath():phase==='world'?writer.worldPath('ACTORS'):writer.playerPath('player.json'))+'.tmp'; mkdirSync(blocked);
   assert.throws(()=>writer.saveWorldAndPlayerState(after,{inventory:new Map([[2,19]]),gems:200}));
   if(phase!=='journal') { const journal=JSON.parse(readFileSync(writer.transactionJournalPath(),'utf8')); assert.equal(journal.schema,writerID===1?1:3); assert.equal(journal.playerUserID,writerID===1?undefined:2); }
   rmSync(blocked,{recursive:true}); const recovering=new LocalSandboxStore(dir,{playerUserID:writerID===1?2:1});
   assert.equal(recovering.recoverPendingTransaction().recovered,phase!=='journal');
   assert.equal(recovering.loadPlayerState().inventory.get(2),99); assert.equal(recovering.loadPlayerState().gems,999);
   const recoveredWriter=recovering.forPlayer(writerID); assert.equal(recoveredWriter.loadPlayerState().inventory.get(2),phase==='journal'?20:19);
   assert.equal(recovering.loadWorld('ACTORS').tileAt(3,0).fg,phase==='journal'?0:2);
  } finally {rmSync(dir,{recursive:true,force:true});}
 }
});
test('actor-bearing journals include temporary effects and cannot spill them into legacy state', () => {
 const dir=directory(); try {
  const root=new LocalSandboxStore(dir), actor=root.forPlayer(2); root.savePlayerState(new Map([[2,9]])); actor.savePlayerState(new Map([[2,5]]));
  const rootEffects = new Map([['blueSkin', { itemID: 196, power: 'blueSkin', expiresAt: Date.now() + 100000 }]]); root.saveTemporaryEffects(rootEffects); actor.saveTemporaryEffects(new Map());
  const world=actor.loadWorld('ACTORS'), blocked=actor.playerPath('player.json')+'.tmp'; mkdirSync(blocked);
  assert.throws(()=>actor.saveWorldAndPlayerState(world,{inventory:new Map([[2,4]]),temporaryEffects:new Map()}));
  const journal=JSON.parse(readFileSync(actor.transactionJournalPath(),'utf8')); assert.equal(journal.schema,3); assert.equal(journal.playerUserID,2); assert.ok(Object.hasOwn(journal,'temporaryEffects'));
  rmSync(blocked,{recursive:true}); const recovering=new LocalSandboxStore(dir); assert.equal(recovering.recoverPendingTransaction().recovered,true);
  assert.equal(recovering.loadPlayerState().inventory.get(2),9); assert.equal(recovering.forPlayer(2).loadPlayerState().inventory.get(2),4); assert.deepEqual(recovering.loadTemporaryEffects(), rootEffects); assert.deepEqual(recovering.forPlayer(2).loadTemporaryEffects(), new Map());
 } finally {rmSync(dir,{recursive:true,force:true});}
});
test('wardrobe, animation, title and transmutation preferences use actor-owned paths through restart', async () => {
 const dir=directory(); try {
  const {createTitlePreferences}=await import('../src/player-titles.mjs');
  const root=new LocalSandboxStore(dir), actor=root.forPlayer(2);
  const presets={one:[1,2,3,4,5,6,7,8,9,0],two:Array(10).fill(0)};
  root.saveWardrobePresets(presets); actor.saveWardrobePresets({one:Array(10).fill(0),two:[9,8,7,6,5,4,3,2,1,0]});
  root.saveAnimationPreferences({death:3,respawn:2}); actor.saveAnimationPreferences({death:1,respawn:0});
  root.saveTitlePreferences(createTitlePreferences({doctor:true})); actor.saveTitlePreferences(createTitlePreferences({mentor:true}));
  // Without a catalogue the strict link codec still accepts bounded item IDs.
  const rootLinks=root.saveTransmutationLinks(new Map([[156,160]])), actorLinks=actor.saveTransmutationLinks(new Map([[160,156]]));
  const reloaded=new LocalSandboxStore(dir), reloadedActor=reloaded.forPlayer(2);
  assert.deepEqual(reloaded.loadWardrobePresets(),presets); assert.notDeepEqual(reloaded.loadWardrobePresets(),reloadedActor.loadWardrobePresets());
  assert.deepEqual(reloaded.loadAnimationPreferences(),{death:3,respawn:2}); assert.deepEqual(reloadedActor.loadAnimationPreferences(),{death:1,respawn:0});
  assert.equal(reloaded.loadTitlePreferences().doctor,true); assert.equal(reloadedActor.loadTitlePreferences().doctor,false); assert.equal(reloadedActor.loadTitlePreferences().mentor,true);
  assert.deepEqual(reloaded.loadTransmutationLinks(),rootLinks); assert.deepEqual(reloadedActor.loadTransmutationLinks(),actorLinks); assert.notDeepEqual(rootLinks,actorLinks);
  for(const id of [0,-1,2.5,'2',NaN,0x80000000]) assert.throws(()=>reloaded.forPlayer(id));
 } finally {rmSync(dir,{recursive:true,force:true});}
});
