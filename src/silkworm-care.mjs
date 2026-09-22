import foodData from './silkworm-foods.json' with { type: 'json' };
import { LocalWorld } from './local-sandbox.mjs';
import { governingLock, hasDirectLockAccess } from './lock-permissions.mjs';
import { applyBasicTileAction, creditCreativeStack } from './sandbox-protocol.mjs';
import { guardianBlocksConsumable } from './player-consumables.mjs';
import { isSilkwormItem, projectSilkwormExtra, sanitizeSilkwormExtra, silkwormHarvestReady } from './silkworm-extra.mjs';

// Explicit local approximations; timing/codec facts are separate. See evidence.
export const SILKWORM_CARE_POLICY = Object.freeze({ supplyPerUse: 21600, supplyLimit: 259200, blendStep: 32 });
export const SILKWORM_COLORS = Object.freeze({Red:[255,0,0],Green:[0,255,0],Blue:[0,0,255],Black:[0,0,0],White:[255,255,255],Grey:[128,128,128],Yellow:[255,255,0],Purple:[255,0,255],Aqua:[0,255,255]});
const foods=new Map(foodData.foods.map(row=>[row.id,row]));
const channels=color=>[(color>>>8)&255,(color>>>16)&255,(color>>>24)&255];
const pack=rgb=>((rgb[2]<<24)|(rgb[1]<<16)|(rgb[0]<<8)|255)>>>0;
export function silkwormColorName(color) {
  const rgb=channels(color);
  return Object.keys(SILKWORM_COLORS).sort((a,b)=>
    SILKWORM_COLORS[a].reduce((sum,v,i)=>sum+(v-rgb[i])**2,0)-SILKWORM_COLORS[b].reduce((sum,v,i)=>sum+(v-rgb[i])**2,0))[0];
}
export function silkwormAccess(world,tile,userID=1) {
  const lock=governingLock(world,tile);
  return !lock||hasDirectLockAccess(lock,userID);
}
export const silkwormSnapshot=tile=>JSON.stringify({fg:tile?.fg,extra:tile?.extra});

export function stageSilkwormCare(world, inventory, held, x, y, {
  itemLookup=world?.itemLookup, playerUserID=1, nowMs=Date.now(), sample=Math.random(), maximumEntries,
}={}) {
  const tile=world?.tileAt?.(x,y), item=itemLookup?.byID?.get(held?.id);
  const reject=reason=>({handled:true,accepted:false,changed:false,reason});
  if(!tile||!isSilkwormItem(itemLookup?.byID?.get(tile.fg))||!item)return {handled:false};
  if(item.id===32)return {handled:false};
  const extra=projectSilkwormExtra(tile.extra,{nowMs});
  const harvest=item.id===18&&silkwormHarvestReady(extra,{nowMs});
  if(item.id===18&&!harvest)return {handled:false};
  if(!silkwormAccess(world,tile,playerUserID))return reject('silkworm-access-required');
  if(item.id!==18&&guardianBlocksConsumable(world,item))return reject('consumables-blocked');
  const owned=inventory?.get?.(item.id);
  if(!(inventory instanceof Map)||!Number.isInteger(owned)||owned<1||owned>(item.id===18?1:item.maxAmount))return reject('item-not-owned');
  if(!Number.isSafeInteger(nowMs)||nowMs<extra.updatedAtMs)return reject('invalid-silkworm-time');
  if(!Number.isFinite(sample)||sample<0||sample>=1)return reject('invalid-silkworm-sample');
  const afterInventory=new Map(inventory);
  let reason, reward=null, xp=0, remove=false;
  const dead=Boolean(extra.flags&1), food=foods.get(item.id);
  // These effects need their native decoration/activity mapping before debit.
  if(item.id===3410||['Devil Horns','Golden Halo','Devilfruit'].includes(item.name))return reject('silkworm-effect-pending');
  if(harvest) {
    const color=silkwormColorName(extra.color), count=extra.supercharged?10:1+Math.floor(sample*10);
    reward={itemID:[...itemLookup.byID.values()].find(i=>i.name===`Silk Thread - ${color}`)?.id,count};
    extra.silkSeconds=0;extra.supercharged=false;reason='silkworm-harvested';
  } else if(item.id===3896) {
    if(!dead)return reject('silkworm-already-alive');
    Object.assign(extra,sanitizeSilkwormExtra({name:extra.name,color:extra.color,updatedAtMs:nowMs},{nowMs}));
    reason='silkworm-revived';
  } else {
    if(dead)return reject('silkworm-dead');
    if(item.id===782) {
      if(!extra.sickSeconds)return reject('silkworm-not-sick');
      extra.sickSeconds=0;reason='silkworm-cured';
    } else if([3628,3630].includes(item.id)) {
      const color=silkwormColorName(extra.color), prefix=item.id===3628?'Leashed':'Riding';
      reward={itemID:[...itemLookup.byID.values()].find(i=>i.name===`${prefix} Silkworm - ${color}`)?.id,count:1};
      remove=true;reason='silkworm-converted';
    } else if(item.id===822) {
      if(extra.waterSeconds>=SILKWORM_CARE_POLICY.supplyLimit)return reject('silkworm-water-full');
      extra.waterSeconds=Math.min(SILKWORM_CARE_POLICY.supplyLimit,extra.waterSeconds+SILKWORM_CARE_POLICY.supplyPerUse);
      xp=10;reason='silkworm-watered';
    } else if(item.id===4410||food) {
      if(extra.foodSeconds>=SILKWORM_CARE_POLICY.supplyLimit)return reject('silkworm-food-full');
      extra.foodSeconds=Math.min(SILKWORM_CARE_POLICY.supplyLimit,extra.foodSeconds+SILKWORM_CARE_POLICY.supplyPerUse);
      if(food)extra.color=pack(channels(extra.color).map((v,i)=>v+Math.sign(SILKWORM_COLORS[food.color][i]-v)*Math.min(SILKWORM_CARE_POLICY.blendStep,Math.abs(SILKWORM_COLORS[food.color][i]-v))));
      if(['Experience Potion','Spike Juice'].includes(item.name))extra.supercharged=true;
      if(['Rotten Egg','Green Beer'].includes(item.name))extra.sickSeconds=Math.max(1,extra.sickSeconds);
      xp=10;reason='silkworm-fed';
    } else return reject('not-silkworm-food');
  }
  if(!harvest){if(owned===1)afterInventory.delete(item.id);else afterInventory.set(item.id,owned-1);}
  if(reward&&!creditCreativeStack(afterInventory,itemLookup.byID.get(reward.itemID),reward.count,{maximumEntries}).accepted)return reject('silkworm-backpack-full');
  const afterWorld=LocalWorld.fromJSON(structuredClone(world.toJSON()),{itemLookup});
  if(remove)applyBasicTileAction(afterWorld.tileAt(x,y),itemLookup.byID.get(18),{world:afterWorld});
  else afterWorld.tileAt(x,y).extra=extra;
  return {handled:true,accepted:true,changed:true,reason,world:afterWorld,inventory:afterInventory,xp,reward,consumedAmount:harvest?0:1};
}

export function buildSilkwormDialog(world,x,y,{playerUserID=1,nowMs=Date.now()}={}) {
  const tile=world?.tileAt(x,y);if(tile?.fg!==3316)return null;
  const extra=projectSilkwormExtra(tile.extra,{nowMs});
  const editable=silkwormAccess(world,tile,playerUserID);
  return ['set_default_color|`o','add_label_with_icon|big|Silkworm|left|3316|',
    `add_textbox|${extra.flags&1?'R.I.P.':extra.sickSeconds?'Feeling ill.':silkwormHarvestReady(extra,{nowMs})?'Ready to harvest.':'Growing.'} Age: ${(extra.ageSeconds/86400).toFixed(1)} days.|left|`,
    `add_textbox|Food: ${(extra.foodSeconds/3600).toFixed(1)} hours. Water: ${(extra.waterSeconds/3600).toFixed(1)} hours.|left|`,
    editable?`add_text_input|pet_name|Name|${extra.name}|64|`:`add_textbox|${extra.name}. You need lock access to care for this pet.|left|`,
    `embed_data|tilex|${x}`,`embed_data|tiley|${y}`,`end_dialog|silkworm_edit|Cancel|${editable?'OK':'Close'}|`].join('\n');
}
export function applySilkwormDialogReturn(world,fields,{playerUserID=1}={}) {
  const x=/^\d{1,3}\|*$/.test(fields.tilex??'')?parseInt(fields.tilex):null;
  const y=/^\d{1,3}\|*$/.test(fields.tiley??'')?parseInt(fields.tiley):null;
  const tile=x!==null&&y!==null?world?.tileAt(x,y):null;
  const reject=reason=>({accepted:false,changed:false,reason,x,y});
  if(fields.dialog_name!=='silkworm_edit'||tile?.fg!==3316)return reject('not-silkworm');
  if(!['','OK'].includes((fields.buttonClicked??'').replace(/\|+$/,'')))return reject('silkworm-edit-cancelled');
  if(!silkwormAccess(world,tile,playerUserID))return reject('tile-edit-access-required');
  if(typeof fields.pet_name!=='string'||!fields.pet_name.trim()||Buffer.byteLength(fields.pet_name)>64||/[|`\x00-\x1f\x7f]/.test(fields.pet_name))return reject('invalid-silkworm-name');
  const name=fields.pet_name.trim(),changed=tile.extra.name!==name;
  tile.extra={...tile.extra,name};return {accepted:true,changed,reason:'silkworm-renamed',x,y};
}
