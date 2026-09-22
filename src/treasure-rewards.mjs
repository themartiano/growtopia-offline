// Wiki-backed reward identities/ranges; unknown distributions are explicit local
// estimates. See docs/treasure-evidence.md before treating them as official odds.
export const TREASURE_POLICY = Object.freeze({
  120: Object.freeze({ minimumGems: 10, maximumGems: 50 }),
  542: Object.freeze({ minimumGems: 0, maximumGems: 200, rideChance: 0.001, scarfChance: 0.001 }),
});
export const isSupportedTreasure = item => item?.type === 5 && Object.hasOwn(TREASURE_POLICY, item.id);
const validSample = sample => Number.isFinite(sample) && sample >= 0 && sample < 1;

export function treasureGemAmount(item, sample) {
  if (!isSupportedTreasure(item) || !validSample(sample)) return null;
  const {minimumGems,maximumGems}=TREASURE_POLICY[item.id];
  return minimumGems + Math.floor(sample * (maximumGems - minimumGems + 1));
}

export function planTreasureItemLoot(item, itemLookup, {sample,scarfSample=0.5,cloverActive=false}={}) {
  const reject=reason=>({accepted:false,reason,rewards:[]});
  const canonical=itemLookup?.byID?.get(item?.id);
  if(!isSupportedTreasure(canonical))return reject('unsupported-treasure');
  if(!validSample(sample)||!validSample(scarfSample)||typeof cloverActive!=='boolean')return reject('invalid-treasure-entropy');
  const rewards=[];
  if(canonical.id===542) {
    const policy=TREASURE_POLICY[542];
    for(const [wins,id,name] of [[sample<policy.rideChance,2574,"Ride'O'Gold"],
      [cloverActive&&scarfSample<policy.scarfChance,15232,'Rainbow Silk Scarf']]) {
      if(!wins)continue;
      const reward=itemLookup.byID.get(id);
      if(reward?.type!==20||reward.name!==name||reward.maxAmount!==200)return reject('treasure-reward-catalogue-mismatch');
      rewards.push(Object.freeze({itemID:id,amount:1,source:'treasure'}));
    }
  }
  return Object.freeze({accepted:true,reason:'treasure-rewards',rewards:Object.freeze(rewards)});
}
