import { LocalWorld } from "./local-sandbox.mjs";
import { BUNNY_EGG_ID } from "./magic-egg-extra.mjs";
import { stageMergedDroppedObject } from "./dropped-object-merging.mjs";
import { tileEnvironmentFlags } from "./tile-water.mjs";

// Zero-based counter intervals, inclusive. Sources and remaining random pools:
// docs/magic-egg-evidence.md. Unresolved random pools are not substituted.
export const BUNNY_EGG_FIXED_REWARDS = Object.freeze([
  [200,249,10760,1,17], [250,299,4624,7,7], [300,349,13388,5,7],
  [700,799,8038,1,20], [800,899,2558,1,20], [900,999,1550,1,20],
  [1200,1399,9452,1,20], [1400,1599,9468,1,20], [1600,1699,11784,1,20],
  [1700,1799,9454,1,20], [1800,1999,9442,1,20], [2000,2000,9446,1,20],
].map(([min,max,itemID,amount,type])=>Object.freeze({min,max,itemID,amount,type})));

// Pinned World::OnBunnyEggBreak selects 510 + 2 * RandomRangeInt(0, 6).
export const BUNNY_EGG_PASTEL_REWARDS = Object.freeze([510, 512, 514, 516, 518, 520, 522]);
// The same reference chooses Bowler for roll 0 and Bonnet for roll 1.
export const BUNNY_EGG_HAT_REWARDS = Object.freeze([8044, 1548]);

export function stageBunnyEggBreak(world,x,y,{itemLookup=world?.itemLookup,positionSamples=[0.5,0.5],rewardSample}={}) {
  const reject=reason=>({accepted:false,changed:false,reason});
  if(!Number.isInteger(x)||!Number.isInteger(y))return reject("invalid-egg-position");
  const tile=world?.tileAt?.(x,y);
  if(tile?.fg!==BUNNY_EGG_ID||tile.extra?.kind!=="bunny-egg")return reject("not-bunny-egg");
  const count=tile.extra.eggCount;
  if(!Number.isInteger(count)||count<0||count>0xffffffff)return reject("invalid-egg-state");
  let reward=BUNNY_EGG_FIXED_REWARDS.find(row=>count>=row.min&&count<=row.max);
  const randomPool=count>=100&&count<=199 ? {ids:BUNNY_EGG_PASTEL_REWARDS,amount:5,type:17}
    : count>=400&&count<=499 ? {ids:BUNNY_EGG_HAT_REWARDS,amount:1,type:20} : null;
  if(randomPool) {
    if(!Number.isFinite(rewardSample)||rewardSample<0||rewardSample>=1)return reject("invalid-egg-reward-entropy");
    if(!randomPool.ids.every(id=>itemLookup?.byID?.get(id)?.type===randomPool.type&&itemLookup.byID.get(id).maxAmount===200))return reject("egg-reward-catalogue-mismatch");
    reward={itemID:randomPool.ids[Math.floor(rewardSample*randomPool.ids.length)],amount:randomPool.amount,type:randomPool.type};
  }
  if(!reward)return reject("egg-reward-unverified");
  const definition=itemLookup?.byID?.get(reward.itemID);
  if(definition?.type!==reward.type||definition.maxAmount!==200)return reject("egg-reward-catalogue-mismatch");
  if(!Array.isArray(positionSamples)||positionSamples.length!==2||!positionSamples.every(sample=>Number.isFinite(sample)&&sample>=0&&sample<1))return reject("invalid-egg-entropy");
  let afterWorld;
  try{afterWorld=LocalWorld.fromJSON(structuredClone(world.toJSON()),{itemLookup});}
  catch{return reject("invalid-egg-world");}
  const staged=stageMergedDroppedObject(afterWorld,definition,reward.amount,{x:x*32+8+Math.floor(positionSamples[0]*14)-7,y:y*32+8+Math.floor(positionSamples[1]*22)-11});
  if(!staged.accepted)return reject(staged.reason);
  afterWorld.droppedObjects=staged.droppedObjects;afterWorld.lastDroppedObjectUID=staged.lastDroppedObjectUID;
  const target=afterWorld.tileAt(x,y);target.fg=0;target.flags=tileEnvironmentFlags(target.flags);delete target.extra;
  return {accepted:true,changed:true,reason:"bunny-egg-reward",world:afterWorld,reward,objects:staged.object?[staged.object]:[],modifiedObjects:staged.modifiedObjects,removedObjects:staged.removedObjects};
}
