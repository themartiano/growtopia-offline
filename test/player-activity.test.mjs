import assert from "node:assert/strict";import test from "node:test";
import {mkdtempSync,rmSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";import {join} from "node:path";
import {LocalPlayerActivity,activityHours,validatePlayerActivity} from "../src/player-activity.mjs";
import {buildPlayerInfoDialog} from "../src/player-info.mjs";
const dir=t=>{const p=mkdtempSync(join(tmpdir(),"growtopia-activity-"));t.after(()=>rmSync(p,{recursive:true,force:true}));return p;};
test("activity checkpoints do not double-count and reconnect excludes offline time",t=>{
 const directory=dir(t);let tick=100;const activity=new LocalPlayerActivity(directory,{now:()=>1000,elapsed:()=>tick});activity.start();tick=1600;activity.checkpoint();tick=2600;activity.checkpoint();assert.equal(JSON.parse(readFileSync(activity.path)).totalMs,2500);
 tick=3100;activity.close();activity.close();tick=50000;assert.equal(activity.snapshot().totalMs,3000);
 const next=new LocalPlayerActivity(directory,{now:()=>900000,elapsed:()=>tick});next.start();tick+=2000;assert.equal(next.snapshot().totalMs,5000);assert.equal(next.snapshot().trackingSince,1000);
});
test("activity preserves previous saved time on failure and rejects corrupted state",t=>{
 const directory=dir(t);let tick=0;const activity=new LocalPlayerActivity(directory,{now:()=>1000,elapsed:()=>tick});activity.start();const before=readFileSync(activity.path,"utf8");mkdirSync(`${activity.path}.tmp`);tick=1000;assert.throws(()=>activity.checkpoint());assert.equal(readFileSync(activity.path,"utf8"),before);
 rmSync(`${activity.path}.tmp`,{recursive:true});activity.checkpoint();assert.equal(JSON.parse(readFileSync(activity.path)).totalMs,1000);writeFileSync(activity.path,"{}");assert.throws(()=>new LocalPlayerActivity(directory));assert.equal(readFileSync(activity.path,"utf8"),"{}");
});
test("playtime truncates to reference hour precision and Player Info reports the tracking boundary",()=>{
 assert.equal(activityHours(35999),"0.00");assert.equal(activityHours(36000),"0.01");assert.equal(activityHours(3600000),"1.00");assert.equal(activityHours(-1),"Unavailable");
 for(const value of [{schema:1,totalMs:-1,trackingSince:0},{schema:1,totalMs:0,trackingSince:Infinity},{schema:2,totalMs:0,trackingSince:0}])assert.throws(()=>validatePlayerActivity(value));
 const dialog=buildPlayerInfoDialog({activity:{schema:1,totalMs:7200000,trackingSince:Date.UTC(2026,0,1)}});assert.match(dialog,/Tracked playtime: 2.00 hours/);assert.match(dialog,/Tracking since: 2026-01-01/);
});
