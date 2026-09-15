import test from 'node:test';
import assert from 'node:assert/strict';
import {serverStatistics} from '../src/server-statistics.mjs';
test('server statistics count authenticated lobby/world players and distinct occupied worlds',()=>{
 const players=[{loggedIn:true,inWorld:true,worldName:'A'},{loggedIn:true,inWorld:true,worldName:'A'},{loggedIn:true,inWorld:true,worldName:'B'},{loggedIn:true,inWorld:false,worldName:'OLD'},{loggedIn:false,inWorld:true,worldName:'C'}];
 const before=structuredClone(players),text=serverStatistics(players,{uptimeSeconds:90061.99});
 assert.equal(text,'Local server uptime: 1 days, 1 hours, 1 mins, 1 secs\nPlayers online: 4\nWorlds active: 2');assert.deepEqual(players,before);
 assert.equal(serverStatistics([],{uptimeSeconds:0}),'Local server uptime: 0 days, 0 hours, 0 mins, 0 secs\nPlayers online: 0\nWorlds active: 0');
 for(const uptimeSeconds of [-1,NaN,Infinity,undefined])assert.throws(()=>serverStatistics([],{uptimeSeconds}));
});
