import assert from "node:assert/strict";
import test from "node:test";
import { NATIVE_EMOTE_COMMANDS, planNativeEmote } from "../src/emotes.mjs";

test("native emotes use slash-prefixed actions and the reference cooldown boundary",()=>{
  for (const command of NATIVE_EMOTE_COMMANDS) {
    assert.deepEqual(planNativeEmote(command,{inWorld:true,nowMs:1000}),{handled:true,accepted:true,action:`/${command}`,lastActionMs:1000});
    for (const nowMs of [999,1000,1199,1200]) assert.equal(planNativeEmote(command,{inWorld:true,nowMs,lastActionMs:1000}).accepted,false);
    assert.equal(planNativeEmote(command,{inWorld:true,nowMs:1201,lastActionMs:1000}).accepted,true);
    assert.equal(planNativeEmote(command,{inWorld:false,nowMs:1201}).accepted,false);
  }
  assert.equal(planNativeEmote("invented",{inWorld:true}).handled,false);
  assert.equal(planNativeEmote("love",{inWorld:true,nowMs:NaN}).accepted,false);
});

test('fold aliases and cry share normal presence and cooldown checks',()=>{
 for(const command of ['fa','foldarms','cry']){
  const result=planNativeEmote(command,{inWorld:true,nowMs:1201,lastActionMs:1000});
  assert.equal(result.accepted,true);
  if(command==='cry'){assert.equal(result.bubble,":'(");assert.equal(result.action,undefined);}
  else assert.equal(result.action,'/fold');
  assert.equal(planNativeEmote(command,{inWorld:true,nowMs:1200,lastActionMs:1000}).accepted,false);
  assert.equal(planNativeEmote(command,{inWorld:false,nowMs:1201}).accepted,false);
 }
});
