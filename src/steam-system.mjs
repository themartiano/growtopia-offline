// Pinned native type 69 has no TileExtra. Stateful Valve/Collector/Scrambler
// routing is separate work; do not admit those as ordinary conductors.
export const STEAM_CONDUCTOR_IDS = new Set([3258,3260,3262,3264,3266,3268,3752,3754,3756,3766,3768]);
export const isSteamConductorItem = item => item?.type === 69 && STEAM_CONDUCTOR_IDS.has(item.id);
export const STEAM_GEAR_ID = 3258;
export const STEAM_CRANK_ID = 3768;
export const STEAM_DOOR_ID = 3286;
export const STEAM_SOURCE_IDS = new Set([3270,3496]);
const DIRECTIONS = [[1,0],[0,1],[-1,0],[0,-1]]; // native right/down/left/up
const CONDUCTORS = new Set([...STEAM_CONDUCTOR_IDS,3592,STEAM_DOOR_ID]);
export const STEAM_STEP_MS = 100;
export const STEAM_SOURCE_COOLDOWN_MS = 2000;
export function steamPacket(x,y,action) {
  const p=Buffer.alloc(60);p.writeUInt32LE(4);p[4]=32;p[7]=action;
  p.writeInt32LE(x,48);p.writeInt32LE(y,52);return p;
}
export function createSteamRuntime() { return { pulses:[], sources:new Map(), lastStepMs:null }; }

export function activateSteamSource(world,runtime,x,y,player,{nowMs=Date.now()}={}) {
  const tile=world?.tileAt(x,y);
  if(!STEAM_SOURCE_IDS.has(tile?.fg))return {accepted:false,reason:'not-steam-source'};
  // Native subtype 7 is sent by contact, not a remote punch. Never trust its
  // coordinates as proof that the avatar reached the source.
  if(!Number.isFinite(player?.x)||!Number.isFinite(player?.y)||player.x+20<=x*32||player.x>=(x+1)*32||player.y+30<=y*32||player.y>=(y+1)*32) return {accepted:false,reason:'steam-source-out-of-reach'};
  const index=x+y*world.width;
  if(nowMs<=(runtime.sources.get(index)??-Infinity))return {accepted:false,reason:'steam-source-cooling'};
  const animationMs=world.itemLookup?.byID?.get(tile.fg)?.animationMs;
  runtime.sources.set(index,nowMs+(Number.isInteger(animationMs)&&animationMs>0?animationMs:STEAM_SOURCE_COOLDOWN_MS));
  const direction=tile.fg===3270?1:3;
  const pulse={x,y,direction,remaining:100,createdAtMs:nowMs};
  // The client has fifty slots and replaces the pulse with least life left.
  if(runtime.pulses.length<50)runtime.pulses.push(pulse);
  else {let oldest=0;for(let i=1;i<50;i++)if(runtime.pulses[i].remaining<runtime.pulses[oldest].remaining)oldest=i;runtime.pulses[oldest]=pulse;}
  runtime.lastStepMs??=nowMs;
  return {accepted:true,packet:steamPacket(x,y,tile.fg===3270?0:16)};
}

function canEnter(tile,direction) {
  if(!CONDUCTORS.has(tile?.fg))return false;
  if(tile.fg===STEAM_CRANK_ID)return Boolean(direction%2)!==Boolean(tile.flags&0x40);
  return true;
}

// A pulse takes one exit, not every branch. No U-turn on an ordinary pipe.
// Directional conductor rules mirror the native 0x100a881d0 routing branches.
export function nextSteamDirection(world,x,y,direction) {
  const tile=world.tileAt(x,y),id=tile?.fg;
  if(!CONDUCTORS.has(id)&&!STEAM_SOURCE_IDS.has(id))return null;
  let candidates=[direction,(direction+1)%4,(direction+3)%4];
  if(id===3766) candidates=[(tile.flags&0x20?[3,2,1,0]:[1,0,3,2])[direction]];
  if(id===3752)candidates=[tile.flags&0x20?2:0];
  if(id===3754)candidates=[3];
  if(id===3756)candidates=[1];
  if(id===STEAM_CRANK_ID)candidates=candidates.filter(d=>Boolean(d%2)!==Boolean(tile.flags&0x40));
  return candidates.find(d=>{const [dx,dy]=DIRECTIONS[d];return canEnter(world.tileAt(x+dx,y+dy),d);})??null;
}

export function advanceSteam(world,runtime,nowMs=Date.now()) {
  const packets=[],changes=new Map(),closedDoors=[];
  runtime.lastStepMs??=nowMs;
  // Native update caps catch-up to one second, then advances 100 ms steps.
  runtime.lastStepMs=Math.max(runtime.lastStepMs,nowMs-1000);
  while(nowMs-runtime.lastStepMs>=STEAM_STEP_MS) {
    runtime.lastStepMs+=STEAM_STEP_MS;
    for(const pulse of runtime.pulses) {
      if(!pulse.remaining || runtime.lastStepMs<=pulse.createdAtMs)continue;
      const tile=world.tileAt(pulse.x,pulse.y);
      if(tile?.fg===STEAM_DOOR_ID) {
        const index=pulse.x+pulse.y*world.width;
        const flags=(changes.get(index)?.flags??tile.flags)^0x40;
        changes.set(index,{index,flags});
        packets.push(steamPacket(pulse.x,pulse.y,flags&0x40?4:5));
        if(!(flags&0x40))closedDoors.push({x:pulse.x,y:pulse.y});
        pulse.remaining=0;continue;
      }
      const next=nextSteamDirection(world,pulse.x,pulse.y,pulse.direction);
      if(next===null){pulse.remaining=0;continue;}
      const [dx,dy]=DIRECTIONS[next];pulse.x+=dx;pulse.y+=dy;pulse.direction=next;pulse.remaining--;
    }
  }
  runtime.pulses=runtime.pulses.filter(p=>p.remaining>0);
  for(const [index,until] of runtime.sources)if(until<nowMs)runtime.sources.delete(index);
  return {packets,changes:[...changes.values()],closedDoors};
}
