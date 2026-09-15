import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalWorldHistoryStore } from "../src/world-history-store.mjs";
import { LocalSandboxStore } from "../src/local-sandbox.mjs";
function fixture(t) {
 const root=mkdtempSync(join(tmpdir(),"growtopia-world-history-"));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const sandbox=new LocalSandboxStore(root);
 return {root,a:new LocalWorldHistoryStore(sandbox.playerDirectory(1)),b:new LocalWorldHistoryStore(sandbox.playerDirectory(2))};
}
test("recent-world saves isolate stable players, persist visit order and keep private file permissions",t=>{
 const {a,b}=fixture(t);assert.deepEqual(a.load(),{schema:1,recent:[]});assert.equal(existsSync(a.path),false);
 a.visit("ALPHA");a.visit("BETA");a.visit("ALPHA");b.visit("OTHER");
 assert.deepEqual(new LocalWorldHistoryStore(a.directory).load().recent,["BETA","ALPHA"]);
 assert.deepEqual(b.load().recent,["OTHER"]);assert.equal(statSync(a.path).mode&0o777,0o600);
 assert.equal(a.visit("ALPHA").changed,false);
});
test("failed history writes preserve prior visits and retry without duplication",t=>{
 const {a}=fixture(t);a.visit("ALPHA");const before=readFileSync(a.path,"utf8");mkdirSync(`${a.path}.tmp`);
 assert.throws(()=>a.visit("BETA"));assert.equal(readFileSync(a.path,"utf8"),before);
 assert.equal(a.visit("ALPHA").changed,false,"no-op does not need a write");
 rmSync(`${a.path}.tmp`,{recursive:true});a.visit("BETA");assert.deepEqual(a.load().recent,["ALPHA","BETA"]);
});
test("invalid travel creates no history and corrupted histories are preserved instead of reset",t=>{
 const {a}=fixture(t);assert.equal(a.visit("../bad").accepted,false);assert.equal(existsSync(a.path),false);
 writeFileSync(a.path,'{"schema":1,"recent":["SECRET","SECRET"]}');const before=readFileSync(a.path,"utf8");
 assert.throws(()=>a.load());assert.throws(()=>a.visit("GOOD"));assert.equal(readFileSync(a.path,"utf8"),before);
});
