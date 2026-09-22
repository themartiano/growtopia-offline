import { HOWLER_ID, sanitizeHowlerExtra } from './howler-extra.mjs';
import { governingLock, hasDirectLockAccess, tileEditPermission } from './lock-permissions.mjs';

export const HOWLER_BLAST_LIMIT = 10;
export const howlerSnapshot = tile => JSON.stringify({ fg: tile?.fg, extra: tile?.extra, flags: tile?.flags, parent: tile?.parent });
function canConfigure(world, tile, playerUserID) {
  const lock = governingLock(world, tile);
  return lock ? hasDirectLockAccess(lock, playerUserID) : tileEditPermission(world, tile, { playerUserID }).accepted;
}
export function buildHowlerDialog(world, x, y, playerUserID) {
  const tile = world.tileAt(x,y), extra = sanitizeHowlerExtra(tile.extra);
  const head = `set_default_color|\`o\nadd_label_with_icon|big|Howler|left|${HOWLER_ID}|\nembed_data|tilex|${x}\nembed_data|tiley|${y}\n`;
  if (!canConfigure(world, tile, playerUserID)) return head + 'add_textbox|You need lock access to change these settings.|left|\nend_dialog|howler_view||OK|';
  return head + `add_text_input|interval|Seconds between blasts (2-20)|${extra.intervalSeconds}|2|\nadd_text_input|speed|Blast speed (10-255 pixels/sec)|${extra.speed}|3|\nend_dialog|howler_edit|Cancel|OK|`;
}
export function applyHowlerSettings(world, x, y, fields, playerUserID) {
  const tile = world.tileAt(x,y);
  if (tile?.fg !== HOWLER_ID || !canConfigure(world, tile, playerUserID)) return { accepted:false, reason:'howler-access-required' };
  if (!/^\d{1,2}$/.test(fields.interval ?? '') || !/^\d{1,3}$/.test(fields.speed ?? '')) return {accepted:false,reason:'invalid-howler-settings'};
  const intervalSeconds=Number(fields.interval),speed=Number(fields.speed);
  if(intervalSeconds<2||intervalSeconds>20||speed<10||speed>255)return {accepted:false,reason:'invalid-howler-settings'};
  const extra={kind:'howler',intervalSeconds,speed},changed=JSON.stringify(tile.extra)!==JSON.stringify(extra);
  tile.extra=extra;
  return {accepted:true,changed};
}

export const createHowlerRuntime = () => ({ emitters:new Map(), blasts:new Map(), nextID:0, lastMs:null });
// These are native NPC packets, not particle-effect approximations. NPC_BLAST
// is type 8, action 2 spawns, action 1 removes, and the NPC ID is wire byte 6.
// Angle is float at 44; speed is integer at 52. SDK xSpeed/ySpeed are unused.
export function howlerBlastPacket(blast, { remove=false, nowMs=blast.bornAtMs }={}) {
  const data=Buffer.alloc(60);data.writeUInt32LE(4);data[4]=34;data[5]=8;data[6]=blast.id;data[7]=remove?1:2;
  data.writeFloatLE(blastPosition(blast,nowMs),28);data.writeFloatLE(blast.y,32);
  data.writeFloatLE(blast.direction<0?180:0,44);data.writeInt32LE(blast.speed,52);
  return data;
}
// Full native NPC snapshots load existing entities without replaying their
// launch animation/sound. Each entry is type, ID and seven four-byte fields.
export function howlerSnapshotPacket(blasts, nowMs=Date.now()) {
  const active=[...blasts],data=Buffer.alloc(61+active.length*30);
  data.writeUInt32LE(4);data[4]=34;data.writeUInt32LE(8,16);data.writeUInt32LE(data.length-60,56);data[60]=active.length;
  active.forEach((blast,index)=>{
    const at=61+index*30;data[at]=8;data[at+1]=blast.id;
    data.writeFloatLE(blastPosition(blast,nowMs),at+2);data.writeFloatLE(blast.y,at+6);
    data.writeInt32LE(blast.speed,at+22);data.writeFloatLE(blast.direction<0?180:0,at+26);
  });
  return data;
}
export function blastPosition(blast,nowMs) { return blast.x+blast.direction*blast.speed*Math.max(0,nowMs-blast.bornAtMs)/1000; }
export function blastTouchesPlayer(blast, fromMs, toMs, player) {
  if (![player?.x,player?.y].every(Number.isFinite))return false;
  const a=blastPosition(blast,fromMs),b=blastPosition(blast,toMs);
  // Native NPC_BLAST tests its center point against the avatar rectangle.
  // Sweep between ticks so a fast blast cannot skip a stationary avatar.
  return blast.y>=player.y&&blast.y<=player.y+30&&Math.max(a,b)>=player.x&&Math.min(a,b)<=player.x+20;
}
export function advanceHowlers(world, runtime, nowMs, players=[]) {
  const packets=[],hitPlayers=new Set();
  if(!Number.isFinite(nowMs))return {packets,hitPlayers};
  const previous=runtime.lastMs===null?nowMs:Math.min(nowMs,runtime.lastMs);runtime.lastMs=nowMs;
  for(const [id,blast] of runtime.blasts) {
    // Blasts continue after a source is picked up, like the native independent NPC.
    for(const player of players)if(blastTouchesPlayer(blast,Math.max(previous,blast.bornAtMs),nowMs,player))hitPlayers.add(player);
    const x=blastPosition(blast,nowMs);
    if(x<0||x>world.width*32){runtime.blasts.delete(id);packets.push(howlerBlastPacket(blast,{remove:true,nowMs}));}
  }
  const seen=new Set();
  for(let index=0;index<world.tiles.length;index++) {
    const tile=world.tiles[index];if(tile.fg!==HOWLER_ID)continue;
    seen.add(index);const settings=sanitizeHowlerExtra(tile.extra),signature=JSON.stringify([settings,tile.flags&0x20]);
    let emitter=runtime.emitters.get(index);
    if(!emitter||emitter.signature!==signature) {
      emitter={signature,nextAtMs:nowMs+settings.intervalSeconds*1000};runtime.emitters.set(index,emitter);
    }
    if(nowMs<emitter.nextAtMs)continue;
    // No catch-up burst after offline time or a suspended process.
    emitter.nextAtMs=nowMs+settings.intervalSeconds*1000;
    if(runtime.blasts.size>=HOWLER_BLAST_LIMIT)continue;
    while(runtime.blasts.has(runtime.nextID))runtime.nextID=(runtime.nextID+1)&255;
    const blast={id:runtime.nextID,x:(index%world.width)*32+16,y:Math.floor(index/world.width)*32+16,
      speed:settings.speed,direction:tile.flags&0x20?-1:1,bornAtMs:nowMs};
    runtime.nextID=(runtime.nextID+1)&255;runtime.blasts.set(blast.id,blast);packets.push(howlerBlastPacket(blast));
    for(const player of players)if(blastTouchesPlayer(blast,nowMs,nowMs,player))hitPlayers.add(player);
  }
  for(const index of runtime.emitters.keys())if(!seen.has(index))runtime.emitters.delete(index);
  return {packets,hitPlayers};
}
