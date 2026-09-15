import assert from "node:assert/strict";
import test from "node:test";
import { ConnectedPeer } from "../src/connected-peer.mjs";

test("outbound sends follow live native connection state before disconnect callbacks retire sessions", () => {
  const states = new Map([[1,{connected:true}],[2,{connected:true}],[3,{connected:true}]]);
  const sent=[];
  const client={host:{getPeer:id=>states.get(id),send:(...args)=>sent.push(args)}};
  const peers=[1,2,3].map(id=>new ConnectedPeer(client,id));
  const packet=Buffer.from([4,0,0,0]);
  // Both native connections end before the JS session list is pruned.
  states.get(1).connected=false;states.get(2).connected=false;
  for(const peer of peers)peer.send(packet);
  assert.deepEqual(sent,[[3,packet,0]]);
  states.delete(1);peers[0].send(packet);assert.equal(sent.length,1);
  states.set(1,{connected:true});peers[0].send(packet,packet);
  assert.deepEqual(sent.slice(1),[[1,packet,0],[1,packet,0]]);
});

test("connection guarding does not suppress serialization or live transport errors", () => {
  const failure=new Error("send failed");
  const peer=new ConnectedPeer({host:{getPeer:()=>({connected:true}),send:()=>{throw failure;}}},1);
  assert.throws(()=>peer.send(Buffer.from([1])),error=>error===failure);
});
