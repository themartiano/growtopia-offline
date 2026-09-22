import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorldBanStore, WORLD_BAN_MS, mayManageWorldBans, mayBanWorldPlayer } from '../src/world-bans.mjs';
function fixture(t) { const directory=mkdtempSync(join(tmpdir(),'growtopia-bans-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));return new WorldBanStore(directory); }
test('world bans survive restart, expire at the exact deadline and remain scoped to account and world',t=>{
 const store=fixture(t);const row=store.ban('ONE',2,1,1000);store.ban('TWO',2,1,2000);
 const reopened=new WorldBanStore(store.directory);
 assert.deepEqual(reopened.active('ONE',2,1001),row);
 assert.equal(row.expiresAt,1000+WORLD_BAN_MS);
 assert.equal(reopened.active('ONE',2,row.expiresAt),null);
 assert.ok(reopened.active('ONE',2,row.expiresAt-1));assert.equal(reopened.active('ONE',3,1001),null);
 assert.equal(reopened.clear('ONE'),1);assert.equal(reopened.active('ONE',2,1001),null);assert.ok(reopened.active('TWO',2,2001));
 assert.equal(reopened.clear('ONE'),0);
});
test('failed ban and unban saves preserve prior complete state and retry without duplicate bans',t=>{
 const store=fixture(t);store.ban('ONE',2,1,1000);const before=readFileSync(store.path);
 mkdirSync(store.path+'.tmp');assert.throws(()=>store.ban('ONE',2,1,2000),/EISDIR/);assert.deepEqual(readFileSync(store.path),before);
 assert.throws(()=>store.clear('ONE'),/EISDIR/);assert.deepEqual(readFileSync(store.path),before);
 rmSync(store.path+'.tmp',{recursive:true});store.ban('ONE',2,1,2000);assert.equal(store.load().bans.length,1);assert.equal(store.active('ONE',2,2000).expiresAt,2000+WORLD_BAN_MS);
 store.clear('ONE');assert.equal(store.load().bans.length,0);
});
test('malformed bans reject startup loads and invalid mutations do not alter persisted state',t=>{
 const store=fixture(t);store.ban('ONE',2,1,1000);const before=readFileSync(store.path);
 for(const args of [['../BAD',2,1,0],['ONE',0,1,0],['ONE',2,1,NaN],['ONE',2,1,Number.MAX_SAFE_INTEGER]])assert.throws(()=>store.ban(...args),/Invalid/);
 assert.deepEqual(readFileSync(store.path),before);
 const data=JSON.parse(before);data.bans.push(data.bans[0]);writeFileSync(store.path,JSON.stringify(data));assert.throws(()=>store.load(),/Invalid world ban save/);
});
test('ban management requires current World Lock owner or listed access; public and area access cannot ban',()=>{
 const world={name:'ONE',width:4,tiles:[{fg:242,flags:0x80,extra:{ownerUserID:1,accessIDs:[2]}}]};
 const actor={loggedIn:true,inWorld:true,worldName:'ONE',userID:1},target={...actor,userID:3};
 assert.equal(mayBanWorldPlayer(world,actor,target),true);assert.equal(mayBanWorldPlayer(world,{...actor,userID:2},target),true);
 assert.equal(mayBanWorldPlayer(world,{...actor,userID:2},actor),false);assert.equal(mayBanWorldPlayer(world,actor,actor),false);
 assert.equal(mayManageWorldBans(world,target),false);assert.equal(mayBanWorldPlayer(world,actor,{...target,worldName:'OTHER'}),false);
 world.tiles[0].extra.accessIDs=[];assert.equal(mayManageWorldBans(world,{...actor,userID:2}),false);
 world.tiles[0].fg=202;assert.equal(mayManageWorldBans(world,actor),false);
});
