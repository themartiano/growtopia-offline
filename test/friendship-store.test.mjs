import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LocalFriendshipStore } from "../src/friendship-store.mjs";
import { friendshipSettings } from "../src/friendships.mjs";

function fixture(t) {
  const directory=mkdtempSync(join(tmpdir(),"growtopia-friends-"));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  return {directory,store:new LocalFriendshipStore(directory)};
}

test("friendship saves preserve both sides and independent settings through reload and removal", t => {
  const {directory,store}=fixture(t);
  assert.deepEqual(store.load(),{schema:2,pairs:[]}); assert.equal(existsSync(store.path),false);
  store.change(7,2,"add"); store.change(7,3,"add");
  store.change(7,2,"settings",{mute:true,blockTrade:false});
  const reloaded=new LocalFriendshipStore(directory);
  assert.deepEqual(friendshipSettings(reloaded.load(),7,2),{mute:true,blockTrade:false});
  assert.deepEqual(friendshipSettings(reloaded.load(),2,7),{mute:false,blockTrade:false});
  assert.equal(statSync(store.path).mode & 0o777,0o600);
  reloaded.change(2,7,"remove");
  assert.equal(friendshipSettings(store.load(),7,2),null); assert.ok(friendshipSettings(store.load(),7,3));
});

test("failed friendship writes preserve the complete previous relationship and retry once", t => {
  const {store}=fixture(t); store.change(1,2,"add");
  const before=readFileSync(store.path,"utf8"); mkdirSync(`${store.path}.tmp`);
  assert.throws(()=>store.change(1,3,"add"));
  assert.equal(readFileSync(store.path,"utf8"),before);
  assert.equal(friendshipSettings(store.load(),1,3),null);
  assert.throws(()=>store.change(1,2,"remove"));
  assert.equal(readFileSync(store.path,"utf8"),before);
  rmSync(`${store.path}.tmp`,{recursive:true});
  store.change(1,3,"add");
  assert.equal(store.change(1,3,"add").changed,false);
  assert.equal(store.load().pairs.length,2);
});

test("malformed social state is not overwritten and rejected changes create no files", t => {
  const {store}=fixture(t);
  assert.equal(store.change(1,1,"add").accepted,false); assert.equal(existsSync(store.path),false);
  writeFileSync(store.path,'{"schema":1,"pairs":[{}]}');
  assert.throws(()=>store.load()); assert.throws(()=>store.change(1,2,"add"));
  assert.equal(readFileSync(store.path,"utf8"),'{"schema":1,"pairs":[{}]}');
});
