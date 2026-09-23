import {LocalWorld} from './local-sandbox.mjs';
import {creditCreativeStack,MAX_INVENTORY_ENTRIES} from './sandbox-protocol.mjs';
import {
  CHALLENGE_TIMER_ID,CHALLENGE_START_FLAG_ID,CHALLENGE_END_FLAG_ID,
  normalizeChallengeID,sanitizeChallengeFlagExtra,sanitizeChallengeTimerExtra,
} from './challenge-extra.mjs';

export const CHALLENGE_DIALOG_NAMES=new Set(['challenge_timer_edit','challenge_timer_view','challenge_flag_edit']);

const clean=value=>String(value??'').replace(/[\u0000-\u001f\u007f|]/gu,' ').slice(0,96);
const button=value=>String(value??'').replace(/\|+$/u,'');
const cloneWorld=world=>LocalWorld.fromJSON(structuredClone(world.toJSON()),{itemLookup:world.itemLookup});

export function challengeSnapshot(tile) {
  return JSON.stringify({fg:tile?.fg??0,extra:tile?.extra??null});
}

function ownerDialog(tile,x,y,itemLookup) {
  const e=sanitizeChallengeTimerExtra(tile.extra), prize=itemLookup?.byID?.get(e.prizeItemID);
  return ['set_default_color|`o','add_label_with_icon|big|Challenge Timer|left|3804|',
    `add_text_input|challenge_id|Challenge ID|${clean(e.challengeID)}|24|`,
    `add_text_input|duration|Time limit in seconds|${e.durationSeconds}|4|`,
    `add_text_input|prize_item|Prize item ID|${e.prizeItemID||''}|5|`,
    `add_text_input|prize_count|Prize count|${e.prizeAmount||''}|3|`,
    `add_smalltext|Stocked: ${e.prizeAmount} ${clean(prize?.name??'nothing')}|`,
    `embed_data|tilex|${x}|`,`embed_data|tiley|${y}|`,
    'add_button|Withdraw Prize|Withdraw Prize|noflags|0|0|','end_dialog|challenge_timer_edit|Cancel|Save|'].join('\n');
}

function viewerDialog(tile,x,y,itemLookup,accountTier) {
  const e=sanitizeChallengeTimerExtra(tile.extra), prize=itemLookup?.byID?.get(e.prizeItemID);
  return ['set_default_color|`o','add_label_with_icon|big|Challenge Timer|left|3804|',
    `add_smalltext|ID: ${clean(e.challengeID||'(not configured)')}|`,
    `add_smalltext|Time limit: ${e.durationSeconds} seconds|`,
    `add_smalltext|Prize: ${e.prizeAmount} ${clean(prize?.name??'nothing')}|`,
    ...(accountTier>0?[]:['add_smalltext|A Supporter account is required to enter.|']),
    `embed_data|tilex|${x}|`,`embed_data|tiley|${y}|`,
    `end_dialog|challenge_timer_view|Cancel|${accountTier>0?'Start Challenge':'Close'}|`].join('\n');
}

export function buildChallengeDialog(world,x,y,{owner=false,itemLookup=world?.itemLookup,accountTier=0}={}) {
  const tile=world?.tileAt?.(x,y);if(!tile)return null;
  if(tile.fg===CHALLENGE_TIMER_ID)return owner?ownerDialog(tile,x,y,itemLookup):viewerDialog(tile,x,y,itemLookup,accountTier);
  if(![CHALLENGE_START_FLAG_ID,CHALLENGE_END_FLAG_ID].includes(tile.fg)||!owner)return null;
  const e=sanitizeChallengeFlagExtra(tile.extra);
  return ['set_default_color|`o',`add_label_with_icon|big|${tile.fg===CHALLENGE_START_FLAG_ID?'Challenge Start Flag':'Challenge End Flag'}|left|${tile.fg}|`,
    `add_text_input|challenge_id|Challenge ID|${clean(e.challengeID)}|24|`,`embed_data|tilex|${x}|`,`embed_data|tiley|${y}|`,
    'end_dialog|challenge_flag_edit|Cancel|Save|'].join('\n');
}

function integerField(value,{minimum,maximum,empty=0}) {
  if((value??'').replace(/\|+$/u,'')==='')return empty;
  const source=String(value).replace(/\|+$/u,'');
  if(!/^\d+$/u.test(source))return null;
  const parsed=Number(source);return Number.isInteger(parsed)&&parsed>=minimum&&parsed<=maximum?parsed:null;
}

export function applyChallengeDialog(world,x,y,fields,{owner=false,inventory=new Map(),itemLookup=world?.itemLookup,isInventorySafeItem=()=>true,maximumEntries=MAX_INVENTORY_ENTRIES}={}) {
  const tile=world?.tileAt?.(x,y), pressed=button(fields?.buttonClicked);
  if(!tile)return {accepted:false,changed:false,reason:'missing-tile'};
  if(['Cancel','Close'].includes(pressed))return {accepted:true,changed:false,reason:'cancelled'};
  if(fields.dialog_name==='challenge_timer_view')return {accepted:pressed==='Start Challenge',changed:false,reason:pressed==='Start Challenge'?'start':'invalid-action',action:pressed==='Start Challenge'?'start':null};
  if(!owner)return {accepted:false,changed:false,reason:'owner-required'};
  const afterWorld=cloneWorld(world),afterTile=afterWorld.tileAt(x,y),afterInventory=new Map(inventory);
  if(fields.dialog_name==='challenge_flag_edit'&&[CHALLENGE_START_FLAG_ID,CHALLENGE_END_FLAG_ID].includes(tile.fg)){
    const challengeID=normalizeChallengeID(String(fields.challenge_id??'').replace(/\|+$/u,''));
    if(!challengeID)return {accepted:false,changed:false,reason:'invalid-id'};
    afterTile.extra=sanitizeChallengeFlagExtra({challengeID});
    return {accepted:true,changed:challengeSnapshot(afterTile)!==challengeSnapshot(tile),reason:'flag-saved',world:afterWorld,inventory:afterInventory,x,y};
  }
  if(fields.dialog_name!=='challenge_timer_edit'||tile.fg!==CHALLENGE_TIMER_ID)return {accepted:false,changed:false,reason:'wrong-object'};
  const current=sanitizeChallengeTimerExtra(tile.extra);
  if(pressed==='Withdraw Prize'){
    if(!current.prizeItemID||!current.prizeAmount)return {accepted:true,changed:false,reason:'empty-prize'};
    const item=itemLookup?.byID?.get(current.prizeItemID),credit=creditCreativeStack(afterInventory,item,current.prizeAmount,{maximumEntries});
    if(!credit.accepted)return {accepted:false,changed:false,reason:credit.reason};
    afterTile.extra={...current,prizeItemID:0,prizeAmount:0};
    return {accepted:true,changed:true,inventoryChanged:true,reason:'prize-withdrawn',world:afterWorld,inventory:afterInventory,x,y};
  }
  if(pressed!=='Save')return {accepted:false,changed:false,reason:'invalid-action'};
  const challengeID=normalizeChallengeID(String(fields.challenge_id??'').replace(/\|+$/u,''));
  const durationSeconds=integerField(fields.duration,{minimum:5,maximum:3600});
  const prizeItemID=integerField(fields.prize_item,{minimum:0,maximum:0xffff});
  const prizeAmount=integerField(fields.prize_count,{minimum:0,maximum:200});
  if(!challengeID||durationSeconds===null||prizeItemID===null||prizeAmount===null||(prizeItemID===0)!==(prizeAmount===0))return {accepted:false,changed:false,reason:'invalid-settings'};
  if(current.prizeItemID&&current.prizeAmount){
    const old=itemLookup?.byID?.get(current.prizeItemID),credit=creditCreativeStack(afterInventory,old,current.prizeAmount,{maximumEntries});
    if(!credit.accepted)return {accepted:false,changed:false,reason:`old-${credit.reason}`};
  }
  if(prizeItemID){
    const item=itemLookup?.byID?.get(prizeItemID),held=afterInventory.get(prizeItemID)??0;
    if(!item||!isInventorySafeItem(item)||[18,32].includes(prizeItemID))return {accepted:false,changed:false,reason:'invalid-prize'};
    if(held<prizeAmount)return {accepted:false,changed:false,reason:'not-enough-prize'};
    if(held===prizeAmount)afterInventory.delete(prizeItemID);else afterInventory.set(prizeItemID,held-prizeAmount);
  }
  afterTile.extra=sanitizeChallengeTimerExtra({...current,challengeID,durationSeconds,prizeItemID,prizeAmount});
  const inventoryChanged=JSON.stringify([...afterInventory])!==JSON.stringify([...inventory]);
  return {accepted:true,changed:challengeSnapshot(afterTile)!==challengeSnapshot(tile)||inventoryChanged,inventoryChanged,reason:'timer-saved',world:afterWorld,inventory:afterInventory,x,y};
}

function matchingTiles(world,itemID,challengeID){const result=[];world.tiles.forEach((tile,index)=>{if(tile.fg===itemID&&sanitizeChallengeFlagExtra(tile.extra).challengeID===challengeID)result.push({x:index%world.width,y:Math.floor(index/world.width)});});return result;}

export function startChallenge(world,x,y,{accountTier=0,nowMs=Date.now()}={}) {
  const tile=world?.tileAt?.(x,y),e=tile?.fg===CHALLENGE_TIMER_ID?sanitizeChallengeTimerExtra(tile.extra):null;
  if(accountTier<1)return {accepted:false,reason:'supporter-required'};
  if(!e?.challengeID||!e.prizeItemID||!e.prizeAmount)return {accepted:false,reason:'not-configured'};
  const starts=matchingTiles(world,CHALLENGE_START_FLAG_ID,e.challengeID),ends=matchingTiles(world,CHALLENGE_END_FLAG_ID,e.challengeID);
  if(starts.length!==1||ends.length!==1)return {accepted:false,reason:'flags-not-unique'};
  return {accepted:true,reason:'started',start:starts[0],end:ends[0],state:{worldName:world.name,timerX:x,timerY:y,challengeID:e.challengeID,endX:ends[0].x,endY:ends[0].y,endsAt:nowMs+e.durationSeconds*1000}};
}

export function finishChallenge(world,state,inventory,{itemLookup=world?.itemLookup,maximumEntries=MAX_INVENTORY_ENTRIES}={}) {
  if(!state||state.worldName!==world?.name)return {accepted:false,reason:'wrong-world'};
  const tile=world.tileAt(state.timerX,state.timerY),e=tile?.fg===CHALLENGE_TIMER_ID?sanitizeChallengeTimerExtra(tile.extra):null;
  if(!e||e.challengeID!==state.challengeID||!e.prizeItemID||!e.prizeAmount)return {accepted:false,reason:'timer-changed'};
  const afterInventory=new Map(inventory),item=itemLookup?.byID?.get(e.prizeItemID),credit=creditCreativeStack(afterInventory,item,1,{maximumEntries});
  if(!credit.accepted)return {accepted:false,reason:credit.reason};
  const afterWorld=cloneWorld(world),afterTile=afterWorld.tileAt(state.timerX,state.timerY);
  afterTile.extra=sanitizeChallengeTimerExtra({...e,prizeAmount:e.prizeAmount-1,prizeItemID:e.prizeAmount===1?0:e.prizeItemID});
  return {accepted:true,reason:'completed',world:afterWorld,inventory:afterInventory,itemID:e.prizeItemID,timer:{x:state.timerX,y:state.timerY}};
}
