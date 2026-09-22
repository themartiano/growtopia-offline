import { worldLockTile } from './lock-behavior.mjs';
import { ownsLock, tileEditPermission } from './lock-permissions.mjs';
import { VIP_ENTRANCE_ID, MAX_VIP_ACCESS_PLAYERS, sanitizeVIPEntranceExtra, validVIPUserID } from './vip-entrance-extra.mjs';

export const mayEditVIPEntrance = (world,tile,playerUserID) => tile?.fg === VIP_ENTRANCE_ID &&
  ownsLock(worldLockTile(world)?.tile,playerUserID) && tileEditPermission(world,tile,{playerUserID}).accepted;
const safe = value => String(value).replace(/[\x00-\x1f|`]/g,' ').slice(0,96);

export function buildVIPEntranceDialog(world,x,y,{playerUserID=1,nameForUser=id=>`Player ${id}`}={}) {
  const tile=world.tileAt(x,y);
  if(tile?.fg!==VIP_ENTRANCE_ID)return null;
  const extra=sanitizeVIPEntranceExtra(tile.extra);
  const lines=['set_default_color|`o',`add_label_with_icon|big|VIP Entrance|left|${VIP_ENTRANCE_ID}|`, `embed_data|tilex|${x}`,`embed_data|tiley|${y}`];
  if(!mayEditVIPEntrance(world,tile,playerUserID))return [...lines,'add_textbox|Only the world owner can edit this entrance.|left|','end_dialog|vip_view||OK|'].join('\n');
  lines.push('add_textbox|Players on this list can pass through this entrance. Uncheck a name and save to remove access.|left|',
    `add_checkbox|checkbox_public|Open to everyone|${tile.flags&128?1:0}|`);
  for(const id of extra.accessIDs)lines.push(`add_checkbox|vip_${id}|${safe(nameForUser(id))}|1|`);
  if(extra.accessIDs.length<MAX_VIP_ACCESS_PLAYERS)lines.push('add_player_picker|playerNetID|Add a player in this world|',
    'add_text_input|vip_name|Local account name||32|','add_button|vip_add|Add account|noflags|0|0|');
  lines.push(`add_smalltext|${extra.accessIDs.length}/${MAX_VIP_ACCESS_PLAYERS} players on the list.|left|`,'end_dialog|vip_edit|Cancel|Save|');
  return lines.join('\n');
}

export function applyVIPEntranceSettings(world,x,y,fields,{playerUserID=1,targetUserID=null}={}) {
  const deny=reason=>({accepted:false,changed:false,reason});
  const tile=world?.tileAt(x,y);
  if(!mayEditVIPEntrance(world,tile,playerUserID))return deny('vip-owner-required');
  const button=String(fields.buttonClicked??'').replace(/\|+$/,'');
  if(['Cancel','Close'].includes(button))return {accepted:true,changed:false,reason:'vip-cancelled'};
  const extra=sanitizeVIPEntranceExtra(tile.extra);
  if(button==='vip_add'||/^[1-9]\d*\|*$/.test(fields.playerNetID??'')){
    if(!validVIPUserID(targetUserID))return deny('vip-player-unavailable');
    if(targetUserID===playerUserID||extra.accessIDs.includes(targetUserID))return deny('vip-already-listed');
    if(extra.accessIDs.length>=MAX_VIP_ACCESS_PLAYERS)return deny('vip-list-full');
    tile.extra=sanitizeVIPEntranceExtra({...extra,ownerUserID:playerUserID,accessIDs:[...extra.accessIDs,targetUserID]});
    return {accepted:true,changed:true,reason:'vip-player-added'};
  }
  if(!['','Save'].includes(button))return deny('invalid-vip-action');
  const checkbox=value=>/^[01]\|*$/.test(value??'')?Number.parseInt(value,10):null;
  const publicValue=checkbox(fields.checkbox_public);
  if(publicValue===null||extra.accessIDs.some(id=>checkbox(fields[`vip_${id}`])===null))return deny('invalid-vip-setting');
  const accessIDs=extra.accessIDs.filter(id=>checkbox(fields[`vip_${id}`])===1);
  const flags=(tile.flags&~128)|(publicValue?128:0);
  const next=sanitizeVIPEntranceExtra({...extra,ownerUserID:playerUserID,accessIDs});
  const changed=tile.flags!==flags||JSON.stringify(tile.extra)!==JSON.stringify(next);
  tile.extra=next;tile.flags=flags;
  return {accepted:true,changed,reason:'vip-settings-saved'};
}

export function vipEntranceMessage(reason) {
  return {
    'vip-owner-required':'Only the world owner can place, edit or remove a VIP Entrance.',
    'vip-world-lock-required':'VIP Entrances need a World-Locked world.',
    'vip-player-unavailable':'Choose a player in this world or enter an existing local account name.',
    'vip-already-listed':'That player already has access to this entrance.',
    'vip-list-full':'This entrance already has 26 players on its list.',
    'vip-player-added':'Player added to the VIP list.',
    'vip-settings-saved':'VIP Entrance settings saved.',
    'invalid-vip-setting':'Invalid VIP Entrance settings. Open the editor again.',
  }[reason] ?? 'VIP Entrance unchanged.';
}
