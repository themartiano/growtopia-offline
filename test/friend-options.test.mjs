import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync,rmSync,mkdirSync,readFileSync,existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateFriendOptions,friendOptionsFor,planFriendOptions } from "../src/friend-options.mjs";
import { LocalFriendshipStore } from "../src/friendship-store.mjs";
const empty=()=>({schema:1,players:[]});

test("friend location defaults follow the reference and updates preserve other users and input",()=>{
 const initial=empty();assert.deepEqual(friendOptionsFor(initial,1),{showLocation:true,notifications:true});
 const a=planFriendOptions(initial,1,{showLocation:false,notifications:true});assert.deepEqual(initial,empty());
 const b=planFriendOptions(a.state,2,{showLocation:false,notifications:true});assert.equal(friendOptionsFor(b.state,1).showLocation,false);
 assert.equal(planFriendOptions(b.state,2,{showLocation:false}).changed,false);
 assert.equal(friendOptionsFor(planFriendOptions(b.state,1,{showLocation:true}).state,2).showLocation,false);
});

test("friend options reject malformed state, duplicate IDs, coercible booleans and unknown options",()=>{
 for(const value of [null,{}, {schema:3,players:[]},{schema:1,players:[{userID:0,showLocation:true}]},{schema:1,players:[{userID:1,showLocation:1}]},{schema:1,players:[{userID:1,showLocation:true},{userID:1,showLocation:false}]}])assert.throws(()=>validateFriendOptions(value));
 for(const options of [{showLocation:1},{showLocation:true,unknown:true},null])assert.equal(planFriendOptions(empty(),1,options).accepted,false);
 assert.equal(planFriendOptions(empty(),2147483648,{showLocation:false}).accepted,false);
});

test("friend options persist separately, failed writes preserve settings and relationships, and retry succeeds",t=>{
 const directory=mkdtempSync(join(tmpdir(),"growtopia-friend-options-"));t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const store=new LocalFriendshipStore(directory),path=join(directory,"friend-options.json");
 assert.deepEqual(store.options(1),{showLocation:true,notifications:true});assert.equal(existsSync(path),false);
 store.change(1,2,"add");const relation=readFileSync(store.path,"utf8");store.changeOptions(1,{showLocation:false,notifications:true});
 assert.deepEqual(new LocalFriendshipStore(directory).options(1),{showLocation:false,notifications:true});
 mkdirSync(`${path}.tmp`);assert.throws(()=>store.changeOptions(1,{showLocation:true}));
 assert.equal(store.options(1).showLocation,false);assert.equal(readFileSync(store.path,"utf8"),relation);
 rmSync(`${path}.tmp`,{recursive:true});store.changeOptions(1,{showLocation:true,notifications:true});assert.equal(store.options(1).showLocation,true);
});


test("legacy friend options gain enabled notifications and location-only edits preserve the new preference",()=>{
 const old={schema:1,players:[{userID:7,showLocation:false}]};
 assert.deepEqual(validateFriendOptions(old),{schema:2,players:[{userID:7,showLocation:false,notifications:true}]});
 const quiet=planFriendOptions(old,7,{showLocation:false,notifications:false});
 assert.deepEqual(friendOptionsFor(quiet.state,7),{showLocation:false,notifications:false});
 const publicLocation=planFriendOptions(quiet.state,7,{showLocation:true});
 assert.deepEqual(friendOptionsFor(publicLocation.state,7),{showLocation:true,notifications:false});
 assert.equal(old.schema,1);assert.equal(Object.hasOwn(old.players[0],"notifications"),false);
 assert.throws(()=>validateFriendOptions({schema:2,players:[{userID:7,showLocation:false}]}));
});
